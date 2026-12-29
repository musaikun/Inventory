// 定期を「1日だけ」直す（UX-001）。元の定期はその日を休みにし、同じ日に1回だけのチェック表を作る。
// 2つの書き込みは同じ batch。元の版（baseUpdatedAt）が変わっていたら、どちらも書かない
import { cleanItems, cleanTimes, checklistView, CL_NAME_MAX, type ChecklistView } from './checklistHandler.js'
import { checklistChange, logStatements, batchWithLog } from './changeLog.js'
import { serverUpdatedAt } from './taskPatch.js'
import { dayJst } from './taskWrite.js'
import { getField } from './unknownField.js'
import { onBreak, validBreaks } from '../../shared/routineBreaks.js'
import type { ChecklistRow } from './d1Rows.js'

const _ID = /^[\w-]{1,64}$/
const _str = (v: unknown, n: number): string => (typeof v === 'string' ? v.trim().slice(0, n) : '')
const _breaks = (s: string | null | undefined): unknown => { try { const v: unknown = JSON.parse(s ?? '[]'); return v } catch { return [] } }

type OnceResult =
  | { _status: number, code?: string, error: string }
  | { ok: true, stale?: true, conflict?: true, checklist?: ChecklistView, once?: ChecklistView }

export async function handleChecklistOnce(
  db: D1Database, code: string, body: unknown, who: { id?: string, name?: string | null }, { admin, nowIso = new Date().toISOString() }: { admin: boolean, nowIso?: string },
): Promise<OnceResult> {
  const id = _str(getField(body, 'id'), 65), onceId = _str(getField(body, 'onceId'), 65), date = _str(getField(body, 'onlyDate'), 10)
  const name = _str(getField(body, 'name'), CL_NAME_MAX)
  if (!_ID.test(id) || !_ID.test(onceId) || !name || !validBreaks([[date, date]])) return { _status: 400, code: 'invalid_checklist', error: '直す内容と日付を確認してください' }
  if (date < dayJst(nowIso)) return { _status: 400, code: 'invalid_checklist', error: '過ぎた日は直せません' }
  const prev = await db.prepare('SELECT * FROM checklists WHERE id = ? AND shop_code = ?').bind(id, code).first<ChecklistRow>()
  if (!prev || prev.deleted_at || prev.repeat_mode === 'none') return { _status: 404, error: '定期が見つかりません' }
  if (!admin && prev.created_by_id !== who.id) return { _status: 403, code: 'checklist_forbidden', error: 'この定期を直すのは、作った人と管理者だけです' }
  if (getField(body, 'baseUpdatedAt') !== prev.updated_at) return { ok: true, stale: true, conflict: true, checklist: checklistView(prev) }
  const old = _breaks(prev.breaks_json)
  const breaks = [...(validBreaks(old) ? old : []), [date, date]]
  if (prev.end_date && date > prev.end_date) return { _status: 409, error: 'この定期は終了しています' }
  if (onBreak(old, date)) return { _status: 409, error: 'この日はお休みです' }
  if (!validBreaks(breaks)) return { _status: 400, error: 'お休みと1日だけの変更は、合わせて100件までです' }
  const person = getField(body, 'assign') === 'person'
  const assigneeId = person ? _str(getField(body, 'assigneeId'), 64) : ''
  if (person && !assigneeId) return { _status: 400, code: 'invalid_checklist', error: '担当の人を選んでください' }
  const at = serverUpdatedAt(prev.updated_at, nowIso)
  const row: ChecklistRow = {
    id: onceId, shop_code: code, name, items_json: JSON.stringify(cleanItems(getField(body, 'items'))), repeat_mode: 'none', repeat_days: null,
    start_date: date, due_times: cleanTimes(getField(body, 'dueTimes')), assign_mode: person ? 'person' : 'anyone', assignee_id: assigneeId || null,
    assignee_name: person ? (_str(getField(body, 'assigneeName'), 40) || null) : null, breaks_json: null, carry_from: null, paused: 0,
    created_by: _str(who.name, 40), created_by_id: _str(who.id, 64), created_at: at, updated_at: at, deleted_at: null,
  }
  const next: ChecklistRow = { ...prev, breaks_json: JSON.stringify(breaks), updated_at: at }
  // 印がもう付いている日は直さない（記録とチェック表が食い違うため）。確かめと書き込みは同じ文
  const write = db.prepare(`UPDATE checklists SET breaks_json = ?, updated_at = ? WHERE id = ? AND shop_code = ? AND updated_at = ?
    AND NOT EXISTS (SELECT 1 FROM checklist_runs WHERE shop_code = ? AND checklist_id = ? AND run_date = ?)
    AND NOT EXISTS (SELECT 1 FROM checklists WHERE id = ?)`)
    .bind(next.breaks_json, at, id, code, prev.updated_at, code, id, date, onceId)
  const wrote = { sql: 'SELECT 1 FROM checklists WHERE id = ? AND shop_code = ? AND updated_at = ?', binds: [id, code, at] }
  const add = db.prepare(`INSERT INTO checklists (id, shop_code, name, items_json, repeat_mode, start_date, due_times,
      assign_mode, assignee_id, assignee_name, paused, created_by, created_by_id, created_at, updated_at)
    SELECT ?, ?, ?, ?, 'none', ?, ?, ?, ?, ?, 0, ?, ?, ?, ? WHERE EXISTS (${wrote.sql} AND breaks_json = ?) ON CONFLICT(id) DO NOTHING`)
    .bind(onceId, code, name, row.items_json, date, row.due_times, row.assign_mode, row.assignee_id, row.assignee_name,
      row.created_by, row.created_by_id, at, at, ...wrote.binds, next.breaks_json)
  const edit = checklistChange(prev, next), made = checklistChange(null, row)
  const logs = logStatements(db, code, who, [
    ...(edit ? [{ target: 'checklist', targetId: id, ...edit }] : []), ...(made ? [{ target: 'checklist', targetId: onceId, ...made }] : []),
  ], { guard: wrote })
  const [res] = await batchWithLog(db, [write, add], logs)
  if ((res?.meta?.changes ?? 0) === 0) {
    const cur = await db.prepare('SELECT * FROM checklists WHERE id = ? AND shop_code = ?').bind(id, code).first<ChecklistRow>()
    if (cur && cur.updated_at !== prev.updated_at) return { ok: true, stale: true, conflict: true, checklist: checklistView(cur) }
    return { _status: 409, error: 'この日はもう✓が付いているので、1日だけの変更はできません' }
  }
  return { ok: true, checklist: checklistView(next), once: checklistView(row) }
}
