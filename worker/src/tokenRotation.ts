// ログインのトークンの入れ替え（SEC-006・D-058・migration 0044）。
// 端末が「入れ替えてよい」（X-Token-Rotate: 1）と言って来た要求が成功したとき、発行から1日たっていれば新しいトークンを
// 応答の X-Auth-Token で渡す。古いトークンは数分だけ使え、その後に使われたら同じ流れ（family）を全部取り消す。
// 盗まれたトークンは、本人の端末が次に入れ替えた時点（最長1日）で使えなくなり、盗んだ側が先に入れ替えれば本人がログアウトされて気づける。
// 列が無い（マイグレーション前）D1 では何もしない。
import { tokenHash, tokenKeys } from './credentials.js'
import { TOKEN_EXPIRY_MS, TOKEN_ROTATE_MS, TOKEN_REUSE_GRACE_MS } from './constants.js'
import { securityEvent } from './securityLog.js'
import type { AuthTokenRow } from './d1Rows.js'
import { getField } from './unknownField.js'

function _genToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(24))).map(b => b.toString(16).padStart(2, '0')).join('')
}
const _isMissingColumn = (e: unknown): boolean => /no such column|has no column/i.test(String(getField(e, 'message') ?? e))

/** 入れ替え済みのトークンが使われたか。猶予を過ぎていたら同じ流れを全部取り消して true（＝このトークンは使えない） */
export async function rejectReusedToken(db: D1Database, token: unknown, nowMs: number = Date.now()): Promise<boolean> {
  let row: Pick<AuthTokenRow, 'token' | 'family' | 'replaced_at' | 'shop_code' | 'staff_id'> | null
  try {
    row = await db.prepare('SELECT token, family, replaced_at, shop_code, staff_id FROM auth_tokens WHERE token IN (?, ?)').bind(...await tokenKeys(token))
      .first<Pick<AuthTokenRow, 'token' | 'family' | 'replaced_at' | 'shop_code' | 'staff_id'>>()
  } catch (e) {
    if (_isMissingColumn(e)) return false
    throw e
  }
  if (!row?.replaced_at) return false
  if (Date.parse(row.replaced_at) + TOKEN_REUSE_GRACE_MS >= nowMs) return false
  const family = row.family ?? row.token
  await db.prepare('DELETE FROM auth_tokens WHERE family = ? OR token = ?').bind(family, family).run()
  securityEvent('token_reuse', { shop: row.shop_code, staff: !!row.staff_id })
  return true
}

/**
 * 発行から1日たっていれば新しいトークンを出す（同じ流れ・期限は今から30日）。出さないときは null
 */
export async function rotateIfDue(db: D1Database, token: unknown, nowMs: number = Date.now()): Promise<string | null> {
  if (!token) return null
  let row: Pick<AuthTokenRow, 'token' | 'shop_code' | 'staff_id' | 'created_at' | 'family' | 'replaced_at'> | null
  try {
    row = await db.prepare(`SELECT token, shop_code, staff_id, created_at, family, replaced_at FROM auth_tokens
      WHERE token IN (?, ?) AND expires_at > ?`).bind(...await tokenKeys(token), new Date(nowMs).toISOString())
      .first<Pick<AuthTokenRow, 'token' | 'shop_code' | 'staff_id' | 'created_at' | 'family' | 'replaced_at'>>()
  } catch (e) {
    if (_isMissingColumn(e)) return null
    throw e
  }
  if (!row || row.replaced_at) return null
  const created = Date.parse(row.created_at)
  if (Number.isFinite(created) && created + TOKEN_ROTATE_MS > nowMs) return null
  const next = _genToken()
  const nextHash = await tokenHash(next)
  const now = new Date(nowMs).toISOString()
  const expires = new Date(nowMs + TOKEN_EXPIRY_MS).toISOString()
  const family = row.family ?? row.token
  // 古い行に印を付けたときだけ新しい行を作る（同時に2つの要求が入れ替えようとしても1つだけ）。1つの batch
  const [, ins] = await db.batch([
    db.prepare('UPDATE auth_tokens SET replaced_at = ?, replaced_by = ?, family = COALESCE(family, token) WHERE token = ? AND replaced_at IS NULL')
      .bind(now, nextHash, row.token),
    db.prepare(`INSERT INTO auth_tokens (token, shop_code, expires_at, created_at, staff_id, family)
      SELECT ?, ?, ?, ?, ?, ? WHERE EXISTS (SELECT 1 FROM auth_tokens WHERE token = ? AND replaced_by = ?)`)
      .bind(nextHash, row.shop_code, expires, now, row.staff_id ?? null, family, row.token, nextHash),
  ])
  return Number(ins?.meta?.changes ?? 0) === 1 ? next : null
}

/** 同じ流れのトークンを全部消す（ログアウト） */
export async function revokeTokenFamily(db: D1Database, token: unknown): Promise<void> {
  const keys = await tokenKeys(token)
  try {
    const row = await db.prepare('SELECT token, family FROM auth_tokens WHERE token IN (?, ?)').bind(...keys).first<Pick<AuthTokenRow, 'token' | 'family'>>()
    if (row) {
      const family = row.family ?? row.token
      await db.prepare('DELETE FROM auth_tokens WHERE family = ? OR token = ? OR token IN (?, ?)').bind(family, family, ...keys).run()
      return
    }
  } catch (e) {
    // 列が無い（マイグレーション前）など。このトークンだけは必ず消す
    console.warn('[token] family revoke fell back:', getField(e, 'message') ?? e)
  }
  await db.prepare('DELETE FROM auth_tokens WHERE token IN (?, ?)').bind(...keys).run()
}

/** 期限の切れたトークンを消す（日次 cron。以前は消しておらず、行が残り続けていた） */
export async function cleanupExpiredTokens(db: D1Database, nowMs: number = Date.now()): Promise<void> {
  await db.prepare('DELETE FROM auth_tokens WHERE expires_at <= ?').bind(new Date(nowMs).toISOString()).run()
}
