import { utcDateKey, jstDateKey } from '../../shared/dateKey.js'
import { frequency } from '../../shared/monthRules.js'
import { groupOn } from '../../shared/groupRepeat.js'
import { ctxCan, type AuthCtx } from './staffHandler.js'
import type { GroupTaskRow } from './ownWorkRows.js'
import { getField } from './unknownField.js'
import { loadClosed } from './storeClosed.js'
import { detailsView, pickTicks, readDetails, type DetailCols, type Details } from './ownDetails.js'
import { activeIds, changeRule, createRule, ensureOccurrence, loadRule, loadRules, type Rule } from './groupRules.js'

type Scope={db:D1Database,code:string,actor:string,ctx:AuthCtx}
type Member={id:string,at:string|null}
const deny=()=>({_status:403,error:'この操作はできません'})
const bad=()=>({_status:400,error:'名前・期限・対象者を確認してください'})
const stale=()=>({_status:409,error:'内容が変わりました。最新の状態を確認してください'})

/** 時刻・メモ・サブタスク（あるものだけ返す） */
function extras(r:DetailCols) {
  const {time,endTime,note,steps}=detailsView(r)
  return {...(time?{time}:{}),...(endTime?{endTime}:{}),...(note?{note}:{}),...(steps.length?{steps}:{})}
}
/** 自分の分。サブタスクの✓は本人にだけ返す */
function mineView(r:GroupTaskRow) {
  const ids:unknown=r.ticks_json?JSON.parse(r.ticks_json):[]
  return {done:!!r.done_at,version:r.revision,...(Array.isArray(ids)&&ids.length?{ticks:ids.filter((x):x is string=>typeof x==='string')}:{})}
}
function summary(rows:GroupTaskRow[],{actor,ctx}:Scope) {
  const first=rows[0]
  if (!first) throw new Error('Missing group task')
  const mine=rows.find(r=>r.actor_id===actor)
  const count=rows.filter(r=>r.done_at).length
  const members:Member[]|undefined=ctx.isAdmin ? rows.map(r=>({id:r.actor_id,at:r.done_at})) : undefined
  return {id:first.id,text:first.body,day:first.due_day,...(first.start_day ? {start:first.start_day} : {}),percent:Math.floor(count*100/rows.length),
    ...extras(first),
    mine:mine ? mineView(mine) : null,...(members ? {members} : {}),...(first.rule_id ? {rule:first.rule_id} : {})}
}
// 決まりを変えられるのは作った人と管理者
const owns=({actor,ctx}:Scope,rule:Rule)=>ctx.isAdmin||rule.creator===actor
/** 今日の回のうち、まだ誰も付けていないもの（行が無い） */
function waiting(rule:Rule,day:string,active:Set<string>,{actor,ctx}:Scope) {
  const ids=rule.ids.filter(id=>active.has(id))
  if (!ids.length) return []
  return [{id:rule.id+'.'+day,text:rule.text,day,...extras(rule.details),percent:0,mine:ids.includes(actor)?{done:false,version:0}:null,
    ...(ctx.isAdmin?{members:ids.map((id):Member=>({id,at:null}))}:{}),rule:rule.id}]
}
async function list(scope:Scope,days:number) {
  const {db,actor,code,ctx}=scope
  const now=Date.now(),today=jstDateKey(now)
  const rows=await db.prepare(`SELECT g.id,g.body,g.due_day,g.start_day,g.actor_id,g.done_at,g.revision,g.rule_id,g.due_time,g.end_time,g.note,g.steps_json,g.ticks_json FROM group_tasks g WHERE g.shop_code=? AND g.cancelled_at IS NULL AND (g.rule_id IS NULL OR g.due_day>=?)
    AND (?=1 OR g.creator=? OR EXISTS(SELECT 1 FROM group_tasks m
      WHERE m.shop_code=g.shop_code AND m.id=g.id AND m.actor_id=?))
    ORDER BY g.due_day,g.id,g.actor_id`).bind(code,jstDateKey(now-days*86400_000),ctx.isAdmin?1:0,actor,actor).all<GroupTaskRow>()
  const groups=new Map<string,GroupTaskRow[]>()
  for (const row of rows.results) {
    const group=groups.get(row.id) ?? []
    group.push(row)
    groups.set(row.id,group)
  }
  const rules=(await loadRules(db,code)).filter(x=>owns(scope,x)||x.ids.includes(actor))
  const [closed,active]=rules.length ? await Promise.all([loadClosed(db,code),activeIds(db,code)]) : [null,new Set<string>()]
  const made=new Set(rules.length ? (await db.prepare('SELECT DISTINCT id FROM group_tasks WHERE shop_code=? AND rule_id IS NOT NULL AND due_day=?')
    .bind(code,today).all<{id:string}>()).results.map(x=>x.id) : [])
  const open=rules.filter(x=>groupOn(x,closed,today)&&!made.has(x.id+'.'+today)).flatMap(x=>waiting(x,today,active,scope))
  return {actor,repeats:true,periods:true,details:true,groups:[...Array.from(groups.values(),rows=>summary(rows,scope)),...open],
    closed:closed ? {week:closed.week,dates:closed.dates} : null,
    rules:rules.map(x=>({id:x.id,text:x.text,start:x.start,repeat:x.repeat,end:x.end,version:x.version,editable:owns(scope,x),...extras(x.details),
      ...(owns(scope,x)?{ids:x.ids}:{})}))}
}
type Notify=(ids:string[])=>void
const validDay=(v:unknown):v is string=>typeof v==='string'&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&utcDateKey(v)===v
// 全員のやることの入力（文字・日付・対象者2〜100人）。合わなければ null。
// end は終わる日（1回だけなら day が始まりで、end が期限。繰り返しなら最後の日）。送ってこなければ day が期限
function _newInput(input:unknown):{text:string,day:string,end:string|null,ids:string[]}&Details|null {
  const text=getField(input,'text'),day=getField(input,'day'),end=getField(input,'end')??null,ids:unknown=getField(input,'ids')
  if (typeof text!=='string'||!text.trim()||text.length>200||!validDay(day)) return null
  if (end!==null&&(!validDay(end)||end<day)) return null
  if (!Array.isArray(ids)||ids.length<2||ids.length>100||new Set(ids).size!==ids.length||
      !ids.every((id:unknown):id is string=>typeof id==='string' && !!id)) return null
  const more=readDetails(input)
  return more?{text,day,end,ids,...more}:null
}
async function create({db,code,actor,ctx}:Scope,input:unknown,notify?:Notify) {
  if (!ctxCan(ctx,'task.create')) return deny()
  const got=_newInput(input)
  if (!got) return bad()
  const {text,day,end,ids,time,endTime,note,steps}=got
  const repeat=getField(input,'repeat')??'once'
  if (!frequency(repeat)) return bad()
  if (repeat!=='once') {
    const rule=await createRule(db,code,actor,{...got,text:text.trim(),repeat})
    if (!rule) return bad()
    notify?.(ids.filter(person=>person!==actor))
    return {ok:true,id:rule}
  }
  const id=crypto.randomUUID()
  const result=await db.prepare(`INSERT INTO group_tasks(shop_code,id,actor_id,creator,body,due_day,start_day,due_time,end_time,note,steps_json)
    WITH selected AS (SELECT value AS person FROM json_each(?)),
    valid AS (SELECT person FROM selected WHERE person='owner' OR person IN
      (SELECT id FROM staff WHERE shop_code=? AND status='active'))
    SELECT ?,?,person,?,?,?,?,?,?,?,? FROM valid WHERE (SELECT count(*) FROM valid)=?`)
    .bind(JSON.stringify(ids),code,code,id,actor,text.trim(),end??day,end?day:null,time,endTime,note,steps,ids.length).run()
  if (!result.meta.changes) return bad()
  notify?.(ids.filter(person=>person!==actor))
  return {ok:true,id}
}
// 退職・停止中の未実施者だけを入れ替える。ほかの対象者の実施日時を維持。
async function replaceMember({db,code,ctx,actor}:Scope,input:unknown,notify?:Notify){
  if(!ctx.isAdmin) return deny()
  const id=getField(input,'id'),from=getField(input,'from'),to=getField(input,'to')
  if(typeof id!=='string'||typeof from!=='string'||typeof to!=='string'||from==='owner'||from===to) return bad()
  const result=await db.prepare(`UPDATE group_tasks SET actor_id=?,ticks_json=NULL,revision=revision+1,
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
/** 自分のサブタスクの✓を、送ってきた分に置き換える（自分の分を済ませる前だけ） */
async function tick({db,code,actor}:Scope,input:unknown) {
  const id=getField(input,'id'),version=getField(input,'version')
  if (typeof id!=='string'||typeof version!=='number'||!Number.isSafeInteger(version)) return bad()
  const where='WHERE shop_code=? AND id=? AND actor_id=? AND revision=? AND cancelled_at IS NULL AND done_at IS NULL',args=[code,id,actor,version]
  const row=await db.prepare('SELECT steps_json FROM group_tasks '+where).bind(...args).first<Pick<GroupTaskRow,'steps_json'>>()
  if (!row) return stale()
  const ids=pickTicks(row.steps_json,getField(input,'ids'))
  if (!ids) return bad()
  const result=await db.prepare('UPDATE group_tasks SET ticks_json=?,revision=revision+1 '+where).bind(JSON.stringify(ids),...args).run()
  return result.meta.changes ? {ok:true} : stale()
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
async function rule(scope:Scope,input:unknown) {
  const id=getField(input,'id'),found=typeof id==='string' ? await loadRule(scope.db,scope.code,id) : null
  if (!found) return stale()
  if (!owns(scope,found)) return deny()
  const done=await changeRule(scope.db,scope.code,found,input)
  return done===null ? bad() : done ? {ok:true} : stale()
}
// 繰り返しの回は、最初に付ける・取り下げるときに行を作る（見られない人の操作では作らない）
async function _occurrenceFor({db,code,ctx,actor}:Scope,op:unknown,target:unknown) {
  if (!(op==='mark'||op==='steps'||op==='cancel'||op==='replace')||typeof target!=='string'||!target.includes('.')) return
  const found=await loadRule(db,code,target.split('.')[0]??'')
  if (found&&(ctx.isAdmin||(op==='mark'||op==='steps')&&found.ids.includes(actor))) await ensureOccurrence(db,code,target)
}
export async function groupTasks(db:D1Database,code:string,ctx:AuthCtx|null,input?:unknown,{notify,days=31}:{notify?:Notify,days?:number}={}) {
  if (!ctx || ctx.shopCode!==code) return deny()
  const scope={db,code,ctx,actor:ctx.staffId||'owner'}
  if (input===undefined) return list(scope,days)
  if (getField(input,'actor')!==scope.actor) return deny()
  const op=getField(input,'op'),target=getField(input,'id')
  if (op==='end'||op==='members') return rule(scope,input)
  await _occurrenceFor(scope,op,target)
  if(op==='steps') return tick(scope,input)
  if(op==='replace') return replaceMember(scope,input,notify)
  return op==='add'?create(scope,input,notify):update(scope,input)
}
