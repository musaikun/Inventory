// 店の休業日（UX-001・migration 0068）。読むのはチェック表と一緒、変えるのは管理者。前に見ていた版のときだけ書く
import { closedWeek, validClosed, type ClosedDays } from '../../shared/closedDays.js'
import { logStatements, batchWithLog, type LogActor } from './changeLog.js'
import { serverUpdatedAt } from './taskPatch.js'
import { getField } from './unknownField.js'

export interface ClosedView extends ClosedDays { updatedAt: string | null }
interface Row { body_json: string, updated_at: string }
const _view = (r: Row | null): ClosedView => {
  let v: unknown = null
  try { v = JSON.parse(r?.body_json ?? 'null') } catch { /* 壊れた値は既定のまま */ }
  return { ...(validClosed(v) ? { week: v.week, dates: v.dates } : { week: [], dates: [] }), updatedAt: r?.updated_at ?? null }
}
const _row = (db: D1Database, code: string) => db.prepare('SELECT body_json, updated_at FROM store_closed WHERE shop_code = ?').bind(code).first<Row>()

export async function loadClosed(db: D1Database, code: string): Promise<ClosedView> { return _view(await _row(db, code)) }

const WEEK = '日月火水木金土'
const _words = (v: ClosedDays): string => [closedWeek(v, '9999-12-31').split(',').filter(Boolean).map(n => WEEK[Number(n)]).join('・'), ...v.dates.map(([a, b]) => (a === b ? a : `${a}〜${b}`))].filter(Boolean).join('、').slice(0, 200)

export async function saveClosed(db: D1Database, code: string, body: unknown, who: LogActor): Promise<{ _status: number, error: string } | { ok: true, conflict?: true, closed: ClosedView }> {
  const next = { week: getField(body, 'week'), dates: getField(body, 'dates') }
  if (!validClosed(next)) return { _status: 400, error: '休業日を確認してください（臨時の休みは100件まで）' }
  const prev = _view(await _row(db, code))
  if ((getField(body, 'baseUpdatedAt') ?? null) !== prev.updatedAt) return { ok: true, conflict: true, closed: prev }
  const at = serverUpdatedAt(prev.updatedAt)
  const json = JSON.stringify({ week: next.week, dates: next.dates })
  const write = db.prepare(`INSERT INTO store_closed (shop_code, body_json, updated_at) VALUES (?, ?, ?)
    ON CONFLICT(shop_code) DO UPDATE SET body_json = excluded.body_json, updated_at = excluded.updated_at WHERE store_closed.updated_at = ?`)
    .bind(code, json, at, prev.updatedAt ?? '')
  const logs = logStatements(db, code, who, [{ target: 'checklist', targetId: 'closed', action: 'edit', changes: { closed: [_words(prev) || null, _words(next) || null], _name: '店の休業日' } }], undefined,
    { sql: 'SELECT 1 FROM store_closed WHERE shop_code = ? AND updated_at = ? AND body_json = ?', binds: [code, at, json] })
  const [r] = await batchWithLog(db, write, logs)
  if (!r?.meta?.changes) return { ok: true, conflict: true, closed: await loadClosed(db, code) }
  return { ok: true, closed: { week: next.week, dates: next.dates, updatedAt: at } }
}
