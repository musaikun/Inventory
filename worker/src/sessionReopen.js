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

export const REOPEN_DAYS = 3
const DAY_MS = 86400_000

function _deny(status, code, error) { return { _status: status, code, retryable: false, error } }

/** 記録（snapshot）の数から、進行中の在庫の控え（store_inventory の形）を作る */
// 並びが配列でなければ空（記録はサーバーが作るので普段は配列。崩れた記録で投げて 500 にしない）
const _arr = v => (Array.isArray(v) ? v : [])

export function reopenInventoryPayload(sessionId, snap, asOfMs, nowMs) {
  const byItem = new Map()
  for (const p of _arr(snap?.participants)) for (const it of _arr(p?.items)) if (it?.item) byItem.set(it.item, p.name ?? '')
  const inventory = {}, recountFlags = {}, notes = {}
  for (const it of _arr(snap?.items)) {
    if (!it?.item) continue
    const at = Number(it.at) > 0 ? Math.min(Number(it.at), asOfMs) : asOfMs
    if (typeof it.qty === 'number') inventory[it.item] = { qty: it.qty, unit: it.unit ?? '', enteredBy: byItem.get(it.item) ?? '', updatedAt: at }
    if (it.flagged) recountFlags[it.item] = { by: '', at }
    if (typeof it.note === 'string' && it.note) notes[it.item] = { text: it.note, by: '', at }
  }
  return { sessionId, inventory, recountFlags, notes, removedAt: {}, savedAt: nowMs }
}

/**
 * @param {{ name?: string, id?: string, admin?: boolean }} who 再開する人
 */
export async function handleSessionReopen(db, code, sessionId, who = {}, nowMs = Date.now()) {
  const s = await db.prepare(`
    SELECT id, type, status, ended_at, import_batch_id, completed_by_id, reopen_as_of
    FROM sessions WHERE id = ? AND shop_code = ? AND deleted_at IS NULL
  `).bind(sessionId, code).first()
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
  const newer = await db.prepare(`
    SELECT 1 AS x FROM sessions WHERE shop_code = ? AND type = 'stock' AND status = 'completed' AND deleted_at IS NULL
      AND import_batch_id IS NULL AND id <> ? AND ended_at > ?
  `).bind(code, sessionId, s.ended_at ?? '').first()
  const hist = await db.prepare('SELECT snapshot_json FROM store_history WHERE shop_code = ? AND session_id = ?')
    .bind(code, sessionId).first()
  let snap = null
  try { snap = hist ? JSON.parse(hist.snapshot_json) : null } catch (_) { snap = null }
  if (newer || snap?.locked === true) return _deny(409, 'reopen_locked', 'このあとに別の棚卸を完了しているため、再開できません')
  if (!snap?.items?.length) return _deny(409, 'record_missing', 'この棚卸の記録が見つからないため、再開できません')
  const other = await db.prepare(`
    SELECT type FROM sessions WHERE shop_code = ? AND status <> 'completed' AND deleted_at IS NULL AND id <> ? LIMIT 1
  `).bind(code, sessionId).first()
  if (other) {
    return _deny(409, 'active_exists', `進行中の${other.type === 'order' ? '発注' : '棚卸'}があります。完了するか破棄してから再開してください`)
  }

  const now = _now()
  const payload = reopenInventoryPayload(sessionId, snap, asOfMs, nowMs)
  // 判定と書き込みは同じ条件（まだ completed であること）を各文に持たせる。確認のあとで状態が変わっていたら何も書かない
  const stillDone = "EXISTS (SELECT 1 FROM sessions x WHERE x.id = ? AND x.shop_code = ? AND x.status = 'completed' AND x.deleted_at IS NULL)"
  // 記録帳（REC-001 段2）: 再開したこと。この再開の控えが書けたときだけ
  const ledger = who.id || who.name
    ? logStatements(db, code, { id: who.id, name: who.name }, [{ target: 'session', targetId: sessionId, action: 'reopen', changes: { type: [null, 'stock'], date: [null, snap.date ?? null] } }], now,
      { sql: 'SELECT 1 FROM session_reopens WHERE shop_code = ? AND session_id = ? AND reopened_at = ? AND reopened_by_id = ?', binds: [code, sessionId, now, who.id ?? ''] })
    : []
  let results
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
    console.error('[sessionReopen] reopen failed:', code, sessionId, e?.message ?? e)
    return { _status: 503, code: 'reopen_failed', retryable: true, error: '再開できませんでした' }
  }
  if (results?.[3]?.meta?.changes !== 1) return _deny(409, 'not_completed', 'この棚卸は完了していません')
  return {
    ok: true,
    session: { id: sessionId, type: 'stock', status: 'active', reopenedAt: now, reopenAsOf: asOf },
  }
}
