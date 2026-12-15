// AI 用の鍵（MCP の入口・docs/mcp-server.md・migration 0054）。
// 店の管理者が発行し、Claude などの AI に貼る。ログインのトークン（auth_tokens）とは別の表で、
// 渡すのは選んだ道具（scopes）だけ。鍵そのものは置かず、ハッシュだけを持つ（credentials.tokenHash と同じ形）。
// 取り消した鍵は通さない。行は残し、変更履歴の「誰が」（鍵の名前）を後から読めるようにする。
import { tokenHash, extractBearerToken } from './credentials.js'
import { _now } from './workerUtils.js'
import type { AiKeyRow } from './d1Rows.js'
import { ACCESS_PREFIX, accessTokenKeyId } from './oauth.js'
import { normalizeScopes } from './aiScopes.js'
import type { AiScope } from './aiScopes.js'
export { AI_SCOPES, normalizeScopes } from './aiScopes.js'
export type { AiScope } from './aiScopes.js'

/** 1つの店で使える鍵の数（取り消したものは数えない） */
export const MAX_AI_KEYS_PER_STORE = 5
/** 鍵ごと・1分あたりに受ける呼び出しの数 */
export const AI_KEY_CALLS_PER_MIN = 60
const NAME_MAX = 30
/** 鍵の頭（ログインのトークンは16進だけなので見分けられる） */
export const AI_KEY_PREFIX = 'pak_'

interface Deny { _status: number, code?: string, error: string }

/** 鍵を使っている AI（記録の「誰が」と、道具の可否） */
export interface AiKeyCtx {
  id: string
  shopCode: string
  name: string
  scopes: AiScope[]
}

const _hex = (bytes: Uint8Array): string => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
const _rand = (n: number): string => _hex(crypto.getRandomValues(new Uint8Array(n)))

function _scopesOf(row: Pick<AiKeyRow, 'scopes_json'>): AiScope[] {
  try { return normalizeScopes(JSON.parse(row.scopes_json)) } catch { return ['read'] }
}

/** 一覧に出す1つ（鍵そのものとハッシュは出さない） */
function _view(r: Pick<AiKeyRow, 'id' | 'name' | 'scopes_json' | 'created_at' | 'created_by' | 'last_used_at' | 'revoked_at'>) {
  return { id: r.id, name: r.name, scopes: _scopesOf(r), createdAt: r.created_at, createdBy: r.created_by, lastUsedAt: r.last_used_at, revokedAt: r.revoked_at }
}

/** GET /store/:code/ai-keys（管理者） */
export async function listAiKeys(db: D1Database, code: string) {
  const { results } = await db.prepare(
    'SELECT id, name, scopes_json, created_at, created_by, last_used_at, revoked_at FROM ai_keys WHERE shop_code = ? ORDER BY created_at DESC',
  ).bind(code).all<Pick<AiKeyRow, 'id' | 'name' | 'scopes_json' | 'created_at' | 'created_by' | 'last_used_at' | 'revoked_at'>>()
  return { keys: (results ?? []).map(_view) }
}

/** POST /store/:code/ai-keys { name, scopes[] }（管理者）。鍵はこの応答でだけ返す */
export async function issueAiKey(db: D1Database, code: string, body: unknown, by: string | null): Promise<Deny | { key: string, id: string, name: string, scopes: AiScope[] }> {
  const rawName = body && typeof body === 'object' ? Reflect.get(body, 'name') : undefined
  const name = String(rawName ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').slice(0, NAME_MAX)
  if (!name) return { _status: 400, code: 'invalid_name', error: '鍵の名前を入れてください（例: Claude）' }
  const live = await db.prepare('SELECT COUNT(*) AS n FROM ai_keys WHERE shop_code = ? AND revoked_at IS NULL').bind(code).first<{ n: number }>()
  if ((live?.n ?? 0) >= MAX_AI_KEYS_PER_STORE) {
    return { _status: 409, code: 'too_many_keys', error: `AI 用の鍵は ${MAX_AI_KEYS_PER_STORE} 個までです。使っていない鍵を取り消してください` }
  }
  const scopes = normalizeScopes(body && typeof body === 'object' ? Reflect.get(body, 'scopes') : undefined)
  const id = `aik_${_rand(8)}`
  const key = `${AI_KEY_PREFIX}${_rand(24)}`
  await db.prepare(
    'INSERT INTO ai_keys (id, shop_code, name, key_hash, scopes_json, created_at, created_by) VALUES (?, ?, ?, ?, ?, ?, ?)',
  ).bind(id, code, name, await tokenHash(key), JSON.stringify(scopes), _now(), by).run()
  return { key, id, name, scopes }
}

/** POST /store/:code/ai-keys/:id/revoke（管理者）。何度呼んでも同じ */
export async function revokeAiKey(db: D1Database, code: string, id: string): Promise<Deny | { ok: true }> {
  const row = await db.prepare('SELECT id FROM ai_keys WHERE id = ? AND shop_code = ?').bind(id, code).first<Pick<AiKeyRow, 'id'>>()
  if (!row) return { _status: 404, error: '見つかりません' }
  await db.prepare('UPDATE ai_keys SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ? AND shop_code = ?').bind(_now(), id, code).run()
  return { ok: true }
}

export type AiKeyCheck =
  | { ok: true, key: AiKeyCtx }
  | { ok: false, status: 401 | 429, error: string }

/**
 * 要求の鍵（Authorization: Bearer pak_… か pat_…）を確かめ、1分の回数を1つ進める。
 * ログインのトークンは通さない（頭が pak_・pat_ でなければ断る）。店が削除中・削除済み・取り消した鍵も断る。
 */
export async function checkAiKey(db: D1Database, request: Request, nowMs: number = Date.now()): Promise<AiKeyCheck> {
  const bearer = extractBearerToken(request)
  // 手で発行した鍵（pak_）か、「許可する」でつないだ AI のアクセストークン（pat_・oauth.ts）。ほかは通さない
  let where: string, arg: string
  if (bearer.startsWith(AI_KEY_PREFIX)) { where = 'k.key_hash = ?'; arg = await tokenHash(bearer) }
  else if (bearer.startsWith(ACCESS_PREFIX)) {
    const keyId = await accessTokenKeyId(db, bearer, nowMs)
    if (!keyId) return { ok: false, status: 401, error: 'トークンが切れたか、取り消されています' }
    where = 'k.id = ?'; arg = keyId
  } else return { ok: false, status: 401, error: 'AI 用の鍵が要ります' }
  const row = await db.prepare(`
    SELECT k.id, k.shop_code, k.name, k.scopes_json, k.revoked_at, s.deleted_at, s.deletion_pending_at
    FROM ai_keys k JOIN stores s ON s.shop_code = k.shop_code WHERE ${where}
  `).bind(arg)
    .first<Pick<AiKeyRow, 'id' | 'shop_code' | 'name' | 'scopes_json' | 'revoked_at'> & { deleted_at: string | null, deletion_pending_at: string | null }>()
  if (!row || row.revoked_at || row.deleted_at || row.deletion_pending_at) return { ok: false, status: 401, error: '鍵が正しくないか、取り消されています' }
  // 1分の窓: 窓が変われば1から数え直す。上限を超えていれば書かずに断る（1文で読んで足す）
  const win = Math.floor(nowMs / 60_000)
  const hit = await db.prepare(`
    UPDATE ai_keys SET
      win_count = CASE WHEN win_start = ? THEN win_count + 1 ELSE 1 END,
      win_start = ?, last_used_at = ?
    WHERE id = ? AND (win_start != ? OR win_count < ?)
    RETURNING win_count
  `).bind(win, win, new Date(nowMs).toISOString(), row.id, win, AI_KEY_CALLS_PER_MIN).first<{ win_count: number }>()
  if (!hit) return { ok: false, status: 429, error: '呼び出しが多すぎます。1分ほど待ってからもう一度お試しください' }
  return { ok: true, key: { id: row.id, shopCode: row.shop_code, name: row.name, scopes: _scopesOf(row) } }
}
