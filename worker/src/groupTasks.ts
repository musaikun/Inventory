import { utcDateKey } from '../../shared/dateKey.js'
import { ctxCan, type AuthCtx } from './staffHandler.js'
import type { GroupTaskRow } from './d1Rows.js'
import { getField } from './unknownField.js'

type Scope={db:D1Database,code:string,actor:string,ctx:AuthCtx}
type Member={id:string,at:string|null}
const deny=()=>({_status:403,error:'この操作はできません'})
const bad=()=>({_status:400,error:'名前・期限・対象者を確認してください'})
const stale=()=>({_status:409,error:'内容が変わりました。最新の状態を確認してください'})

function summary(rows:GroupTaskRow[],{actor,ctx}:Scope) {
  const first=rows[0]
  if (!first) throw new Error('Missing group task')
  const mine=rows.find(r=>r.actor_id===actor)
  const count=rows.filter(r=>r.done_at).length
  const members:Member[]|undefined=ctx.isAdmin ? rows.map(r=>({id:r.actor_id,at:r.done_at})) : undefined
  return {id:first.id,text:first.body,day:first.due_day,percent:Math.floor(count*100/rows.length),
    mine:mine ? {done:!!mine.done_at,version:mine.revision} : null,...(members ? {members} : {})}
}
async function list(scope:Scope) {
  const {db,actor,code,ctx}=scope
  const rows=await db.prepare(`SELECT g.id,g.body,g.due_day,g.actor_id,g.done_at,g.revision FROM group_tasks g WHERE g.shop_code=? AND g.cancelled_at IS NULL
    AND (?=1 OR g.creator=? OR EXISTS(SELECT 1 FROM group_tasks m
      WHERE m.shop_code=g.shop_code AND m.id=g.id AND m.actor_id=?))
    ORDER BY g.due_day,g.id,g.actor_id`).bind(code,ctx.isAdmin?1:0,actor,actor).all<GroupTaskRow>()
  const groups=new Map<string,GroupTaskRow[]>()
  for (const row of rows.results) {
    const group=groups.get(row.id) ?? []
    group.push(row)
    groups.set(row.id,group)
  }
  return {actor,groups:Array.from(groups.values(),rows=>summary(rows,scope))}
}
type Notify=(ids:string[])=>void
async function create({db,code,actor,ctx}:Scope,input:unknown,notify?:Notify) {
  if (!ctxCan(ctx,'task.create')) return deny()
  const text=getField(input,'text'),day=getField(input,'day'),ids:unknown=getField(input,'ids')
  if (typeof text!=='string'||!text.trim()||text.length>200||typeof day!=='string'||
      !/^\d{4}-\d{2}-\d{2}$/.test(day)||!Number.isFinite(Date.parse(day))||utcDateKey(day)!==day) return bad()
  if (!Array.isArray(ids)||ids.length<2||ids.length>100||new Set(ids).size!==ids.length||
      !ids.every((id:unknown):id is string=>typeof id==='string' && !!id)) return bad()
  const id=crypto.randomUUID()
  const result=await db.prepare(`INSERT INTO group_tasks(shop_code,id,actor_id,creator,body,due_day)
    WITH selected AS (SELECT value AS person FROM json_each(?)),
    valid AS (SELECT person FROM selected WHERE person='owner' OR person IN
      (SELECT id FROM staff WHERE shop_code=? AND status='active'))
    SELECT ?,?,person,?,?,? FROM valid WHERE (SELECT count(*) FROM valid)=?`)
    .bind(JSON.stringify(ids),code,code,id,actor,text.trim(),day,ids.length).run()
  if (!result.meta.changes) return bad()
  notify?.(ids.filter(person=>person!==actor))
  return {ok:true,id}
}
// 退職・停止中の未実施者だけを入れ替える。ほかの対象者の実施日時を維持。
async function replaceMember({db,code,ctx,actor}:Scope,input:unknown,notify?:Notify){
  if(!ctx.isAdmin) return deny()
  const id=getField(input,'id'),from=getField(input,'from'),to=getField(input,'to')
  if(typeof id!=='string'||typeof from!=='string'||typeof to!=='string'||from==='owner'||from===to) return bad()
  const result=await db.prepare(`UPDATE group_tasks SET actor_id=?,revision=revision+1,
    marks=json_insert(marks,'$[#]',json_object('at',CURRENT_TIMESTAMP,'from',?,'to',?,'by',?))
    WHERE shop_code=? AND id=? AND actor_id=? AND done_at IS NULL AND cancelled_at IS NULL
    AND NOT EXISTS(SELECT 1 FROM staff WHERE shop_code=? AND id=? AND status='active')
    AND (?='owner' OR EXISTS(SELECT 1 FROM staff WHERE shop_code=? AND id=? AND status='active'))
    AND NOT EXISTS(SELECT 1 FROM group_tasks WHERE shop_code=? AND id=? AND actor_id=?)`)
    .bind(to,from,to,actor,code,id,from,code,from,to,code,to,code,id,to).run()
  if(!result.meta.changes) return stale()
  if(to!==actor) notify?.([to])
  return {ok:true}
}
async function update({db,code,actor,ctx}:Scope,input:unknown) {
  const id=getField(input,'id'),op=getField(input,'op')
  if (typeof id!=='string') return bad()
  if (op==='cancel') {
    if (!ctx.isAdmin) return deny()
    const result=await db.prepare(`UPDATE group_tasks SET cancelled_at=CURRENT_TIMESTAMP WHERE shop_code=? AND id=? AND cancelled_at IS NULL
      AND EXISTS(SELECT 1 FROM group_tasks WHERE shop_code=? AND id=? AND done_at IS NULL)`)
      .bind(code,id,code,id).run()
    return result.meta.changes ? {ok:true} : stale()
  }
  const done=getField(input,'done'),version=getField(input,'version')
  if (op!=='mark'||typeof done!=='boolean'||typeof version!=='number'||!Number.isSafeInteger(version)) return bad()
  const result=await db.prepare(`UPDATE group_tasks SET done_at=?,revision=revision+1,
    marks=json_insert(marks,'$[#]',json_object('at',CURRENT_TIMESTAMP,'done',?))
    WHERE shop_code=? AND id=? AND actor_id=? AND cancelled_at IS NULL AND revision=? AND (done_at IS NULL)=?`)
    .bind(done?new Date().toISOString():null,done?1:0,code,id,actor,version,done?1:0).run()
  return result.meta.changes ? {ok:true} : stale()
}
export async function groupTasks(db:D1Database,code:string,ctx:AuthCtx|null,input?:unknown,notify?:Notify) {
  if (!ctx || ctx.shopCode!==code) return deny()
  const scope={db,code,ctx,actor:ctx.staffId||'owner'}
  if (input===undefined) return list(scope)
  if (getField(input,'actor')!==scope.actor) return deny()
  if(getField(input,'op')==='replace') return replaceMember(scope,input,notify)
  return getField(input,'op')==='add'?create(scope,input,notify):update(scope,input)
}
