// 完了した棚卸を、続きから再開する（User決定 2026-11-30・migration 0039）。
//
// 完了は「その時点の棚卸の確定」（0016 の claim）。再開はそれを取り消して進行中（active）へ戻す。
// - 取り消す前の完了（誰が・いつ・件数・合計・指紋・そのときの記録 snapshot）は session_reopens に残し、消さない
// - 完了の claim（session_completions）を外すので、完了し直すと新しい内容で確定できる（明細・記録は完了で置き換わる）
// - 再開している間も、元の明細（inventory_lines）と記録（store_history）は残す。完了し直すまでは元の値が正
// - 進行中の在庫（store_inventory）を記録の数で作り直す。ルーム・別の端末は、中断中の棚卸と同じ経路で続きから入れる
// - sessions.reopened_at が再開中の目印（破棄・一括削除・記録の削除から守る）。reopen_as_of は最初に完了した時刻で、
//   再開して入れた数は「この時点の在庫」として記録する（論理在庫＝この棚卸＋それより後の入出庫）
//
// 再開できるのは:
//   - 棚卸（発注・取り込みは対象外）で、完了している
//   - 最初に完了してから REOPEN_DAYS 日以内（今の「修正」と同じ期間）
//   - そのあとに別の棚卸を完了していない（記録が確定＝locked になっていない）
//   - ほかに進行中・中断中のセッション（棚卸・発注）が無い（進行中の在庫の控えは店に1つ）
//   - オーナー・管理者、または完了させた本人（ルームのホスト）
import { _now } from './workerUtils.js'
import { batchWithLog, logStatements } from './changeLog.js'
import type { SessionRow, StoreHistoryRow } from './d1Rows.js'
import { getField } from './unknownField.js'

export const REOPEN_DAYS = 3
const DAY_MS = 86400_000

export interface ReopenDeny {
  _status: number
  code: string
  retryable: boolean
  error: string
}

function _deny(status: number, code: string, error: string): ReopenDeny { return { _status: status, code, retryable: false, error } }

/** 記録（snapshot）の数から、進行中の在庫の控え（store_inventory の形）を作る */
// 並びが配列でなければ空（記録はサーバーが作るので普段は配列。崩れた記録で投げて 500 にしない）
const _arr = (v: unknown): readonly unknown[] => (Array.isArray(v) ? v : [])

/** 進行中の在庫の控え（store_inventory.inventory_json の形）。単位・入れた人は記録の値のまま */
export interface ReopenPayload {
  sessionId: string
  inventory: Record<string, { qty: number, unit: unknown, enteredBy: unknown, updatedAt: number }>
  recountFlags: Record<string, { by: string, at: number }>
  notes: Record<string, { text: string, by: string, at: number }>
  removedAt: Record<string, never>
  savedAt: number
}

/** snap は記録（store_history.snapshot_json を解いたもの。確かめる前）。品目名は物の鍵にする（JS と同じく文字にして） */
export function reopenInventoryPayload(sessionId: string, snap: unknown, asOfMs: number, nowMs: number): ReopenPayload {
  const byItem = new Map<unknown, unknown>()
  for (const p of _arr(getField(snap, 'participants'))) {
    for (const it of _arr(getField(p, 'items'))) {
      const item = getField(it, 'item')
      if (item) byItem.set(item, getField(p, 'name') ?? '')
    }
  }
  const inventory: ReopenPayload['inventory'] = {}, recountFlags: ReopenPayload['recountFlags'] = {}, notes: ReopenPayload['notes'] = {}
  for (const it of _arr(getField(snap, 'items'))) {
    const item = getField(it, 'item')
    if (!item) continue
    const key = String(item)
    const rawAt = getField(it, 'at')
    const at = Number(rawAt) > 0 ? Math.min(Number(rawAt), asOfMs) : asOfMs
    const qty = getField(it, 'qty')
    if (typeof qty === 'number') inventory[key] = { qty, unit: getField(it, 'unit') ?? '', enteredBy: byItem.get(item) ?? '', updatedAt: at }
    if (getField(it, 'flagged')) recountFlags[key] = { by: '', at }
    const note = getField(it, 'note')
    if (typeof note === 'string' && note) notes[key] = { text: note, by: '', at }
  }
  return { sessionId, inventory, recountFlags, notes, removedAt: {}, savedAt: nowMs }
}

type ReopenWho = { name?: string | null, id?: string, admin?: boolean }
type ReopenSession = Pick<SessionRow, 'id' | 'type' | 'status' | 'ended_at' | 'import_batch_id' | 'completed_by_id' | 'reopen_as_of'>

/** 棚卸の状態・再開する人・日数で再開できるか。通せば締めた時刻 */
function _reopenable(s: ReopenSession | null, who: ReopenWho, nowMs: number): ReopenDeny | { s: ReopenSession, asOf: string | null, asOfMs: number } {
  if (!s) return _deny(404, 'session_not_found', 'セッションが見つかりません')
  if (s.type === 'order' || s.import_batch_id) return _deny(409, 'not_reopenable', '再開できるのは棚卸だけです')
  if (s.status !== 'completed') return _deny(409, 'not_completed', 'この棚卸は完了していません')
  if (!who.admin && !(who.id && who.id === s.completed_by_id)) {
    return _deny(403, 'forbidden', '再開できるのは、オーナー・管理者と、この棚卸を完了した人です')
  }
  const asOf = s.reopen_as_of || s.ended_at
  const asOfMs = Date.parse(asOf || '')
  if (!Number.isFinite(asOfMs) || nowMs - asOfMs > REOPEN_DAYS * DAY_MS) {
    return _deny(409, 'reopen_expired', `完了から${REOPEN_DAYS}日を過ぎた棚卸は再開できません`)
  }
  return { s, asOf, asOfMs }
}

/** あとに完了した棚卸・記録・進行中の別の作業を見る。通せば記録の写し */
async function _reopenSnapshot(db: D1Database, code: string, s: ReopenSession): Promise<ReopenDeny | { snap: unknown }> {
  const sessionId = s.id
  const newer = await db.prepare(`
    SELECT 1 AS x FROM sessions WHERE shop_code = ? AND type = 'stock' AND status = 'completed' AND deleted_at IS NULL
      AND import_batch_id IS NULL AND id <> ? AND ended_at > ?
  `).bind(code, sessionId, s.ended_at ?? '').first()
  const hist = await db.prepare('SELECT snapshot_json FROM store_history WHERE shop_code = ? AND session_id = ?')
    .bind(code, sessionId).first<Pick<StoreHistoryRow, 'snapshot_json'>>()
  let snap: unknown
  try { snap = hist ? JSON.parse(hist.snapshot_json) : null } catch { snap = null }
  if (newer || getField(snap, 'locked') === true) return _deny(409, 'reopen_locked', 'このあとに別の棚卸を完了しているため、再開できません')
  if (!getField(getField(snap, 'items'), 'length')) return _deny(409, 'record_missing', 'この棚卸の記録が見つからないため、再開できません')
  const other = await db.prepare(`
    SELECT type FROM sessions WHERE shop_code = ? AND status <> 'completed' AND deleted_at IS NULL AND id <> ? LIMIT 1
  `).bind(code, sessionId).first<Pick<SessionRow, 'type'>>()
  if (other) {
    return _deny(409, 'active_exists', `進行中の${other.type === 'order' ? '発注' : '棚卸'}があります。完了するか破棄してから再開してください`)
  }
  return { snap }
}

/** 記録帳（REC-001 段2）: 再開したこと。この再開の控えが書けたときだけ */
function _reopenLedger(db: D1Database, { code, sessionId, now }: { code: string, sessionId: string, now: string }, who: ReopenWho, snap: unknown): D1PreparedStatement[] {
  if (!who.id && !who.name) return []
  return logStatements(db, code, { id: who.id, name: who.name }, [{ target: 'session', targetId: sessionId, action: 'reopen', changes: { type: [null, 'stock'], date: [null, getField(snap, 'date') ?? null] } }], { nowIso: now, guard: { sql: 'SELECT 1 FROM session_reopens WHERE shop_code = ? AND session_id = ? AND reopened_at = ? AND reopened_by_id = ?', binds: [code, sessionId, now, who.id ?? ''] } })
}

/** who は再開する人 */
export async function handleSessionReopen(
  db: D1Database, code: string, sessionId: string, who: ReopenWho = {}, nowMs: number = Date.now(),
): Promise<ReopenDeny | { ok: true, session: { id: string, type: 'stock', status: 'active', reopenedAt: string, reopenAsOf: string | null } }> {
  const s = await db.prepare(`
    SELECT id, type, status, ended_at, import_batch_id, completed_by_id, reopen_as_of
    FROM sessions WHERE id = ? AND shop_code = ? AND deleted_at IS NULL
  `).bind(sessionId, code).first<ReopenSession>()
  const ok = _reopenable(s, who, nowMs)
  if ('error' in ok) return ok
  const { asOf, asOfMs } = ok
  const found = await _reopenSnapshot(db, code, ok.s)
  if ('error' in found) return found
  const { snap } = found

  const now = _now()
  const payload = reopenInventoryPayload(sessionId, snap, asOfMs, nowMs)
  // 判定と書き込みは同じ条件（まだ completed であること）を各文に持たせる。確認のあとで状態が変わっていたら何も書かない
  const stillDone = "EXISTS (SELECT 1 FROM sessions x WHERE x.id = ? AND x.shop_code = ? AND x.status = 'completed' AND x.deleted_at IS NULL)"
  const ledger = _reopenLedger(db, { code, sessionId, now }, who, snap)
  let results: D1Result[]
  try {
    results = await batchWithLog(db, [
      db.prepare(`
        INSERT INTO session_reopens (shop_code, session_id, reopened_at, reopened_by, reopened_by_id,
          prev_completed_at, prev_completed_by, prev_completed_by_id, prev_item_count, prev_total_value, prev_fingerprint, prev_snapshot_json)
        SELECT s.shop_code, s.id, ?, ?, ?, s.ended_at, s.completed_by, s.completed_by_id, s.item_count, s.total_value,
          (SELECT c.fingerprint FROM session_completions c WHERE c.shop_code = s.shop_code AND c.session_id = s.id),
          (SELECT h.snapshot_json FROM store_history h WHERE h.shop_code = s.shop_code AND h.session_id = s.id)
        FROM sessions s WHERE s.id = ? AND s.shop_code = ? AND s.status = 'completed' AND s.deleted_at IS NULL
      `).bind(now, who.name ?? '', who.id ?? '', sessionId, code),
      db.prepare(`DELETE FROM session_completions WHERE shop_code = ? AND session_id = ? AND ${stillDone}`)
        .bind(code, sessionId, sessionId, code),
      db.prepare(`
        INSERT INTO store_inventory (shop_code, inventory_json, updated_at) SELECT ?, ?, ? WHERE ${stillDone}
        ON CONFLICT(shop_code) DO UPDATE SET inventory_json = excluded.inventory_json, updated_at = excluded.updated_at
      `).bind(code, JSON.stringify(payload), now, sessionId, code),
      db.prepare(`
        UPDATE sessions SET status = 'active', ended_at = NULL, completed_by = NULL, completed_by_id = NULL,
          reopened_at = ?, reopen_as_of = COALESCE(reopen_as_of, ended_at)
        WHERE id = ? AND shop_code = ? AND status = 'completed' AND deleted_at IS NULL
      `).bind(now, sessionId, code),
    ], ledger)
  } catch (e) {
    console.error('[sessionReopen] reopen failed:', code, sessionId, getField(e, 'message') ?? e)
    return { _status: 503, code: 'reopen_failed', retryable: true, error: '再開できませんでした' }
  }
  if (results?.[3]?.meta?.changes !== 1) return _deny(409, 'not_completed', 'この棚卸は完了していません')
  return {
    ok: true,
    session: { id: sessionId, type: 'stock', status: 'active', reopenedAt: now, reopenAsOf: asOf },
  }
}
