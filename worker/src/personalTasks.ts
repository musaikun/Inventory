import {frequency,personalOn} from '../../shared/monthRules.js'
import { utcDateKey } from '../../shared/dateKey.js'
import type { AuthCtx } from './staffHandler.js'
import type { PersonalTaskRow } from './ownWorkRows.js'
import { getField } from './unknownField.js'
import { serverUpdatedAt } from './taskPatch.js'
import { resultResponse } from './httpResponse.js'

const bad = () => ({_status:400,error:'個人タスクの入力を確認してください'})
const stale = () => ({_status:409,error:'内容が変わりました。再読み込みしてください'})
const validDay = (s:unknown):s is string => typeof s==='string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(Date.parse(s)) && utcDateKey(s)===s
// was: 直す前の終わる日。送ってこない古い端末では、始まりより前にならない限りそのまま
function fields(input:unknown,was:string|null=null) {
  const text=getField(input,'text'), day=getField(input,'day'), repeat=getField(input,'repeat')
  if (typeof text!=='string' || !text.trim() || text.length>200 || !validDay(day)) return
  if (!frequency(repeat)) return
  const sent=getField(input,'end'), end=sent===undefined ? (was && was>=day ? was : null) : sent
  if (end!==null && (!validDay(end) || end<day)) return
  return {text:text.trim(),day,repeat,end}
}
function completed(raw:string) {
  const data:unknown=JSON.parse(raw)
  if (!data || typeof data!=='object' || Array.isArray(data)) return []
  return Object.keys(data).filter(validDay)
}
type Scope = {db:D1Database, code:string, actor:string}
const key = 'shop_code=? AND actor_id=? AND id=? AND updated_at=?'
async function list({db,code,actor}:Scope) {
  const rows=await db.prepare('SELECT * FROM personal_tasks WHERE shop_code=? AND actor_id=? ORDER BY start_day, id')
    .bind(code,actor).all<PersonalTaskRow>()
  return {actor,periods:true,personal:rows.results.map(r=>({id:r.id,text:r.body,day:r.start_day,repeat:r.frequency,end:r.end_day,
    completed:completed(r.completed_json),version:r.updated_at}))}
}
async function insert({db,code,actor}:Scope,input:unknown) {
  const f=fields(input)
  if (!f) return bad()
  const result=await db.prepare(`INSERT INTO personal_tasks(shop_code,actor_id,id,body,start_day,frequency,end_day,updated_at)
    SELECT ?,?,?,?,?,?,?,? WHERE (SELECT count(*) FROM personal_tasks WHERE shop_code=? AND actor_id=?)<500`)
    .bind(code,actor,crypto.randomUUID(),f.text,f.day,f.repeat,f.end,new Date().toISOString(),code,actor).run()
  return result.meta.changes ? {ok:true} : {_status:409,error:'個人タスクは500件までです'}
}
function mark(row:PersonalTaskRow,input:unknown) {
  const day=getField(input,'on'), done=getField(input,'done')
  if (!validDay(day) || day<row.start_day || typeof done!=='boolean') return
  if (!personalOn(row.start_day,row.frequency,day) || (row.end_day && day>row.end_day)) return
  const days=new Set(completed(row.completed_json))
  if (done) days.add(day)
  else days.delete(day)
  return JSON.stringify(Object.fromEntries(Array.from(days,d=>[d,true])))
}
async function update({db,code,actor}:Scope,input:unknown) {
  const op=getField(input,'op'),id=getField(input,'id'),version=getField(input,'version')
  if (typeof id!=='string' || typeof version!=='string') return bad()
  const args=[code,actor,id,version]
  const row=await db.prepare('SELECT * FROM personal_tasks WHERE '+key).bind(...args).first<PersonalTaskRow>()
  if (!row) return stale()
  const at=serverUpdatedAt(version)
  let stmt:D1PreparedStatement
  if (op==='remove') stmt=db.prepare('DELETE FROM personal_tasks WHERE '+key).bind(...args)
  else if (op==='mark') {
    const json=mark(row,input)
    if (!json) return bad()
    stmt=db.prepare('UPDATE personal_tasks SET completed_json=?,updated_at=? WHERE '+key).bind(json,at,...args)
  } else if (op==='edit') {
    const f=fields(input,row.end_day)
    if (!f || (row.frequency==='once' && completed(row.completed_json).length)) return bad()
    if (completed(row.completed_json).length && (row.start_day!==f.day || row.frequency!==f.repeat)) return bad()
    stmt=db.prepare('UPDATE personal_tasks SET body=?,start_day=?,frequency=?,end_day=?,updated_at=? WHERE '+key)
      .bind(f.text,f.day,f.repeat,f.end,at,...args)
  } else return bad()
  return (await stmt.run()).meta.changes ? {ok:true} : stale()
}

export async function personalTasks(db:D1Database,code:string,ctx:AuthCtx|null,input?:unknown) {
  if (!ctx || ctx.shopCode!==code) return {_status:403,error:'本人のログインが必要です'}
  const scope={db,code,actor:ctx.staffId || 'owner'}
  if (input===undefined) return list(scope)
  if (getField(input,'actor')!==scope.actor) return {_status:403,error:'利用者が変わりました'}
  return getField(input,'op')==='add' ? insert(scope,input) : update(scope,input)
}

export function personalResponse(result:unknown,origin:string,allowedOrigin:string) {
  const response=resultResponse(result,origin,allowedOrigin)
  response.headers.set('Cache-Control','private, no-store')
  return response
}
