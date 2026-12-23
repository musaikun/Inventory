import { computed, onUnmounted, ref, watch } from 'vue'
import { currentStaff, isAuthenticated, isAdmin } from './useAuth.js'
import { isRecord } from './configShape.js'
import { shopCode } from './storeShopCode.js'
import { apiFetch, ApiError } from '../utils/api.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'

export interface GroupItem {
  id:string
  text:string
  day:string
  percent:number
  mine:null|{done:boolean,version:number}
  members?:{id:string,at:string|null}[]
}
type Command = {op:'replace',id:string,from:string,to:string} | {op:'add',text:string,day:string,ids:string[]} |
  {op:'mark',id:string,version:number,done:boolean} | {op:'cancel',id:string}
function valid(v:unknown):v is GroupItem {
  if (!isRecord(v) || typeof v.id!=='string'||typeof v.text!=='string'||typeof v.day!=='string'||
      typeof v.percent!=='number'||v.percent<0||v.percent>100) return false
  if (v.mine!==null && !(isRecord(v.mine)&&typeof v.mine.done==='boolean'&&typeof v.mine.version==='number')) return false
  return v.members===undefined || (isAdmin.value && Array.isArray(v.members) &&
    v.members.every((m:unknown)=>isRecord(m)&&typeof m.id==='string'&&(m.at===null||typeof m.at==='string')))
}
export function useGroupTasks(clear:()=>void){
  const items=ref<GroupItem[]>([]), ready=ref(false), busy=ref(false), error=ref('')
  const actor=computed(()=>currentStaff.value ? currentStaff.value.id : 'owner')
  const path=computed(()=>'/store/'+shopCode.value+'/tasks')
  let generation=0,request=0
  function reset(){
    generation++
    request++
    items.value=[]
    ready.value=busy.value=false
    error.value=''
    clear()
  }
  async function load(){
    if (!shopCode.value || !isAuthenticated.value || !actor.value) return
    const n=++request
    try {
      const data=await apiFetch(path.value+'?groups=1&sinceDays=1',{cache:'no-store'})
      if(n!==request) return
      if(!isRecord(data)||data.actor!==actor.value||!Array.isArray(data.groups)||!data.groups.every(valid)) return reset()
      items.value=data.groups
      ready.value=true
      error.value=''
    } catch(e) {
      if(n===request && e instanceof ApiError && (e.status===401||e.status===403)) return reset()
      if(n===request && ready.value) error.value='進捗を更新できませんでした'
    }
  }
  async function save(command:Command){
    if(!ready.value||busy.value) return false
    const n=generation
    busy.value=true
    request++
    try {
      const data=await apiFetch(path.value,{method:'POST',body:JSON.stringify({groupTask:{...command,actor:actor.value}})})
      if(n!==generation||!isRecord(data)||data.ok!==true) return false
      await load()
      return n===generation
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
  window.addEventListener('storage',storage)
  document.addEventListener('visibilitychange',refresh)
  const timer=setInterval(refresh,60000)
  onUnmounted(()=>{
    reset()
    clearInterval(timer)
    window.removeEventListener('storage',storage)
    document.removeEventListener('visibilitychange',refresh)
  })
  return {items,ready,busy,error,load,save}
}
