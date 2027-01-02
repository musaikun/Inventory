// 全員完了の繰り返し（UX-001・migration 0069）。決まりだけを持ち、各回の行は誰かが付けた・取り下げたときに作る。
// 停止・退職した人は、まだ行を作っていない回の対象から外れる
import { frequency } from '../../shared/monthRules.js'
import { groupEnded, groupOn, type GroupSpan } from '../../shared/groupRepeat.js'
import { utcDateKey, jstDateKey } from '../../shared/dateKey.js'
import { getField } from './unknownField.js'
import { loadClosed } from './storeClosed.js'
import type { DetailCols, Details } from './ownDetails.js'

const DAY = 86400_000
const RULES_MAX = 200
interface GroupRuleRow extends DetailCols { id: string, creator: string, body: string, start_day: string, frequency: string, members_json: string, end_day: string | null, revision: number }
export interface Rule extends GroupSpan { id: string, creator: string, text: string, ids: string[], version: number, details: DetailCols }

function view(r: GroupRuleRow): Rule | null {
  let ids: unknown = null
  try { ids = JSON.parse(r.members_json) } catch { /* 壊れた値は既定のまま */ }
  if (!frequency(r.frequency) || !Array.isArray(ids)) return null
  return { id: r.id, creator: r.creator, text: r.body, start: r.start_day, repeat: r.frequency, end: r.end_day,
    ids: ids.filter((x: unknown): x is string => typeof x === 'string'), version: r.revision,
    details: { due_time: r.due_time, end_time: r.end_time, note: r.note, steps_json: r.steps_json } }
}
export async function loadRules(db: D1Database, code: string): Promise<Rule[]> {
  const rows = await db.prepare('SELECT * FROM group_rules WHERE shop_code=? ORDER BY start_day,id').bind(code).all<GroupRuleRow>()
  return rows.results.flatMap(r => view(r) ?? [])
}
export async function loadRule(db: D1Database, code: string, id: string): Promise<Rule | null> {
  const r = await db.prepare('SELECT * FROM group_rules WHERE shop_code=? AND id=?').bind(code, id).first<GroupRuleRow>()
  return r ? view(r) : null
}
/** 対象のうち、今も使える人（オーナーは名簿に無くても数える） */
export async function activeIds(db: D1Database, code: string): Promise<Set<string>> {
  const rows = await db.prepare("SELECT id FROM staff WHERE shop_code=? AND status='active'").bind(code).all<{ id: string }>()
  return new Set(['owner', ...rows.results.map(r => r.id)])
}

/** 対象者がすべて使える人のときだけ、決まりを作る */
export async function createRule(db: D1Database, code: string, actor: string, f: { text: string, day: string, repeat: string, end: string | null, ids: string[] } & Details, nowMs = Date.now()): Promise<string | null> {
  if (f.day < jstDateKey(nowMs)) return null
  const active = await activeIds(db, code)
  if (!f.ids.every(id => active.has(id))) return null
  const id = crypto.randomUUID()
  const r = await db.prepare(`INSERT INTO group_rules(shop_code,id,creator,body,start_day,frequency,members_json,end_day,due_time,end_time,note,steps_json)
    SELECT ?,?,?,?,?,?,?,?,?,?,?,? WHERE (SELECT count(*) FROM group_rules WHERE shop_code=? AND (end_day IS NULL OR end_day>=?))<${RULES_MAX}`)
    .bind(code, id, actor, f.text, f.day, f.repeat, JSON.stringify(f.ids), f.end, f.time, f.endTime, f.note, f.steps, code, jstDateKey(nowMs)).run()
  return r.meta.changes ? id : null
}

/** 対象者を変える・繰り返しを終える。次に行を作る回から効く（もう付け始めた回はそのまま） */
export async function changeRule(db: D1Database, code: string, rule: Rule, input: unknown, nowMs = Date.now()): Promise<boolean | null> {
  const key = 'WHERE shop_code=? AND id=? AND revision=?', args = [code, rule.id, getField(input, 'version')]
  if (args[2] !== rule.version || groupEnded(rule, jstDateKey(nowMs))) return false
  if (getField(input, 'op') === 'end') {
    const end = utcDateKey(Date.parse(jstDateKey(nowMs)) - DAY)
    return !!(await db.prepare(`UPDATE group_rules SET end_day=?,revision=revision+1 ${key}`).bind(end, ...args).run()).meta.changes
  }
  const ids: unknown = getField(input, 'ids'), active = await activeIds(db, code)
  if (!Array.isArray(ids) || ids.length < 2 || ids.length > 100 || new Set(ids).size !== ids.length ||
      !ids.every((id: unknown) => typeof id === 'string' && active.has(id))) return null
  return !!(await db.prepare(`UPDATE group_rules SET members_json=?,revision=revision+1 ${key}`).bind(JSON.stringify(ids), ...args).run()).meta.changes
}

/** `決まりのid.日付` の回に対象者ぶんの行を作る。もうあれば何もしない。今日と昨日（日をまたいだ画面）の回だけ */
export async function ensureOccurrence(db: D1Database, code: string, id: string, nowMs = Date.now()): Promise<void> {
  const [ruleId = '', day = ''] = id.split('.')
  if (!ruleId || (day !== jstDateKey(nowMs) && day !== jstDateKey(nowMs - DAY))) return
  const rule = await loadRule(db, code, ruleId)
  if (!rule || !groupOn(rule, await loadClosed(db, code), day)) return
  const active = await activeIds(db, code), d = rule.details
  await db.prepare(`INSERT INTO group_tasks(shop_code,id,actor_id,creator,body,due_day,rule_id,due_time,end_time,note,steps_json)
    SELECT ?,?,value,?,?,?,?,?,?,?,? FROM json_each(?) WHERE NOT EXISTS(SELECT 1 FROM group_tasks WHERE shop_code=? AND id=?)`)
    .bind(code, id, rule.creator, rule.text, day, rule.id, d.due_time, d.end_time, d.note, d.steps_json, JSON.stringify(rule.ids.filter(x => active.has(x))), code, id).run()
}
