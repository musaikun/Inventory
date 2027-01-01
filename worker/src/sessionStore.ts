// セッション（棚卸・発注の1回）の一覧・作る・破棄と取り戻し・明細・状態。storeHandler.js から移した（REF-001）。
// 経路とテストは storeHandler.js から今のまま読める
import { _now } from './workerUtils.js'
import { _tooLarge } from './storeLimits.js'
import { MAX_SESSION_LINES, MAX_LINES_PER_REQUEST } from './constants.js'
import { parseEnum, parseCount } from './validate.js'
import { getField } from './unknownField.js'
import type { SessionRow, DiscardedSessionRow, InventoryLineRow, StoreInventoryRow } from './d1Rows.js'

type SessionListRow = Pick<SessionRow, 'id' | 'shop_code' | 'started_at' | 'ended_at' | 'status' | 'item_count' | 'type' | 'import_batch_id'
  | 'started_by' | 'started_by_id' | 'completed_by' | 'reopened_at' | 'reopen_as_of'> & { reopen_count: number }
type RestoreRow = Pick<DiscardedSessionRow, 'type' | 'discarded_at' | 'payload_json'> & Pick<SessionRow, 'started_at' | 'item_count' | 'status'>

// GET /store/:code/sessions
export async function handleSessionsGet(db: D1Database, code: string) {
  const rows = await db.prepare(`
    SELECT id, shop_code, started_at, ended_at, status, item_count, type, import_batch_id, started_by, started_by_id, completed_by,
      reopened_at, reopen_as_of,
      (SELECT COUNT(*) FROM session_reopens r WHERE r.shop_code = sessions.shop_code AND r.session_id = sessions.id) AS reopen_count
    FROM sessions WHERE shop_code = ? AND deleted_at IS NULL ORDER BY started_at DESC LIMIT 50
  `).bind(code).all<SessionListRow>()
  return rows.results.map(r => ({
    id:        r.id,
    shopCode:  r.shop_code,
    startedAt: r.started_at,
    endedAt:   r.ended_at   ?? null,
    status:    r.status,
    itemCount: r.item_count,
    type:      r.type ?? 'stock',
    // 取込で作ったセッションだけが値を持つ。ended_at は「取り込んだ時刻」なので、
    // 履歴カレンダーはこれを見て started_at（実施日）のマスへ載せる。
    importBatchId: r.import_batch_id ?? null,
    // 始めた人・完了した人（段 2-2。0023 より前のセッションは null）
    startedBy:   r.started_by || null,
    startedById: r.started_by_id || null,   // 破棄できるのは始めた人と管理者以上（User 2026-12-08）
    completedBy: r.completed_by || null,
    // 完了を取り消して再開している（reopenedAt）・この時点の棚卸として直す（reopenAsOf）・再開した回数（migration 0039）
    reopenedAt:  r.reopened_at || null,
    reopenAsOf:  r.reopen_as_of || null,
    reopenCount: r.reopen_count || 0,
  }))
}

// POST /store/:code/sessions  body: { type? }
export async function handleSessionCreate(db: D1Database, code: string, body: unknown = {}) {
  // 未指定は 'stock'。指定されていて 'stock' / 'order' 以外なら拒否する
  // （黙って 'stock' へ倒すと、発注セッションのつもりの行が棚卸として集計される）。
  const parsedType = parseEnum(getField(body, 'type'), ['stock', 'order'])
  if (parsedType === undefined) return { _status: 400, code: 'invalid_type', error: 'セッション種別が不正です' }

  const id   = crypto.randomUUID()
  const now  = _now()
  const type = parsedType ?? 'stock'
  // 進行中の棚卸は店に1つ（User 2027-01-01）。同時に押しても1つしか作らないよう、確かめるのと書くのを1文で行う
  const made = await db.prepare(`
    INSERT INTO sessions (id, shop_code, started_at, status, item_count, type)
    SELECT ?, ?, ?, 'active', 0, ?
    WHERE ? = 'order' OR NOT EXISTS (
      SELECT 1 FROM sessions WHERE shop_code = ? AND type = 'stock' AND status <> 'completed' AND deleted_at IS NULL)
  `).bind(id, code, now, type, type, code).run()
  if (!made.meta.changes) {
    return { _status: 409, code: 'active_exists', error: '進行中の棚卸があります。続きから再開してください' }
  }
  return { id, shopCode: code, startedAt: now, status: 'active', itemCount: 0, type }
}

// DELETE /store/:code/sessions/:id
//
// セッションに属するものを**1 batch（=1トランザクション）でまとめて消す**
// （DATA-002 再レビュー §5）。旧実装は `sessions` の行だけを消しており、
//   - `inventory_lines` / `store_history` が孤児として残る（F-004）
//   - 取込台帳（0015）が残り、削除済みの取込を replay が「保存済み」と誤回答する
//   - 完了 claim（0016）が残り、同じセッションIDでの再完了を塞ぎ続ける
// という状態を作っていた。全 SQL を `shop_code` で絞るので他店舗には触れない。
export async function handleSessionDelete(db: D1Database, code: string, sessionId: string, body: unknown = {}) {
  // ── 完了済みは消さない（User指示 2026-09-30）─────────────────────────────
  // 完了した棚卸が、別端末に残った古い「中断中」表示や履歴の🗑から消され、記録ごと失われた。
  // 端末の画面は古いことがあるので、判定はサーバーが持つ。消せるのは進行中（破棄）だけ。
  //
  // ── 破棄は24時間取り戻せる（User要望 2026-10-01・migration 0018）──────────
  // その場では消さず deleted_at を立て、取り戻すための下書きを discarded_sessions に残す。
  // 24時間を過ぎたものは purgeExpiredDiscarded が関連の行ごと消す。
  if (_tooLarge(body)) return { _status: 413, error: 'データサイズが大きすぎます' }
  const row = await db.prepare('SELECT status, deleted_at, reopened_at FROM sessions WHERE id = ? AND shop_code = ?')
    .bind(sessionId, code).first<Pick<SessionRow, 'status' | 'deleted_at' | 'reopened_at'>>()
  if (!row) return { ok: true }   // 既に無い（冪等）。他店舗のIDも同じ扱いで存在を漏らさない
  // 再開中の棚卸（完了を取り消して続けている・migration 0039）は破棄しない。元の完了の記録ごと消えてしまう
  if (row.reopened_at) {
    return { _status: 409, code: 'session_reopened', retryable: false, error: '再開中の棚卸は破棄できません。完了して閉じてください' }
  }
  if (row.status === 'completed') {
    console.warn('[storeHandler] refused to delete completed session:', code, sessionId)
    return { _status: 409, code: 'session_completed', retryable: false, error: '完了した記録は削除できません' }
  }
  if (row.deleted_at) return { ok: true }   // 破棄済み（冪等）

  const now = _now()
  const payload = await _discardPayload(db, code, sessionId, body)
  let results: D1Result[] | undefined
  try {
    // 判定と書き込みは同じ条件を各文に持たせる（確認の後に完了した場合は何も書かない）
    results = await db.batch([
      db.prepare(`
        INSERT OR REPLACE INTO discarded_sessions (shop_code, session_id, type, item_count, started_at, discarded_at, payload_json)
        SELECT shop_code, id, type, item_count, started_at, ?, ?
        FROM sessions WHERE id = ? AND shop_code = ? AND status <> 'completed' AND deleted_at IS NULL AND reopened_at IS NULL
      `).bind(now, payload, sessionId, code),
      db.prepare(`
        UPDATE sessions SET deleted_at = ?
        WHERE id = ? AND shop_code = ? AND status <> 'completed' AND deleted_at IS NULL AND reopened_at IS NULL
      `).bind(now, sessionId, code),
    ])
  } catch (e) {
    console.error('[storeHandler] session discard failed:', code, sessionId, getField(e, 'message') ?? e)
    return { _status: 503, code: 'session_delete_failed', retryable: true, error: '削除できませんでした' }
  }
  if (results?.[1]?.meta?.changes !== 1) {
    const now2 = await db.prepare('SELECT status FROM sessions WHERE id = ? AND shop_code = ?').bind(sessionId, code).first<Pick<SessionRow, 'status'>>()
    if (now2?.status === 'completed') {
      return { _status: 409, code: 'session_completed', retryable: false, error: '完了した記録は削除できません' }
    }
    return { ok: true }
  }
  // 誰がいつ何を消したかを Workers Logs に残す（後から「消えた」を辿れるように）
  console.warn('[storeHandler] session discarded (restorable 24h):', code, sessionId)
  await purgeExpiredDiscarded(db, code).catch(() => {})
  return { ok: true, restorableUntil: new Date(Date.parse(now) + DISCARD_KEEP_MS).toISOString() }
}

/** 破棄したセッションを取り戻せる時間 */
export const DISCARD_KEEP_MS = 24 * 3600_000

/**
 * 取り戻すときに数量を戻すための下書き。端末が送る下書き（inv / activeMs / audit）を優先し、
 * 無ければ店舗の進行中在庫（store_inventory）が**このセッションのものなら**それを残す
 * （別の端末から破棄したとき、その端末には下書きが無い）。
 */
async function _discardPayload(db: D1Database, code: string, sessionId: string, body: unknown): Promise<string> {
  const d = getField(body, 'draft')
  const draft = d && typeof d === 'object' && !Array.isArray(d) ? d : null
  let storeInventory: unknown = null
  if (!draft) {
    try {
      const inv = await db.prepare('SELECT inventory_json FROM store_inventory WHERE shop_code = ?').bind(code).first<Pick<StoreInventoryRow, 'inventory_json'>>()
      const parsed: unknown = inv ? JSON.parse(inv.inventory_json) : null
      if (getField(parsed, 'sessionId') === sessionId) storeInventory = parsed
    } catch { /* 下書きが無くてもセッションは取り戻せる */ }
  }
  return JSON.stringify({ draft, storeInventory })
}

/**
 * 24時間を過ぎた破棄を完全に消す（関連の行ごと・1トランザクション）。
 * 破棄のたび・一覧を読むたびに、その店舗の分だけ掃除する。
 */
export async function purgeExpiredDiscarded(db: D1Database, code: string, nowMs: number = Date.now()): Promise<void> {
  const cutoff = new Date(nowMs - DISCARD_KEEP_MS).toISOString()
  const target = 'SELECT session_id FROM discarded_sessions WHERE shop_code = ? AND discarded_at < ?'
  await db.batch([
    db.prepare(`DELETE FROM inventory_lines       WHERE shop_code = ? AND session_id IN (${target})`).bind(code, code, cutoff),
    db.prepare(`DELETE FROM store_history         WHERE shop_code = ? AND session_id IN (${target})`).bind(code, code, cutoff),
    db.prepare(`DELETE FROM import_batch_requests WHERE shop_code = ? AND session_id IN (${target})`).bind(code, code, cutoff),
    db.prepare(`DELETE FROM session_completions   WHERE shop_code = ? AND session_id IN (${target})`).bind(code, code, cutoff),
    db.prepare(`DELETE FROM session_audit         WHERE shop_code = ? AND session_id IN (${target})`).bind(code, code, cutoff),
    db.prepare(`DELETE FROM sessions WHERE shop_code = ? AND deleted_at IS NOT NULL AND status <> 'completed' AND id IN (${target})`).bind(code, code, cutoff),
    db.prepare('DELETE FROM discarded_sessions WHERE shop_code = ? AND discarded_at < ?').bind(code, cutoff),
  ])
}

/**
 * 品目マスタの一括削除に合わせて、完了していない棚卸・発注（中断中と、取り戻せる破棄）を完全に消す
 * （User決定 2026-10-03）。品目を消した後に古い数量のまま再開・取り戻しができると、
 * もう無い品目の数が残って何が正しいか分からなくなる。完了済みの記録には触れない。
 * @returns {{ ok: true, sessionIds: string[] }}
 */
export async function handlePurgeUnfinished(db: D1Database, code: string) {
  const rows = (await db.prepare(
    "SELECT id FROM sessions WHERE shop_code = ? AND status <> 'completed' AND reopened_at IS NULL",
  ).bind(code).all<Pick<SessionRow, 'id'>>()).results ?? []
  // 再開中の棚卸（migration 0039）は完了の記録を持つので消さない
  const target = "SELECT id FROM sessions WHERE shop_code = ? AND status <> 'completed' AND reopened_at IS NULL"
  try {
    await db.batch([
      db.prepare(`DELETE FROM inventory_lines       WHERE shop_code = ? AND session_id IN (${target})`).bind(code, code),
      db.prepare(`DELETE FROM store_history         WHERE shop_code = ? AND session_id IN (${target})`).bind(code, code),
      db.prepare(`DELETE FROM import_batch_requests WHERE shop_code = ? AND session_id IN (${target})`).bind(code, code),
      db.prepare(`DELETE FROM session_completions   WHERE shop_code = ? AND session_id IN (${target})`).bind(code, code),
      db.prepare(`DELETE FROM session_audit         WHERE shop_code = ? AND session_id IN (${target})`).bind(code, code),
      db.prepare('DELETE FROM discarded_sessions WHERE shop_code = ?').bind(code),
      // 進行中の在庫（端末を変えて続きをするための控え）。完了していないものしか入らないので丸ごと消す
      db.prepare("DELETE FROM store_inventory WHERE shop_code = ? AND NOT EXISTS (SELECT 1 FROM sessions WHERE shop_code = ? AND reopened_at IS NOT NULL AND deleted_at IS NULL)").bind(code, code),
      db.prepare("DELETE FROM sessions WHERE shop_code = ? AND status <> 'completed' AND reopened_at IS NULL").bind(code),
    ])
  } catch (e) {
    console.error('[storeHandler] purge unfinished failed:', code, getField(e, 'message') ?? e)
    return { _status: 503, code: 'purge_failed', retryable: true, error: '中断中・破棄したセッションを消せませんでした' }
  }
  console.warn('[storeHandler] purged unfinished sessions (master cleared):', code, rows.length)
  return { ok: true, sessionIds: rows.map(r => r.id) }
}

// GET /store/:code/sessions/discarded … 取り戻せる破棄（24時間以内・新しい順）
export async function handleDiscardedList(db: D1Database, code: string) {
  await purgeExpiredDiscarded(db, code).catch(() => {})
  const cutoff = new Date(Date.now() - DISCARD_KEEP_MS).toISOString()
  const rows = (await db.prepare(`
    SELECT session_id, type, item_count, started_at, discarded_at FROM discarded_sessions
    WHERE shop_code = ? AND discarded_at >= ? ORDER BY discarded_at DESC
  `).bind(code, cutoff).all<Pick<DiscardedSessionRow, 'session_id' | 'type' | 'item_count' | 'started_at' | 'discarded_at'>>()).results ?? []
  return rows.map(r => ({
    id: r.session_id, type: r.type ?? 'stock', itemCount: r.item_count ?? 0,
    startedAt: r.started_at, discardedAt: r.discarded_at,
    restorableUntil: new Date(Date.parse(r.discarded_at) + DISCARD_KEEP_MS).toISOString(),
  }))
}

// POST /store/:code/sessions/:id/restore … 破棄を取り消して「中断中」に戻す
export async function handleSessionRestore(db: D1Database, code: string, sessionId: string) {
  const row = await db.prepare(`
    SELECT d.type, d.discarded_at, d.payload_json, s.started_at, s.item_count, s.status
    FROM discarded_sessions d JOIN sessions s ON s.id = d.session_id AND s.shop_code = d.shop_code
    WHERE d.shop_code = ? AND d.session_id = ?
  `).bind(code, sessionId).first<RestoreRow>()
  if (!row || Date.now() - Date.parse(row.discarded_at) > DISCARD_KEEP_MS) {
    return { _status: 410, code: 'discard_expired', error: '取り戻せる期間（24時間）を過ぎています' }
  }
  const type = row.type === 'order' ? 'order' : 'stock'
  // 進行中は種類ごとに1つ。別の進行中があるまま戻すと、どちらが正か分からなくなる
  const other = await db.prepare(`
    SELECT id FROM sessions WHERE shop_code = ? AND type = ? AND status <> 'completed' AND deleted_at IS NULL AND id <> ?
  `).bind(code, type, sessionId).first<Pick<SessionRow, 'id'>>()
  if (other) {
    return {
      _status: 409, code: 'active_exists',
      error: `進行中の${type === 'order' ? '発注' : '棚卸'}があります。完了するか破棄してから取り戻してください`,
    }
  }
  try {
    await db.batch([
      db.prepare('UPDATE sessions SET deleted_at = NULL WHERE id = ? AND shop_code = ? AND deleted_at IS NOT NULL').bind(sessionId, code),
      db.prepare('DELETE FROM discarded_sessions WHERE shop_code = ? AND session_id = ?').bind(code, sessionId),
    ])
  } catch (e) {
    console.error('[storeHandler] session restore failed:', code, sessionId, getField(e, 'message') ?? e)
    return { _status: 503, code: 'restore_failed', retryable: true, error: '取り戻せませんでした' }
  }
  // payload_json が NULL なら JSON.parse(null) と同じく null
  let payload: unknown
  try { payload = row.payload_json === null ? null : JSON.parse(row.payload_json) } catch { payload = null }
  return {
    ok: true,
    session: { id: sessionId, type, status: row.status, itemCount: row.item_count ?? 0, startedAt: row.started_at, endedAt: null },
    payload,
  }
}

// GET /store/:code/sessions/:id/lines
//
// 完了済みセッションの明細を D1 から読む（DATA-002 Phase 1 / R-001）。
// 一覧は D1 sessions、詳細は localStorage + store_history という持ち主の違いがあり、
// 端末を変えると「一覧には出るのに詳細が開けない」状態になっていた。
// 完了時の明細は inventory_lines に残っているので、そこを読み出す経路を用意する。
// D1 への復旧書き込みは行わない（User判断 2026-07-28: 方式A）。
//
// 店舗境界: session_id だけで引くと、他店舗のセッションIDを渡された場合に
// その店舗の明細が読める。SEC-002 と同じく shop_code と session_id の両方で絞る。
export async function handleSessionLinesGet(db: D1Database, code: string, sessionId: string) {
  // セッションが自店舗のものであることを先に確認する。
  // 「他店舗のID」と「存在しないID」は同じ 404 にして、IDの存在有無を漏らさない。
  const session = await db.prepare(`
    SELECT id, started_at, ended_at, status, item_count, total_value, type
    FROM sessions WHERE id = ? AND shop_code = ?
  `).bind(sessionId, code).first<Pick<SessionRow, 'id' | 'started_at' | 'ended_at' | 'status' | 'item_count' | 'total_value' | 'type'>>()
  if (!session) return { _status: 404, code: 'session_not_found', error: 'セッションが見つかりません' }

  // rowid 順＝完了時の挿入順。棚卸で入力した並びに最も近く、再取得しても安定する
  // （ON CONFLICT DO UPDATE は rowid を変えない）。
  const rows = await db.prepare(`
    SELECT item_name, category, qty, unit, unit_price, line_value, taken_at
    FROM inventory_lines
    WHERE session_id = ? AND shop_code = ?
    ORDER BY rowid
    LIMIT ?
  `).bind(sessionId, code, MAX_SESSION_LINES + 1).all<Pick<InventoryLineRow, 'item_name' | 'category' | 'qty' | 'unit' | 'unit_price' | 'line_value' | 'taken_at'>>()

  const all       = rows.results ?? []
  const truncated = all.length > MAX_SESSION_LINES
  const picked    = truncated ? all.slice(0, MAX_SESSION_LINES) : all

  const lines = picked.map(r => ({
    item:      r.item_name,
    qty:       r.qty,
    unit:      r.unit ?? null,
    unitPrice: r.unit_price ?? null,
    subtotal:  r.line_value ?? null,
    category:  r.category ?? null,
  }))

  // 表示日の決定順: 明細の taken_at → セッションの ended_at → started_at。
  // 過去取込ぶんは taken_at が実施日で、ended_at（取込した日時）とはずれる。
  const date = (picked.find(r => r.taken_at)?.taken_at
    ?? session.ended_at ?? session.started_at ?? '').slice(0, 10)

  return {
    sessionId,
    date,
    startedAt:  session.started_at,
    endedAt:    session.ended_at ?? null,
    status:     session.status,
    type:       session.type ?? 'stock',
    itemCount:  lines.length,
    totalValue: session.total_value ?? null,
    truncated,
    lines,
  }
}

// PUT /store/:code/sessions/:id  body: { status, itemCount? }
//
// **completed からは戻さない**（DATA-002 §1 / 状態遷移）。
// 完了要求の応答を取りこぼした端末は、保留していた `touch()`（active の遅延保存）を
// そのまま送ってくる。旧実装はそれを無条件に適用し、`status='active'`、`ended_at=NULL`、
// `item_count=<入力途中の件数>` で完了済みセッションを上書きしていた。
// `inventory_lines` と `store_history` は残るのに一覧だけが「進行中」へ戻るため、
// 完了済みの詳細に到達できなくなる（R-001 と同じ見え方）。
//
// 判定は UPDATE 文の WHERE 自身が持つ（単一文＝原子的）。後続の SELECT は
// 404 と 409 を区別してメッセージを出すためだけに使い、権限判定には使わない。
export async function handleSessionUpdate(db: D1Database, code: string, sessionId: string, body: unknown) {
  const status = parseEnum(getField(body, 'status'), ['active', 'completed', 'incomplete'])
  if (!status) return { _status: 400, code: 'invalid_status', error: '無効なステータスです' }

  // 旧実装は数値以外を黙って 0 にしていた。'12' や NaN を 0 として保存すると
  // 一覧の品目数が実際と食い違う（詳細を開くまで気づけない）。
  const itemCount = parseCount(getField(body, 'itemCount'), MAX_LINES_PER_REQUEST)
  if (itemCount === undefined) return { _status: 400, code: 'invalid_count', error: '品目数が不正です' }

  // ── completed への遷移はこのAPIでは行わない（DATA-002 再レビュー §1）────────
  // 汎用PUTで completed にできると、`inventory_lines` も `store_history` も持たない
  // completed session を作れてしまう（＝一覧には出るのに詳細が空。R-001 そのもの）。
  // 完了は必ず `POST /sessions/:id/complete` を通す。ここでは**一切書き込まない**。
  if (status === 'completed') {
    const row = await db.prepare('SELECT status FROM sessions WHERE id = ? AND shop_code = ?')
      .bind(sessionId, code).first<Pick<SessionRow, 'status'>>()
    if (!row) return { _status: 404, code: 'session_not_found', error: 'セッションが見つかりません' }
    // 既に completed への再送は、何も変更せず冪等成功とする。
    if (row.status === 'completed') return { ok: true }
    return {
      _status: 409, code: 'use_complete_endpoint', retryable: false,
      error: '棚卸の完了は完了APIから行ってください',
    }
  }

  const now = _now()

  // active / incomplete への遷移。completed からは戻さない（判定は WHERE 自身が持つ＝原子的）。
  // 完了応答を取りこぼした端末は保留していた `touch()` をそのまま送ってくるため、
  // 旧実装はそれを適用して完了済みセッションを進行中へ巻き戻していた。
  const res = await db.prepare(`
    UPDATE sessions SET status = ?, ended_at = ?, item_count = ?
    WHERE id = ? AND shop_code = ? AND status <> 'completed' AND deleted_at IS NULL
  `).bind(status, status === 'active' ? null : now, itemCount, sessionId, code).run()

  if (res?.meta?.changes === 1) return { ok: true }

  const row = await db.prepare('SELECT status FROM sessions WHERE id = ? AND shop_code = ?')
    .bind(sessionId, code).first<Pick<SessionRow, 'status'>>()
  // 他店舗のIDと存在しないIDは同じ404（IDの存在有無を漏らさない）。
  if (!row) return { _status: 404, code: 'session_not_found', error: 'セッションが見つかりません' }
  return {
    _status: 409, code: 'session_completed', retryable: false,
    error: '完了済みの棚卸は進行中に戻せません',
  }
}
