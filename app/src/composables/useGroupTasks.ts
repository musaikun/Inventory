import { computed, onUnmounted, ref, watch } from 'vue'
import { currentStaff, isAuthenticated, isAdmin } from './useAuth.js'
import { isRecord } from './configShape.js'
import { shopCode } from './storeShopCode.js'
import { apiFetch, ApiError } from '../utils/api.js'
import { isRule, type GroupRule } from '../services/groupRepeat.js'
import type { OwnDetails, OwnItem } from './registrationTargets.js'
import { hasDetails, isTexts, type DetailFields } from '../services/ownDetails.js'
import { groupDetails, ownFiles, workPeriods } from './taskFeatures.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'

export interface GroupItem extends DetailFields {   // 時刻・メモ・サブタスクは 0073
  id:string
  text:string
  day:string       // 期限（期間なら終わる日）
  start?:string    // 始める日（0071）
  percent:number
  mine:null|{done:boolean,version:number,ticks?:string[]}   // ticks は、自分が済ませたサブタスクの id
  members?:{id:string,at:string|null}[]
  rule?:string   // 繰り返しの回なら、その決まりの id
}
type Command = {op:'replace',id:string,from:string,to:string} | ({op:'add',ids:string[]}&OwnItem&OwnDetails) | {op:'steps',id:string,version:number,ids:readonly string[]} |
  {op:'mark',id:string,version:number,done:boolean} | {op:'cancel',id:string} |
  {op:'end',id:string,version:number} | {op:'members',id:string,version:number,ids:string[]}
function valid(v:unknown):v is GroupItem {
  if (!isRecord(v) || typeof v.id!=='string'||typeof v.text!=='string'||typeof v.day!=='string'||
      typeof v.percent!=='number'||v.percent<0||v.percent>100) return false
  if (v.mine!==null && !(isRecord(v.mine)&&typeof v.mine.done==='boolean'&&typeof v.mine.version==='number'&&(v.mine.ticks===undefined||isTexts(v.mine.ticks)))) return false
  if (![v.rule,v.start].every(x=>x===undefined || typeof x==='string') || !hasDetails(v)) return false
  return v.members===undefined || (isAdmin.value && Array.isArray(v.members) &&
    v.members.every((m:unknown)=>isRecord(m)&&typeof m.id==='string'&&(m.at===null||typeof m.at==='string')))
}
const LOAD_ERROR='進捗を更新できませんでした'
// 同じ一覧を出している別の画面（ホームと業務管理）にも読み直させる
const changed=ref(0)
/** days: 繰り返しの過ぎた回をさかのぼる日数（1回だけのものは全部返る） */
export function useGroupTasks(clear:()=>void,days:()=>number=()=>31){
  const items=ref<GroupItem[]>([]), ready=ref(false), busy=ref(false), error=ref('')
  const tried=ref(false), failed=ref(false)   // 一度は読み終えた・最後の読み込みに失敗した
  const rules=ref<GroupRule[]>([]), repeats=ref(false), closed=ref<unknown>(null)
  const actor=computed(()=>currentStaff.value ? currentStaff.value.id : 'owner')
  const path=computed(()=>'/store/'+shopCode.value+'/tasks')
  let generation=0,request=0
  function reset(){
    generation++
    request++
    items.value=[]
    rules.value=[]
    repeats.value=false
    ready.value=busy.value=tried.value=failed.value=false
    error.value=''
    clear()
  }
  async function load(){
    if (!shopCode.value || !isAuthenticated.value || !actor.value) { tried.value=true; return }
    const n=++request
    try {
      const data=await apiFetch(path.value+'?groups=1&sinceDays=1&days='+days(),{cache:'no-store'})
      if(n!==request) return
      if(!isRecord(data)||data.actor!==actor.value||!Array.isArray(data.groups)||!data.groups.every(valid)) { reset(); tried.value=true; return }
      items.value=data.groups
      rules.value=Array.isArray(data.rules)?data.rules.filter(isRule):[]
      ownFiles.value=repeats.value=data.repeats===true
      workPeriods.value=data.periods===true
      groupDetails.value=data.details===true
      closed.value=data.closed
      ready.value=tried.value=true
      failed.value=false
      error.value=''
    } catch(e) {
      if(n!==request) return
      if(e instanceof ApiError && (e.status===401||e.status===403)) { reset(); tried.value=true; return }
      tried.value=failed.value=true
      if(ready.value) error.value=LOAD_ERROR
    }
  }
  /** 保存できたら true（登録なら新しい業務の id） */
  async function save(command:Command):Promise<string|boolean>{
    if(!ready.value||busy.value) return false
    const n=generation
    busy.value=true
    request++
    try {
      const data=await apiFetch(path.value,{method:'POST',body:JSON.stringify({groupTask:{...command,actor:actor.value}})})
      if(n!==generation||!isRecord(data)||data.ok!==true) return false
      await load()
      changed.value++
      return n===generation&&(command.op==='add'&&typeof data.id==='string'?data.id:true)
    } catch(e){
      if(n===generation && e instanceof ApiError && e.status===409) await load()
      if(n===generation) error.value=e instanceof ApiError ? e.message : '保存できませんでした'
      return false
    } finally { if(n===generation) busy.value=false }
  }
  function refresh(){if(!document.hidden&&!busy.value&&ready.value) void load()}
  function storage(e:StorageEvent){
    if (!e.key||e.key===STORAGE_KEYS.authStaff||e.key===STORAGE_KEYS.shopCode||
      (e.key===STORAGE_KEYS.authToken&&!e.newValue)) reset()
  }
  watch([shopCode,isAuthenticated,actor,isAdmin],()=>{reset();void load()},{immediate:true,flush:'sync'})
  watch(changed,()=>{if(!busy.value) void load()},{flush:'sync'})
  watch(days,()=>void load())
  window.addEventListener('storage',storage)
  document.addEventListener('visibilitychange',refresh)
  const timer=setInterval(refresh,60000)
  onUnmounted(()=>{
    reset()
    clearInterval(timer)
    window.removeEventListener('storage',storage)
    document.removeEventListener('visibilitychange',refresh)
  })
  const saveError=computed(()=>error.value===LOAD_ERROR?'':error.value)
  return {items,rules,repeats,closed,ready,tried,failed,busy,error,saveError,load,save}
}
