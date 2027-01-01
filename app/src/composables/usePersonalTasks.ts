import {frequency,personalOn,type Frequency} from '../../../shared/monthRules.js'
import { computed, onUnmounted, ref, watch } from 'vue'
import { currentStaff, isAuthenticated } from './useAuth.js'
import { isRecord } from './configShape.js'
import { workPeriods } from './taskFeatures.js'
import { shopCode } from './storeShopCode.js'
import { apiFetch, ApiError } from '../utils/api.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { localDateKey } from '../utils/localDate.js'

export type Repeat = Frequency
export interface PersonalItem {
  id:string
  text:string
  day:string
  repeat:Repeat
  end?:string|null   // 終わる日（0071）
  completed:string[]
  version:string
}
type Command =
  | {op:'add'|'edit',text:string,day:string,repeat:Repeat,end?:string|null}
  | {op:'mark',on:string,done:boolean}
  | {op:'remove'}
function isItem(v:unknown):v is PersonalItem {
  return isRecord(v) && typeof v.id==='string' && typeof v.text==='string' &&
    typeof v.day==='string' && typeof v.version==='string' &&
    frequency(v.repeat) && (v.end==null || typeof v.end==='string') &&
    Array.isArray(v.completed) && v.completed.every(d=>typeof d==='string')
}
export function scheduled(t:PersonalItem,day:string) {
  if (t.day>day) return false
  return t.repeat==='once' || ((!t.end || day<=t.end) && personalOn(t.day,t.repeat,day))
}
const LOAD_ERROR='個人タスクを取得できませんでした'
// 同じ一覧を出している別の画面（ホームと業務管理）にも読み直させる
const changed=ref(0)
/** 済みを付ける日（1回だけなら、始まりの日） */
const _slot=(t:PersonalItem,today:string)=>t.repeat==='once'?t.day:today
/** 登録で新しくできた1件の id（1件に決まらなければ ''） */
function _madeId(list:readonly PersonalItem[], op:Command, before:ReadonlySet<string>):string {
  if (op.op!=='add') return ''
  const made=list.filter(t=>!before.has(t.id)&&t.text===op.text&&t.day===op.day&&t.repeat===op.repeat)
  return made.length===1 ? (made[0]?.id ?? '') : ''
}
const _conflictMessage=(e:unknown):string|null=>(e instanceof ApiError && e.status===409 ? e.message : null)

export function usePersonalTasks(clear:()=>void) {
  const items=ref<PersonalItem[]>([]), ready=ref(false), busy=ref(false), error=ref('')
  const tried=ref(false), failed=ref(false)   // 一度は読み終えた・最後の読み込みに失敗した
  const today=ref(localDateKey())
  const actor=computed(()=>currentStaff.value ? currentStaff.value.id : 'owner')
  const path=computed(()=>'/store/'+shopCode.value+'/tasks')
  const done=(t:PersonalItem)=>t.completed.includes(_slot(t,today.value))
  const active=computed(()=>items.value.filter(t=>scheduled(t,today.value) && !done(t)))
  let session=0, request=0
  function reset(){
    session++
    request++
    ready.value=false
    tried.value=failed.value=false
    busy.value=false
    items.value=[]
    error.value=''
    clear()
  }
  async function load() {
    if (!shopCode.value || !isAuthenticated.value || !actor.value) { tried.value=true; return }
    const n=++request
    try {
      const data=await apiFetch(path.value+'?personal=1&sinceDays=1',{cache:'no-store'})
      if (n!==request) return
      if (!isRecord(data) || data.actor!==actor.value || !Array.isArray(data.personal)) { reset(); tried.value=true; return }
      items.value=data.personal.filter(isItem)
      workPeriods.value=data.periods===true
      ready.value=tried.value=true
      failed.value=false
      error.value=''
    } catch {
      if (n!==request) return
      tried.value=failed.value=true
      error.value=LOAD_ERROR
    }
  }
  /** 保存できたら true（登録で、新しい1件が分かれば その id） */
  async function save(op:Command, item?:PersonalItem):Promise<string|boolean> {
    if (!ready.value || busy.value) return false
    const start=session, before=new Set(items.value.map(t=>t.id))
    busy.value=true
    request++
    try {
      const personalTask={...op,actor:actor.value,id:item?.id,version:item?.version}
      const data=await apiFetch(path.value,{method:'POST',body:JSON.stringify({personalTask})})
      if (session!==start || !isRecord(data) || data.ok!==true) return false
      await load()
      changed.value++
      if (start!==session) return false
      return _madeId(items.value, op, before)||true
    } catch(e) {
      if (start!==session) return false
      const conflict=_conflictMessage(e)   // 先に直されていたら読み直してその文を、ほかは通信の文を出す
      if (conflict!==null) await load()
      if (start===session) error.value=conflict ?? '保存できませんでした。通信を確認してください'
      return false
    } finally { if (start===session) busy.value=false }
  }
  function refresh(){
    today.value=localDateKey()
    if (!busy.value && !document.hidden) void load()
  }
  const storage=(e:StorageEvent)=>{
    if (!e.key || e.key===STORAGE_KEYS.authStaff || e.key===STORAGE_KEYS.shopCode ||
        (e.key===STORAGE_KEYS.authToken && !e.newValue)) reset()
  }
  watch([shopCode,isAuthenticated,actor],()=>{ reset(); void load() },{immediate:true,flush:'sync'})
  watch(changed,()=>{ if (!busy.value) void load() },{flush:'sync'})
  window.addEventListener('storage',storage)
  document.addEventListener('visibilitychange',refresh)
  const timer=setInterval(()=>{ if (localDateKey()!==today.value) refresh() },60000)
  onUnmounted(()=>{
    reset()
    clearInterval(timer)
    document.removeEventListener('visibilitychange',refresh)
    window.removeEventListener('storage',storage)
  })
  const saveError=computed(()=>error.value===LOAD_ERROR?'':error.value)
  return {items,ready,tried,failed,busy,error,saveError,today,active,done,on:(t:PersonalItem)=>_slot(t,today.value),save,load}
}
