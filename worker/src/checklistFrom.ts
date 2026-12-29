// 定期を「この日から」変える（UX-001）。元の定期は前の日で終わりにし、同じ日から新しい定期を始める。
// 2つの書き込みは同じ batch。元の版（baseUpdatedAt）が変わっていたら、どちらも書かない。過ぎた日の記録は元の定期に残る
import { CL_NAME_MAX, CL_REPEAT, checklistView, cleanDays, cleanItems, cleanTimes, type ChecklistView } from './checklistHandler.js'
import { checklistChange, logStatements, batchWithLog } from './changeLog.js'
import { serverUpdatedAt } from './taskPatch.js'
import { dayJst } from './taskWrite.js'
import { getField } from './unknownField.js'
import { validBreaks } from '../../shared/routineBreaks.js'
import { utcDateKey } from '../../shared/dateKey.js'
import type { ChecklistRow } from './d1Rows.js'

const _ID = /^[\w-]{1,64}$/
const _str = (v: unknown, n: number): string => (typeof v === 'string' ? v.trim().slice(0, n) : '')
const _bad = (error: string) => ({ _status: 400, code: 'invalid_checklist', error })
/** 新しい定期へ移すお休み（始める日より前に終わったものは移さない） */
function _breaks(json: string | null | undefined, date: string): string | null {
  let v: unknown = null
  try { v = JSON.parse(json ?? '[]') } catch { /* 壊れた値は既定のまま */ }
  const left = validBreaks(v) ? v.filter(([, end]) => end >= date) : []
  return left.length ? JSON.stringify(left) : null
}

type FromResult =
  | { _status: number, code?: string, error: string }
  | { ok: true, stale?: true, conflict?: true, checklist?: ChecklistView, next?: ChecklistView }

export async function handleChecklistFrom(
  db: D1Database, code: string, body: unknown, who: { id?: string, name?: string | null }, { admin, nowIso = new Date().toISOString() }: { admin: boolean, nowIso?: string },
): Promise<FromResult> {
  const id = _str(getField(body, 'id'), 65), nextId = _str(getField(body, 'nextId'), 65), date = _str(getField(body, 'fromDate'), 10)
  const name = _str(getField(body, 'name'), CL_NAME_MAX)
  if (!_ID.test(id) || !_ID.test(nextId) || id === nextId || !name || !validBreaks([[date, date]])) return _bad('直す内容と日付を確認してください')
  if (date <= dayJst(nowIso)) return _bad('明日より後の日を選んでください')
  const repeat = CL_REPEAT.find(k => k !== 'none' && k === getField(body, 'repeat'))
  const days = cleanDays(repeat, getField(body, 'repeatDays'))
  if (!repeat || (repeat !== 'daily' && !days)) return _bad('繰り返す曜日・日を選んでください')
  const person = getField(body, 'assign') === 'person', assigneeId = person ? _str(getField(body, 'assigneeId'), 64) : ''
  if (person && !assigneeId) return _bad('担当の人を選んでください')
  const prev = await db.prepare('SELECT * FROM checklists WHERE id = ? AND shop_code = ?').bind(id, code).first<ChecklistRow>()
  if (!prev || prev.deleted_at || prev.repeat_mode === 'none') return { _status: 404, error: '定期が見つかりません' }
  if (!admin && prev.created_by_id !== who.id) return { _status: 403, code: 'checklist_forbidden', error: 'この定期を直すのは、作った人と管理者だけです' }
  if (getField(body, 'baseUpdatedAt') !== prev.updated_at) return { ok: true, stale: true, conflict: true, checklist: checklistView(prev) }
  if (prev.paused) return { _status: 409, error: '停止中の定期です。再開してから変えてください' }
  if (date <= prev.start_date) return { _status: 409, error: 'この定期が始まる日より後を選んでください' }
  if (prev.end_date && date > prev.end_date) return { _status: 409, error: 'この定期が終わる日までを選んでください' }
  const at = serverUpdatedAt(prev.updated_at, nowIso)
  const ended: ChecklistRow = { ...prev, end_date: utcDateKey(Date.parse(date) - 86400_000), updated_at: at }
  const carry = getField(body, 'carryOver')
  const row = {
    id: nextId, shop_code: code, name, items_json: JSON.stringify(cleanItems(getField(body, 'items'))), repeat_mode: repeat, repeat_days: days, start_date: date,
    due_times: cleanTimes(getField(body, 'dueTimes')), assign_mode: person ? 'person' : 'anyone', assignee_id: assigneeId || null,
    assignee_name: person ? (_str(getField(body, 'assigneeName'), 40) || null) : null, paused: 0,
    // 作った人は元のまま（直せる人を変えない）
    created_by: prev.created_by, created_by_id: prev.created_by_id, created_at: at, updated_at: at, deleted_at: null,
    breaks_json: _breaks(prev.breaks_json, date), carry_from: (carry === undefined ? !!prev.carry_from : carry === true) ? date : null,
    end_date: prev.end_date ?? null, allow_skip: prev.allow_skip ?? 1, on_closed: prev.on_closed ?? 0,
  } satisfies ChecklistRow
  const write = db.prepare(`UPDATE checklists SET end_date = ?, updated_at = ? WHERE id = ? AND shop_code = ? AND updated_at = ?
    AND NOT EXISTS (SELECT 1 FROM checklists WHERE id = ?)`).bind(ended.end_date, at, id, code, prev.updated_at, nextId)
  const wrote = { sql: 'SELECT 1 FROM checklists WHERE id = ? AND shop_code = ? AND updated_at = ?', binds: [id, code, at] }
  const cols = Object.keys(row)
  const add = db.prepare(`INSERT INTO checklists (${cols.join(', ')}) SELECT ${cols.map(() => '?').join(', ')}
    WHERE EXISTS (${wrote.sql} AND end_date = ?) ON CONFLICT(id) DO NOTHING`).bind(...Object.values(row), ...wrote.binds, ended.end_date)
  const edit = checklistChange(prev, ended), made = checklistChange(null, row)
  const logs = logStatements(db, code, who, [
    ...(edit ? [{ target: 'checklist', targetId: id, ...edit }] : []), ...(made ? [{ target: 'checklist', targetId: nextId, ...made }] : []),
  ], { guard: wrote })
  const [res] = await batchWithLog(db, [write, add], logs)
  if (!res?.meta?.changes) {
    const cur = await db.prepare('SELECT * FROM checklists WHERE id = ? AND shop_code = ?').bind(id, code).first<ChecklistRow>()
    return { ok: true, stale: true, conflict: true, ...(cur ? { checklist: checklistView(cur) } : {}) }
  }
  return { ok: true, checklist: checklistView(ended), next: checklistView(row) }
}
