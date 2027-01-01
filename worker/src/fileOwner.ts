// 添付の持ち主ごとの、見られる人・変えられる人と置き場所（UX-001）。
// of: なし = 共有の業務 ／ personal = 自分のみ ／ group = 全員完了（繰り返しは決まりの id） ／ routine = 定期・チェック表
import {canEdit} from '../../shared/taskRights.js'
import {loadTaskForWrite} from './taskSave.js'
import {ctxCan,type AuthCtx} from './staffHandler.js'
import {loadRule} from './groupRules.js'
import {groupEnded} from '../../shared/groupRepeat.js'
import {jstDateKey} from '../../shared/dateKey.js'
import type {ChecklistRow} from './d1Rows.js'
import type {GroupTaskRow,PersonalTaskRow} from './ownWorkRows.js'

interface Owner {prefix:string,editable:boolean}
const actorOf=(who:AuthCtx)=>who.staffId||'owner'
export const personalPrefix=(code:string,actor:string,id='')=>code+'/personal-files/'+actor+'/'+(id?id+'/':'')
const routinePrefix=(code:string,id:string)=>code+'/routine-files/'+id+'/'

async function shared(db:D1Database,code:string,who:AuthCtx,id:string):Promise<Owner|null>{
  const t=await loadTaskForWrite(db,code,id)
  if(!t||t.deleted_at||t.kind||(t.visibility&&!who.isAdmin)) return null
  return {prefix:code+'/task-files/'+id+'/',editable:canEdit({id,doneAt:t.done_at,createdById:t.created_by_id,createdBy:t.created_by},
    {id:actorOf(who),admin:who.isAdmin,owner:!who.staffId,canCreate:ctxCan(who,'task.create'),editOthers:ctxCan(who,'task.editOthers')})}
}
async function personal(db:D1Database,code:string,who:AuthCtx,id:string):Promise<Owner|null>{
  const actor=actorOf(who)
  const row=await db.prepare('SELECT * FROM personal_tasks WHERE shop_code=? AND actor_id=? AND id=?').bind(code,actor,id).first<PersonalTaskRow>()
  return row ? {prefix:personalPrefix(code,actor,id),editable:row.frequency!=='once'||row.completed_json==='{}'} : null
}
async function group(db:D1Database,code:string,who:AuthCtx,id:string):Promise<Owner|null>{
  const actor=actorOf(who),prefix=code+'/group-files/'+id+'/'
  const rule=await loadRule(db,code,id)
  if(rule){
    const mine=who.isAdmin||rule.creator===actor
    return mine||rule.ids.includes(actor) ? {prefix,editable:mine&&!groupEnded(rule,jstDateKey(Date.now()))} : null
  }
  const {results:rows}=await db.prepare('SELECT * FROM group_tasks WHERE shop_code=? AND id=? AND cancelled_at IS NULL')
    .bind(code,id).all<GroupTaskRow&{creator:string}>()
  const mine=who.isAdmin||rows[0]?.creator===actor
  if(!rows.length||!(mine||rows.some(r=>r.actor_id===actor))) return null
  return {prefix,editable:mine&&rows.some(r=>!r.done_at)}
}
async function routine(db:D1Database,code:string,who:AuthCtx,id:string):Promise<Owner|null>{
  const cl=await db.prepare('SELECT * FROM checklists WHERE id=? AND shop_code=?').bind(id,code).first<ChecklistRow>()
  if(!cl||cl.deleted_at) return null
  return {prefix:routinePrefix(code,id),editable:who.isAdmin||cl.created_by_id===actorOf(who)||ctxCan(who,'task.editOthers')}
}
export async function fileOwner(db:D1Database,code:string,who:AuthCtx,of:string,id:string):Promise<Owner|null>{
  if(of==='') return shared(db,code,who,id)
  if(of==='personal') return personal(db,code,who,id)
  if(of==='group') return group(db,code,who,id)
  return of==='routine' ? routine(db,code,who,id) : null
}

/** 自分のみの業務・スタッフを消したあとの片付け */
export async function purgeFiles(bucket:R2Bucket|undefined,prefix:string){
  if(!bucket) return
  let cursor:string|undefined
  do{
    const page=await bucket.list({prefix,cursor})
    if(page.objects.length) await bucket.delete(page.objects.map(o=>o.key))
    cursor=page.truncated?page.cursor:undefined
  }while(cursor)
}
/** 「この日から」変えた定期へ、元の定期の添付を写す */
export async function copyRoutineFiles(bucket:R2Bucket|undefined,code:string,from:string,to:string){
  if(!bucket) return
  const prefix=routinePrefix(code,from)
  for(const o of (await bucket.list({prefix})).objects){
    const file=await bucket.get(o.key)
    if(file) await bucket.put(routinePrefix(code,to)+o.key.slice(prefix.length),await file.arrayBuffer(),{httpMetadata:{contentType:'application/octet-stream'}})
  }
}
