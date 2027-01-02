import {frequency,personalOn} from '../../shared/monthRules.js'
import { utcDateKey } from '../../shared/dateKey.js'
import type { AuthCtx } from './staffHandler.js'
import type { PersonalTaskRow } from './ownWorkRows.js'
import { getField } from './unknownField.js'
import { serverUpdatedAt } from './taskPatch.js'
import { resultResponse } from './httpResponse.js'
import { readSteps } from './taskStore.js'

const bad = () => ({_status:400,error:'個人タスクの入力を確認してください'})
const stale = () => ({_status:409,error:'内容が変わりました。再読み込みしてください'})
const validDay = (s:unknown):s is string => typeof s==='string' && /^\d{4}-\d{2}-\d{2}$/.test(s) &&
  Number.isFinite(Date.parse(s)) && utcDateKey(s)===s
const NOTE_MAX=500, HHMM=/^([01]\d|2[0-3]):[0-5]\d$/
// サブタスクの✓を残す日数。長く続く毎日の業務で、1行が増え続けないように
const TICK_DAYS=90
type Was = Pick<PersonalTaskRow,'end_day'|'due_time'|'note'|'steps_json'>
const validTime=(v:unknown):v is string|null => v===null || (typeof v==='string' && HHMM.test(v))
const validNote=(v:unknown):v is string|null => v===null || (typeof v==='string' && v.length<=NOTE_MAX)
/** サブタスクを保存する文字に（無ければ null）。1つでも形が違えば undefined */
function stepsJson(v:unknown) {
  const list=readSteps(v)
  if (!Array.isArray(v) || list.length!==v.length) return
  return list.length ? JSON.stringify(list.map(s=>({id:s.id,text:s.text}))) : null
}
/** 時刻・メモ・サブタスク（0072）。送ってこない古い端末では前のまま（was）。形が違えば undefined */
function details(input:unknown,was:Was={end_day:null,due_time:null,note:null,steps_json:null}) {
  const or=(k:string,old:unknown)=>{ const v=getField(input,k); return v===undefined ? old : v }
  const time=or('time',was.due_time), note=or('note',was.note), sent=getField(input,'steps')
  const steps=sent===undefined ? was.steps_json : stepsJson(sent)
  if (!validTime(time) || !validNote(note) || steps===undefined) return
  return {time,note:note?.trim() || null,steps}
}
// was: 直す前の行。終わる日を送ってこない古い端末では、始まりより前にならない限りそのまま
function fields(input:unknown,was?:Was) {
  const text=getField(input,'text'), day=getField(input,'day'), repeat=getField(input,'repeat')
  if (typeof text!=='string' || !text.trim() || text.length>200 || !validDay(day)) return
  if (!frequency(repeat)) return
  const sent=getField(input,'end'), end=sent===undefined ? (was?.end_day && was.end_day>=day ? was.end_day : null) : sent
  if (end!==null && (!validDay(end) || end<day)) return
  const more=details(input,was)
  return more && {text:text.trim(),day,repeat,end,...more}
}
function completed(raw:string) {
  const data:unknown=JSON.parse(raw)
  if (!data || typeof data!=='object' || Array.isArray(data)) return []
  return Object.keys(data).filter(validDay)
}
/** 日ごとに済んだサブタスクの id */
function ticks(raw:string|null):Record<string,string[]> {
  const data:unknown=raw ? JSON.parse(raw) : {}
  return Object.fromEntries(Object.keys(data && typeof data==='object' ? data : {}).filter(validDay).map(d=>{
    const ids:unknown=getField(data,d)
    return [d,Array.isArray(ids) ? ids.filter((x):x is string=>typeof x==='string') : []]
  }))
}
type Scope = {db:D1Database, code:string, actor:string}
const key = 'shop_code=? AND actor_id=? AND id=? AND updated_at=?'
async function list({db,code,actor}:Scope) {
  const rows=await db.prepare('SELECT * FROM personal_tasks WHERE shop_code=? AND actor_id=? ORDER BY start_day, id')
    .bind(code,actor).all<PersonalTaskRow>()
  return {actor,periods:true,details:true,personal:rows.results.map(r=>({id:r.id,text:r.body,day:r.start_day,repeat:r.frequency,end:r.end_day,
    time:r.due_time,note:r.note,steps:readSteps(r.steps_json).map(s=>({id:s.id,text:s.text})),ticks:ticks(r.ticks_json),
    completed:completed(r.completed_json),version:r.updated_at}))}
}
async function insert({db,code,actor}:Scope,input:unknown) {
  const f=fields(input)
  if (!f) return bad()
  const result=await db.prepare(`INSERT INTO personal_tasks(shop_code,actor_id,id,body,start_day,frequency,end_day,due_time,note,steps_json,updated_at)
    SELECT ?,?,?,?,?,?,?,?,?,?,? WHERE (SELECT count(*) FROM personal_tasks WHERE shop_code=? AND actor_id=?)<500`)
    .bind(code,actor,crypto.randomUUID(),f.text,f.day,f.repeat,f.end,f.time,f.note,f.steps,new Date().toISOString(),code,actor).run()
  return result.meta.changes ? {ok:true} : {_status:409,error:'個人タスクは500件までです'}
}
/** ✓を付けられる日（その業務がある日）。違えば undefined */
function onDay(row:PersonalTaskRow,input:unknown) {
  const day=getField(input,'on')
  if (!validDay(day) || day<row.start_day) return
  if (!personalOn(row.start_day,row.frequency,day) || (row.end_day && day>row.end_day)) return
  return day
}
/** その日に済んだサブタスクを、送ってきた分に置き換える */
function tick(row:PersonalTaskRow,input:unknown) {
  const day=onDay(row,input),sent=getField(input,'ids')
  if (!day || !Array.isArray(sent)) return
  const ids=readSteps(row.steps_json).map(s=>s.id).filter(id=>sent.includes(id))
  const all={...ticks(row.ticks_json),[day]:ids}
  return JSON.stringify(Object.fromEntries(Object.entries(all).filter(([,v])=>v.length).sort(([a],[b])=>b.localeCompare(a)).slice(0,TICK_DAYS)))
}
/** 1回だけの業務の日付を動かしたら、サブタスクの✓も連れて行く */
function movedTicks(row:PersonalTaskRow,f:{day:string,repeat:string}) {
  const had=ticks(row.ticks_json)[row.start_day]
  return row.frequency==='once' && row.start_day!==f.day && had ? JSON.stringify(f.repeat==='once' ? {[f.day]:had} : {}) : row.ticks_json
}
function mark(row:PersonalTaskRow,input:unknown) {
  const day=onDay(row,input), done=getField(input,'done')
  if (!day || typeof done!=='boolean') return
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
  } else if (op==='steps') {
    const json=tick(row,input)
    if (!json) return bad()
    stmt=db.prepare('UPDATE personal_tasks SET ticks_json=?,updated_at=? WHERE '+key).bind(json,at,...args)
  } else if (op==='edit') {
    const f=fields(input,row)
    if (!f || (row.frequency==='once' && completed(row.completed_json).length)) return bad()
    if (completed(row.completed_json).length && (row.start_day!==f.day || row.frequency!==f.repeat)) return bad()
    stmt=db.prepare('UPDATE personal_tasks SET body=?,start_day=?,frequency=?,end_day=?,due_time=?,note=?,steps_json=?,ticks_json=?,updated_at=? WHERE '+key)
      .bind(f.text,f.day,f.repeat,f.end,f.time,f.note,f.steps,movedTicks(row,f),at,...args)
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
