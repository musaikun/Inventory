import { extractBearerToken, verifyPinHash, tokenKeys } from './credentials.js'
import {
  ACCOUNT_DELETION_RETENTION_MS,
  LOGIN_MAX_FAILS,
  LOGIN_WINDOW_MS,
  MAX_TOKEN_LEN,
} from './constants.js'
import { getField } from './unknownField.js'
import type { AccountDeletionReceiptRow, AuthTokenRow, StoreRow } from './d1Rows.js'

/** 失敗の答え（ルーターが _status を HTTP の状態に読み替える） */
interface DeletionError { _status: number, code: string, error: string, retryable?: boolean }
interface DeletionSuccess { ok: true, status: 'deleted', requestId: string, deletedAt: string, alreadyDeleted: boolean }
/** DELETE /auth/account の本文（端末から・中身は確かめてから使う） */
type DeletionIdentity = Pick<AuthTokenRow, 'shop_code' | 'staff_id'> & Pick<StoreRow, 'pin_hash' | 'deletion_pending_at' | 'deletion_request_id' | 'deleted_at'>

const UUID_PATTERN = /^[0-9a-f]{8}-[0-9a-f]{4}-[1-8][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i

function deletionUnavailable(): DeletionError {
  return {
    _status: 503,
    code: 'deletion_temporarily_unavailable',
    error: 'アカウントを削除できませんでした。同じ画面から再試行してください',
    retryable: true,
  }
}

function deletionSuccess(requestId: string, deletedAt: string, alreadyDeleted: boolean): DeletionSuccess {
  return {
    ok: true,
    status: 'deleted',
    requestId,
    deletedAt,
    alreadyDeleted,
  }
}

async function findActiveReceipt(
  db: D1Database, requestId: string, nowIso: string,
): Promise<Pick<AccountDeletionReceiptRow, 'request_id' | 'completed_at'> | null> {
  return db.prepare(`
    SELECT request_id, completed_at
    FROM account_deletion_receipts
    WHERE request_id = ? AND expires_at > ?
  `).bind(requestId, nowIso).first<Pick<AccountDeletionReceiptRow, 'request_id' | 'completed_at'>>()
}

async function loadDeletionIdentity(db: D1Database, token: string): Promise<DeletionIdentity | null> {
  return db.prepare(`
    SELECT t.shop_code, t.staff_id, s.pin_hash, s.deletion_pending_at,
           s.deletion_request_id, s.deleted_at
    FROM auth_tokens t
    JOIN stores s ON s.shop_code = t.shop_code
    WHERE t.token IN (?, ?) AND t.expires_at > datetime('now')
  `).bind(...await tokenKeys(token)).first<DeletionIdentity>()
}

async function checkPinRateLimit(db: D1Database, shopCode: string, nowMs: number): Promise<boolean> {
  const since = new Date(nowMs - LOGIN_WINDOW_MS).toISOString()
  const row = await db.prepare(`
    SELECT COUNT(*) AS n
    FROM login_attempts
    WHERE shop_code = ? AND attempted_at > ?
  `).bind(shopCode, since).first<{ n: number }>()
  return (row?.n ?? 0) >= LOGIN_MAX_FAILS
}

async function markDeletionPending(db: D1Database, shopCode: string, requestId: string, pendingAt: string): Promise<D1Result> {
  return db.prepare(`
    UPDATE stores
    SET deletion_pending_at = ?, deletion_request_id = ?
    WHERE shop_code = ?
      AND deleted_at IS NULL
      AND (deletion_pending_at IS NULL OR deletion_request_id = ?)
  `).bind(pendingAt, requestId, shopCode, requestId).run()
}

// export はテスト用（test/accountDeletionCoverage.test.js が全部の表を消せるかを実際の SQLite で確かめる）
export function deletionStatements(
  db: D1Database, shopCode: string, requestId: string, completedAt: string, expiresAt: string,
): D1PreparedStatement[] {
  return [
    db.prepare('DELETE FROM inventory_lines WHERE shop_code = ?').bind(shopCode),
    db.prepare('DELETE FROM sessions WHERE shop_code = ?').bind(shopCode),
    db.prepare('DELETE FROM order_lines WHERE shop_code = ?').bind(shopCode),
    db.prepare('DELETE FROM orders WHERE shop_code = ?').bind(shopCode),
    db.prepare('DELETE FROM movement_lines WHERE shop_code = ?').bind(shopCode),
    db.prepare('DELETE FROM movements WHERE shop_code = ?').bind(shopCode),
    db.prepare('DELETE FROM store_history WHERE shop_code = ?').bind(shopCode),
    // 過去棚卸取込の要求台帳（migration 0015）と棚卸完了のclaim（migration 0016）。
    // どちらも店舗の業務データなので削除範囲に含める（DATA-002 §6）。
    db.prepare('DELETE FROM import_batch_requests WHERE shop_code = ?').bind(shopCode),
    db.prepare('DELETE FROM session_completions WHERE shop_code = ?').bind(shopCode),
    // 棚卸の再開で取り消した完了の控え（migration 0039）
    db.prepare('DELETE FROM session_reopens WHERE shop_code = ?').bind(shopCode),
    // 操作ログ（migration 0017）。誰が何を変えたかの記録も店舗の業務データ
    db.prepare('DELETE FROM session_audit WHERE shop_code = ?').bind(shopCode),
    // 変更の記録（AUDIT-001・migration 0042）。トリガーは削除中の店だけ消すのを許す
    db.prepare('DELETE FROM change_log WHERE shop_code = ?').bind(shopCode),
    db.prepare('DELETE FROM ledger_seals WHERE shop_code = ?').bind(shopCode),
    // エラーの記録（OBS-001・migration 0043）のうち、この店で起きたもの
    db.prepare('DELETE FROM client_errors WHERE shop_code = ?').bind(shopCode),
    // 破棄して24時間取り戻せるセッション（migration 0018）
    db.prepare('DELETE FROM discarded_sessions WHERE shop_code = ?').bind(shopCode),
    // カレンダーのやること（migration 0020）
    db.prepare('DELETE FROM task_reminders WHERE shop_code = ?').bind(shopCode),
    db.prepare('DELETE FROM personal_tasks WHERE shop_code = ?').bind(shopCode),
    db.prepare('DELETE FROM group_tasks WHERE shop_code = ?').bind(shopCode),
    db.prepare('DELETE FROM group_rules WHERE shop_code = ?').bind(shopCode),
    db.prepare('DELETE FROM notice_reads WHERE shop_code = ?').bind(shopCode),
    db.prepare('DELETE FROM notices WHERE shop_code = ?').bind(shopCode),
    db.prepare('DELETE FROM task_reassign WHERE shop_code = ?').bind(shopCode),
    db.prepare('DELETE FROM tasks WHERE shop_code = ?').bind(shopCode),
    // チェック表と日ごとの✓（migration 0030）
    db.prepare('DELETE FROM checklist_runs WHERE shop_code = ?').bind(shopCode),
    // やることの経過（migration 0031）
    db.prepare('DELETE FROM task_notes WHERE shop_code = ?').bind(shopCode),
    db.prepare('DELETE FROM checklists WHERE shop_code = ?').bind(shopCode),
    db.prepare('DELETE FROM store_closed WHERE shop_code = ?').bind(shopCode),
    db.prepare('DELETE FROM task_templates WHERE shop_code = ?').bind(shopCode),
    db.prepare('DELETE FROM store_inventory WHERE shop_code = ?').bind(shopCode),
    db.prepare('DELETE FROM store_configs WHERE shop_code = ?').bind(shopCode),
    // 品目ごとの行（migration 0046・CAP-001 段2）
    db.prepare('DELETE FROM store_config_items WHERE shop_code = ?').bind(shopCode),
    // 送った通知の印（migration 0021）。購読より先に消す（端末で引くため）
    db.prepare('DELETE FROM push_sent WHERE endpoint IN (SELECT endpoint FROM push_subscriptions WHERE shop_code = ?)').bind(shopCode),
    db.prepare('DELETE FROM push_subscriptions WHERE shop_code = ?').bind(shopCode),
    db.prepare('DELETE FROM login_attempts WHERE shop_code = ?').bind(shopCode),
    // スタッフ（migration 0022）。アカウントを消すときは名前も残さない
    db.prepare('DELETE FROM staff WHERE shop_code = ?').bind(shopCode),
    db.prepare('DELETE FROM staff_invites WHERE shop_code = ?').bind(shopCode),
    db.prepare('DELETE FROM staff_login_attempts WHERE shop_code = ?').bind(shopCode),
    // 開いていた記録（migration 0025）
    db.prepare('DELETE FROM work_sessions WHERE shop_code = ?').bind(shopCode),
    db.prepare('DELETE FROM auth_tokens WHERE shop_code = ?').bind(shopCode),
    // AI 用の鍵（migration 0054・MCP の入口）。鍵の名前も残さない
    db.prepare('DELETE FROM oauth_tokens WHERE shop_code = ?').bind(shopCode),
    db.prepare('DELETE FROM oauth_requests WHERE shop_code = ?').bind(shopCode),
    db.prepare('DELETE FROM ai_keys WHERE shop_code = ?').bind(shopCode),
    db.prepare(`
      UPDATE stores
      SET store_name = NULL,
          pin_hash = NULL,
          active_room = NULL,
          plan = 'free',
          created_at = ?,
          updated_at = ?,
          deletion_pending_at = NULL,
          deletion_request_id = NULL,
          deleted_at = ?
      WHERE shop_code = ?
        AND deletion_request_id = ?
        AND deleted_at IS NULL
    `).bind(completedAt, completedAt, completedAt, shopCode, requestId),
    db.prepare(`
      INSERT INTO account_deletion_receipts (request_id, completed_at, expires_at)
      SELECT ?, ?, ?
      WHERE EXISTS (
        SELECT 1 FROM stores
        WHERE shop_code = ?
          AND deleted_at = ?
          AND pin_hash IS NULL
          AND deletion_pending_at IS NULL
      )
      ON CONFLICT(request_id) DO NOTHING
    `).bind(requestId, completedAt, expiresAt, shopCode, completedAt),
  ]
}

const _IN_PROGRESS: DeletionError = { _status: 409, code: 'deletion_in_progress', error: '別の削除処理が進行中です', retryable: false }

/** 失敗をログに残し、あとで試せる応答にする */
function _unavailable(what: string, error: unknown): DeletionError {
  console.error(`[account-deletion] ${what} failed:`, getField(error, 'message') ?? error)
  return deletionUnavailable()
}

/** PIN と確かめの店舗コード（形だけ） */
function _credentials(body: unknown): { pin: string, confirmation: string } | DeletionError {
  const rawPin = getField(body, 'pin'), rawConfirmation = getField(body, 'confirmation')
  const pin = typeof rawPin === 'string' ? rawPin : ''
  const confirmation = typeof rawConfirmation === 'string' ? rawConfirmation.trim() : ''
  if (!/^(\d{4}|\d{6})$/.test(pin) || !confirmation) {
    return { _status: 400, code: 'invalid_request', error: 'PINと店舗コードを確認してください' }
  }
  return { pin, confirmation }
}

/** トークンの持ち主が、この店を消してよいオーナーか */
function _identityDeny(identity: DeletionIdentity | null, confirmation: string, requestId: string): DeletionError | null {
  if (!identity || identity.deleted_at || !identity.pin_hash) {
    return { _status: 401, code: 'reauthentication_failed', error: '再認証に失敗しました' }
  }
  // 店ごと消せるのはオーナーだけ（User決定 2026-11-02）。スタッフのtokenは店舗PINが合っても断る
  if (identity.staff_id) {
    return { _status: 403, code: 'owner_only', error: 'アカウントの削除はオーナーだけができます' }
  }
  if (confirmation !== identity.shop_code) {
    return { _status: 400, code: 'confirmation_mismatch', error: '店舗コードが一致しません' }
  }
  if (identity.deletion_pending_at && identity.deletion_request_id !== requestId) return _IN_PROGRESS
  return null
}

/** PIN を確かめ（回数の上限つき）、削除中の印を付ける。断るなら応答 */
async function _reauthAndMark(
  db: D1Database, { shopCode, requestId, now }: { shopCode: string, requestId: string, now: Date }, pin: string, pinHash: string,
): Promise<DeletionError | null> {
  const nowIso = now.toISOString()
  if (await checkPinRateLimit(db, shopCode, now.getTime())) {
    return { _status: 429, code: 'too_many_attempts', error: '試行回数が多すぎます。15分ほど待ってから再度お試しください' }
  }
  const pinResult = await verifyPinHash(shopCode, pin, pinHash)
  if (!pinResult.ok) {
    await db.prepare('INSERT INTO login_attempts (shop_code, attempted_at) VALUES (?, ?)')
      .bind(shopCode, nowIso).run()
    return { _status: 401, code: 'reauthentication_failed', error: '再認証に失敗しました' }
  }
  const marker = await markDeletionPending(db, shopCode, requestId, nowIso)
  if (marker?.success === true && marker?.meta?.changes === 1) return null
  const current = await db.prepare(`
    SELECT deletion_pending_at, deletion_request_id, deleted_at
    FROM stores WHERE shop_code = ?
  `).bind(shopCode).first<Pick<StoreRow, 'deletion_pending_at' | 'deletion_request_id' | 'deleted_at'>>()
  if (current?.deletion_pending_at && current.deletion_request_id !== requestId) return _IN_PROGRESS
  return deletionUnavailable()
}

/** D1 の消去を1つの batch で。店の印が書けなかったら、先に済んだ受付票を返す */
async function _deleteRows(db: D1Database, shopCode: string, requestId: string): Promise<DeletionSuccess> {
  const completedAt = new Date().toISOString()
  const expiresAt = new Date(new Date(completedAt).getTime() + ACCOUNT_DELETION_RETENTION_MS).toISOString()
  const statements = deletionStatements(db, shopCode, requestId, completedAt, expiresAt)
  const results = await db.batch(statements)
  if (!results.every(result => result?.success === true)) throw new Error('D1 batch returned an unsuccessful result')
  const storeUpdate = results[results.length - 2]
  if (storeUpdate?.meta?.changes !== 1) {
    const receipt = await findActiveReceipt(db, requestId, completedAt)
    if (receipt) return deletionSuccess(requestId, receipt.completed_at, true)
    throw new Error('account tombstone was not written')
  }
  return deletionSuccess(requestId, completedAt, false)
}

// DELETE /auth/account
// purgeRooms(shopCode) must close and delete both stock/order Durable Objects.
export async function handleAccountDelete(
  db: D1Database, request: Request, body: unknown = {}, purgeRooms: (shopCode: string) => Promise<unknown>,
): Promise<DeletionError | DeletionSuccess> {
  const rawRequestId = getField(body, 'requestId')
  const requestId = typeof rawRequestId === 'string' ? rawRequestId.trim() : ''
  if (!UUID_PATTERN.test(requestId)) {
    return { _status: 400, code: 'invalid_request', error: 'requestIdが無効です' }
  }

  const now = new Date()
  try {
    const receipt = await findActiveReceipt(db, requestId, now.toISOString())
    if (receipt) return deletionSuccess(requestId, receipt.completed_at, true)
  } catch (error: unknown) {
    return _unavailable('receipt lookup', error)
  }

  const cred = _credentials(body)
  if ('error' in cred) return cred

  const token = extractBearerToken(request).slice(0, MAX_TOKEN_LEN)
  let identity: DeletionIdentity | null
  try {
    identity = await loadDeletionIdentity(db, token)
  } catch (error: unknown) {
    return _unavailable('identity lookup', error)
  }
  const deny = _identityDeny(identity, cred.confirmation, requestId)
  if (deny || !identity?.pin_hash) return deny ?? { _status: 401, code: 'reauthentication_failed', error: '再認証に失敗しました' }
  const shopCode = identity.shop_code

  try {
    const fail = await _reauthAndMark(db, { shopCode, requestId, now }, cred.pin, identity.pin_hash)
    if (fail) return fail
  } catch (error: unknown) {
    return _unavailable('reauthentication or marker', error)
  }

  try {
    await purgeRooms(shopCode)
  } catch (error: unknown) {
    return _unavailable('Durable Object purge', error)
  }

  try {
    return await _deleteRows(db, shopCode, requestId)
  } catch (error: unknown) {
    return _unavailable('D1 deletion batch', error)
  }
}

export async function cleanupExpiredAccountDeletionRecords(
  db: D1Database, now: Date | string | number = new Date(),
): Promise<{ receiptsDeleted: number, tombstonesDeleted: number }> {
  const nowDate = now instanceof Date ? now : new Date(now)
  if (!Number.isFinite(nowDate.getTime())) throw new TypeError('Invalid cleanup time')
  const nowIso = nowDate.toISOString()
  const tombstoneCutoff = new Date(nowDate.getTime() - ACCOUNT_DELETION_RETENTION_MS).toISOString()

  const results = await db.batch([
    db.prepare('DELETE FROM account_deletion_receipts WHERE expires_at <= ?').bind(nowIso),
    db.prepare(`
      DELETE FROM stores
      WHERE deleted_at IS NOT NULL
        AND deleted_at <= ?
        AND deletion_pending_at IS NULL
    `).bind(tombstoneCutoff),
  ])
  if (!results.every(result => result?.success === true)) {
    throw new Error('Account deletion cleanup failed')
  }
  return {
    receiptsDeleted: results[0]?.meta?.changes ?? 0,
    tombstonesDeleted: results[1]?.meta?.changes ?? 0,
  }
}
