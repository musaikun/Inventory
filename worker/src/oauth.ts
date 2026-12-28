// AI の「つなぐ」→ pantops の「許可する」（OAuth 2.1・MCP の認可。docs/mcp-server.md・migration 0054）。
// Claude・ChatGPT などは /mcp の 401 から設定（/.well-known/…）を読み、自分を登録して（RFC 7591）、
// 利用者のブラウザを /oauth/authorize へ送る。pantops はアプリの「許可する」画面へ送り（oauthConsent.ts）、
// 管理者が許可すると code を返す。AI は code と PKCE（S256）でトークンを受け取る（/oauth/token）。
// 許可は ai_keys の1行になる（鍵の一覧に出て、取り消せば全部のトークンが通らなくなる）。
// 鍵・code・トークンそのものは置かず、ハッシュだけを持つ（credentials.tokenHash と同じ形）。
import { tokenHash } from './credentials.js'
import { AI_SCOPES, normalizeScopes } from './aiScopes.js'
import type { AiScope } from './aiScopes.js'
import type { OAuthClientRow, OAuthRequestRow, OAuthTokenRow, AiKeyRow } from './d1Rows.js'

/** 許可を待つ要求と code の寿命 */
export const OAUTH_REQUEST_TTL_MS = 10 * 60_000
/** アクセストークンの寿命（秒）。切れたら AI がリフレッシュトークンで取り直す */
export const OAUTH_ACCESS_TTL_S = 3600
/** リフレッシュトークンの寿命。使うたびに新しいものへ替える */
export const OAUTH_REFRESH_TTL_MS = 30 * 86_400_000
/** 使い終えたリフレッシュトークンがまた来ても、接続を止めない間（同時に2回送る AI のため） */
export const OAUTH_REFRESH_REUSE_GRACE_MS = 60_000
/** 使われていないアプリの登録を消すまでの日数 */
export const OAUTH_CLIENT_IDLE_DAYS = 30
const MAX_REDIRECT_URIS = 5
const URI_MAX = 500
const CLIENT_NAME_MAX = 30
/** トークンの頭（手で発行した鍵は pak_） */
export const ACCESS_PREFIX = 'pat_'
const REFRESH_PREFIX = 'prt_'

const _hex = (bytes: Uint8Array): string => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
export const randHex = (n: number): string => _hex(crypto.getRandomValues(new Uint8Array(n)))

const NO_STORE = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
export const oauthJson = (body: unknown, status = 200): Response => new Response(JSON.stringify(body), { status, headers: NO_STORE })
const _err = (error: string, description: string, status = 400): Response => oauthJson({ error, error_description: description }, status)

/** MCP の入口の URL（AI に入れてもらう URL。保護されたものの名前にもなる） */
export const mcpResource = (origin: string): string => `${origin}/mcp`
export const resourceMetadataUrl = (origin: string): string => `${origin}/.well-known/oauth-protected-resource`

/** RFC 9728: /mcp を守っている認可サーバーはどこか */
export function protectedResourceMetadata(origin: string) {
  return {
    resource: mcpResource(origin),
    authorization_servers: [origin],
    scopes_supported: [...AI_SCOPES],
    bearer_methods_supported: ['header'],
    resource_name: 'pantops',
  }
}

/** RFC 8414: 認可サーバーの設定 */
export function authorizationServerMetadata(origin: string) {
  return {
    issuer: origin,
    authorization_endpoint: `${origin}/oauth/authorize`,
    token_endpoint: `${origin}/oauth/token`,
    registration_endpoint: `${origin}/oauth/register`,
    revocation_endpoint: `${origin}/oauth/revoke`,
    revocation_endpoint_auth_methods_supported: ['none'],
    // URL をクライアント ID にする形（CIMD）。登録（DCR）は今までどおり使える（oauthCimd.ts）
    client_id_metadata_document_supported: true,
    response_types_supported: ['code'],
    grant_types_supported: ['authorization_code', 'refresh_token'],
    code_challenge_methods_supported: ['S256'],
    token_endpoint_auth_methods_supported: ['none'],
    scopes_supported: [...AI_SCOPES],
    authorization_response_iss_parameter_supported: true,
  }
}

const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])

/** 戻り先として受ける形: https か、手元のアプリ（http の localhost・127.0.0.1）。# は持たない */
export function validRedirectUri(uri: unknown): uri is string {
  if (typeof uri !== 'string' || !uri || uri.length > URI_MAX) return false
  let u: URL
  try { u = new URL(uri) } catch { return false }
  if (u.hash || u.username || u.password) return false
  return u.protocol === 'https:' || (u.protocol === 'http:' && LOOPBACK.has(u.hostname))
}

/** 登録した戻り先と同じか。手元のアプリ（loopback）は毎回番号の変わる port を見ない（RFC 8252 §7.3） */
export function redirectMatches(registered: readonly string[], uri: string): boolean {
  if (registered.includes(uri)) return true
  let u: URL
  try { u = new URL(uri) } catch { return false }
  if (u.protocol !== 'http:' || !LOOPBACK.has(u.hostname)) return false
  return registered.some(r => {
    try {
      const v = new URL(r)
      return v.protocol === 'http:' && v.hostname === u.hostname && v.pathname === u.pathname && v.search === u.search
    } catch { return false }
  })
}

function _uris(row: Pick<OAuthClientRow, 'redirect_uris_json'>): string[] {
  try {
    const v: unknown = JSON.parse(row.redirect_uris_json)
    return Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []
  } catch { return [] }
}

/**
 * CIMD のクライアント ID か（https の URL で、道（path）を持つ。手元・IP の直書き・# ・利用者名は持たない）。
 * 中身の取り寄せと確かめは oauthCimd.ts
 */
export function isCimdClientId(id: string): boolean {
  if (!id.startsWith('https://') || id.length > URI_MAX) return false
  let u: URL
  try { u = new URL(id) } catch { return false }
  if (u.hash || u.username || u.password || u.port || u.pathname === '/' || LOOPBACK.has(u.hostname)) return false
  // IP の直書き（v4・v6）は受けない（名前で引けるアプリだけ）
  return !/^[\d.]+$/.test(u.hostname) && !u.hostname.startsWith('[')
}

/** POST /oauth/register（RFC 7591）。誰でも呼べるので、受けるのは名前と戻り先だけ */
export async function registerClient(db: D1Database, body: unknown, nowIso: string): Promise<Response> {
  const get = (k: string): unknown => (body && typeof body === 'object' ? Reflect.get(body, k) : undefined)
  const uris = get('redirect_uris')
  if (!Array.isArray(uris) || uris.length === 0 || uris.length > MAX_REDIRECT_URIS || !uris.every(validRedirectUri)) {
    return _err('invalid_redirect_uri', 'redirect_uris must be 1-5 https or loopback http URLs')
  }
  const method = get('token_endpoint_auth_method')
  if (method !== undefined && method !== 'none') return _err('invalid_client_metadata', 'only token_endpoint_auth_method "none" is supported')
  // 制御文字（改行・NUL など）を名前から除く。わざと制御文字を書いた正規表現
  // eslint-disable-next-line no-control-regex
  const name = String(get('client_name') ?? '').normalize('NFKC').replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, CLIENT_NAME_MAX) || 'AI'
  const clientId = `pcl_${randHex(16)}`
  await db.prepare(
    'INSERT INTO oauth_clients (client_id, client_name, redirect_uris_json, created_at, last_used_at) VALUES (?, ?, ?, ?, ?)',
  ).bind(clientId, name, JSON.stringify(uris), nowIso, nowIso).run()
  return oauthJson({
    client_id: clientId,
    client_id_issued_at: Math.floor(Date.parse(nowIso) / 1000),
    client_name: name,
    redirect_uris: uris,
    grant_types: ['authorization_code', 'refresh_token'],
    response_types: ['code'],
    token_endpoint_auth_method: 'none',
  }, 201)
}

export async function findClient(db: D1Database, clientId: string): Promise<{ id: string, name: string, uris: string[] } | null> {
  if (!/^pcl_[0-9a-f]{32}$/.test(clientId) && !isCimdClientId(clientId)) return null
  const row = await db.prepare('SELECT client_id, client_name, redirect_uris_json FROM oauth_clients WHERE client_id = ?')
    .bind(clientId).first<Pick<OAuthClientRow, 'client_id' | 'client_name' | 'redirect_uris_json'>>()
  return row ? { id: row.client_id, name: row.client_name, uris: _uris(row) } : null
}

/** 戻り先へ結果を付けて返す URL（state と iss を必ず付ける） */
export function redirectWith(redirectUri: string, params: Record<string, string>, state: string | null, origin: string): string {
  const u = new URL(redirectUri)
  for (const [k, v] of Object.entries(params)) u.searchParams.set(k, v)
  if (state) u.searchParams.set('state', state)
  u.searchParams.set('iss', origin)
  return u.toString()
}

/** アプリの「許可する」画面の場所。ALLOWED_ORIGIN の最後の1つ（本番は develop の画面・wrangler.toml） */
export function consentAppUrl(allowedOrigin: string): string | null {
  const list = allowedOrigin.split(',').map(s => s.trim()).filter(Boolean)
  return list.length ? list[list.length - 1] ?? null : null
}

const _page = (text: string, status: number): Response =>
  new Response(text, { status, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } })

/**
 * GET /oauth/authorize … 要求を確かめて控え、アプリの「許可する」画面（?ai-connect=要求の ID）へ送る。
 * アプリと戻り先が確かめられないときは戻り先へ送らない（知らない場所へ code やエラーを渡さない）
 */
export async function startAuthorize(db: D1Database, url: URL, allowedOrigin: string, nowMs: number): Promise<Response> {
  const q = url.searchParams
  const client = await findClient(db, q.get('client_id') ?? '')
  const redirectUri = q.get('redirect_uri') ?? ''
  if (!client || !redirectUri || !redirectMatches(client.uris, redirectUri)) {
    return _page('この接続は使えません。AI の画面からもう一度つないでください（pantops）', 400)
  }
  const state = q.get('state')
  const back = (error: string, description: string): Response =>
    Response.redirect(redirectWith(redirectUri, { error, error_description: description }, state, url.origin), 302)
  if (q.get('response_type') !== 'code') return back('unsupported_response_type', 'only response_type=code is supported')
  const challenge = q.get('code_challenge') ?? ''
  if (q.get('code_challenge_method') !== 'S256' || !/^[A-Za-z0-9_-]{43}$/.test(challenge)) {
    return back('invalid_request', 'PKCE with code_challenge_method=S256 is required')
  }
  const resource = q.get('resource')
  if (resource && resource.replace(/\/$/, '') !== mcpResource(url.origin)) return back('invalid_target', 'unknown resource')
  const app = consentAppUrl(allowedOrigin)
  if (!app) return _page('許可の画面の場所が決まっていません（pantops）', 500)
  const scopes = normalizeScopes((q.get('scope') ?? AI_SCOPES.join(' ')).split(/\s+/))
  const id = `oar_${randHex(16)}`
  await db.prepare(`
    INSERT INTO oauth_requests (id, client_id, redirect_uri, code_challenge, state, scopes_json, expires_at)
    VALUES (?, ?, ?, ?, ?, ?, ?)
  `).bind(id, client.id, redirectUri, challenge, state, JSON.stringify(scopes), nowMs + OAUTH_REQUEST_TTL_MS).run()
  const to = new URL(app)
  to.searchParams.set('ai-connect', id)
  return Response.redirect(to.toString(), 302)
}

async function _s256(verifier: string): Promise<string> {
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(verifier)))
  let bin = ''
  for (const b of digest) bin += String.fromCharCode(b)
  return btoa(bin).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '')
}

type LiveKey = Pick<AiKeyRow, 'id' | 'shop_code' | 'scopes_json' | 'client_id' | 'revoked_at'> & { deleted_at: string | null, deletion_pending_at: string | null }
async function _liveKey(db: D1Database, keyId: string): Promise<LiveKey | null> {
  const k = await db.prepare(`
    SELECT k.id, k.shop_code, k.scopes_json, k.client_id, k.revoked_at, s.deleted_at, s.deletion_pending_at
    FROM ai_keys k JOIN stores s ON s.shop_code = k.shop_code WHERE k.id = ?
  `).bind(keyId).first<LiveKey>()
  return k && !k.revoked_at && !k.deleted_at && !k.deletion_pending_at ? k : null
}

async function _issue(db: D1Database, key: LiveKey, nowMs: number): Promise<Response> {
  const access = `${ACCESS_PREFIX}${randHex(24)}`
  const refresh = `${REFRESH_PREFIX}${randHex(24)}`
  const ins = 'INSERT INTO oauth_tokens (token_hash, kind, key_id, shop_code, expires_at) VALUES (?, ?, ?, ?, ?)'
  await db.batch([
    db.prepare(ins).bind(await tokenHash(access), 'access', key.id, key.shop_code, nowMs + OAUTH_ACCESS_TTL_S * 1000),
    db.prepare(ins).bind(await tokenHash(refresh), 'refresh', key.id, key.shop_code, nowMs + OAUTH_REFRESH_TTL_MS),
    db.prepare('UPDATE oauth_clients SET last_used_at = ? WHERE client_id = ?').bind(new Date(nowMs).toISOString(), key.client_id ?? ''),
  ])
  let scopes: AiScope[] = ['read']
  try { scopes = normalizeScopes(JSON.parse(key.scopes_json)) } catch { /* read だけ */ }
  return oauthJson({ access_token: access, token_type: 'Bearer', expires_in: OAUTH_ACCESS_TTL_S, refresh_token: refresh, scope: scopes.join(' ') })
}

/** POST /oauth/token（application/x-www-form-urlencoded）。code の交換と、リフレッシュトークンの入れ替え */
export async function exchangeToken(db: D1Database, form: URLSearchParams, nowMs: number, origin: string): Promise<Response> {
  // resource（RFC 8707）が来たら、この MCP の入口だけを受ける。トークンはこの入口でしか通らない
  const resource = form.get('resource')
  if (resource && resource.replace(/\/$/, '') !== mcpResource(origin)) return _err('invalid_target', 'unknown resource')
  const grant = form.get('grant_type')
  if (grant === 'authorization_code') return _exchangeCode(db, form, nowMs)
  if (grant === 'refresh_token') return _rotateRefresh(db, form, nowMs)
  return _err('unsupported_grant_type', 'grant_type must be authorization_code or refresh_token')
}

/** code を1回だけトークンに換える（PKCE・戻り先・アプリが合うこと） */
async function _exchangeCode(db: D1Database, form: URLSearchParams, nowMs: number): Promise<Response> {
  const clientId = form.get('client_id') ?? ''
  const code = form.get('code') ?? ''
  const req = code ? await db.prepare('SELECT * FROM oauth_requests WHERE code_hash = ?').bind(await tokenHash(code)).first<OAuthRequestRow>() : null
  if (!req || !req.key_id) return _err('invalid_grant', 'unknown code')
  if (req.used_at) {
    // 同じ code が2回来た（盗まれたかもしれない）→ その許可で渡したトークンを全部止める
    await db.prepare('UPDATE oauth_tokens SET revoked_at = COALESCE(revoked_at, ?) WHERE key_id = ?').bind(new Date(nowMs).toISOString(), req.key_id).run()
    return _err('invalid_grant', 'code already used')
  }
  if (req.expires_at <= nowMs) return _err('invalid_grant', 'code expired')
  if (req.client_id !== clientId || req.redirect_uri !== (form.get('redirect_uri') ?? '')) return _err('invalid_grant', 'client or redirect_uri does not match')
  if (await _s256(form.get('code_verifier') ?? '') !== req.code_challenge) return _err('invalid_grant', 'PKCE verification failed')
  const claimed = await db.prepare('UPDATE oauth_requests SET used_at = ? WHERE id = ? AND used_at IS NULL RETURNING id')
    .bind(new Date(nowMs).toISOString(), req.id).first<{ id: string }>()
  if (!claimed) return _err('invalid_grant', 'code already used')
  const key = await _liveKey(db, req.key_id)
  if (!key) return _err('invalid_grant', 'the connection was revoked')
  return _issue(db, key, nowMs)
}

/** リフレッシュトークンを1回だけ使い、新しい組に入れ替える */
async function _rotateRefresh(db: D1Database, form: URLSearchParams, nowMs: number): Promise<Response> {
  const clientId = form.get('client_id') ?? ''
  const token = form.get('refresh_token') ?? ''
  if (!token.startsWith(REFRESH_PREFIX)) return _err('invalid_grant', 'unknown refresh_token')
  const hash = await tokenHash(token)
  const row = await db.prepare("SELECT * FROM oauth_tokens WHERE token_hash = ? AND kind = 'refresh'").bind(hash).first<OAuthTokenRow>()
  if (!row || row.expires_at <= nowMs) return _err('invalid_grant', 'refresh_token expired or revoked')
  if (row.revoked_at) {
    // 使い終えたリフレッシュトークンがまた来た（盗まれたかもしれない）→ その接続を止める。
    // 同時に2回送る AI があるので、使ってすぐ（OAUTH_REFRESH_REUSE_GRACE_MS 以内）は止めない
    if (nowMs - Date.parse(row.revoked_at) > OAUTH_REFRESH_REUSE_GRACE_MS) await revokeConnection(db, row.key_id, nowMs)
    return _err('invalid_grant', 'refresh_token expired or revoked')
  }
  const key = await _liveKey(db, row.key_id)
  if (!key || key.client_id !== clientId) return _err('invalid_grant', 'the connection was revoked')
  // 使ったリフレッシュトークンは止めて、新しい組を渡す（同時に2回来たら1回だけ通す）
  const spent = await db.prepare('UPDATE oauth_tokens SET revoked_at = ? WHERE token_hash = ? AND revoked_at IS NULL RETURNING token_hash')
    .bind(new Date(nowMs).toISOString(), hash).first<{ token_hash: string }>()
  if (!spent) return _err('invalid_grant', 'refresh_token already used')
  return _issue(db, key, nowMs)
}

/** 接続（ai_keys の1行）と、そのトークンを全部止める。鍵の一覧では取り消し済みになる */
export async function revokeConnection(db: D1Database, keyId: string, nowMs: number): Promise<void> {
  const nowIso = new Date(nowMs).toISOString()
  await db.batch([
    db.prepare('UPDATE oauth_tokens SET revoked_at = COALESCE(revoked_at, ?) WHERE key_id = ?').bind(nowIso, keyId),
    db.prepare('UPDATE ai_keys SET revoked_at = COALESCE(revoked_at, ?) WHERE id = ?').bind(nowIso, keyId),
  ])
}

/**
 * POST /oauth/revoke（RFC 7009）。AI のアプリが自分のトークンを返す。
 * リフレッシュトークンなら接続ごと止め、アクセストークンならその1つだけ。知らないトークンでも 200（あるかどうかを教えない）
 */
export async function revokeToken(db: D1Database, form: URLSearchParams, nowMs: number): Promise<Response> {
  const token = form.get('token') ?? ''
  if (!token) return _err('invalid_request', 'token is required')
  if (!token.startsWith(ACCESS_PREFIX) && !token.startsWith(REFRESH_PREFIX)) return new Response(null, { status: 200 })
  const row = await db.prepare(`
    SELECT t.kind, t.key_id, k.client_id FROM oauth_tokens t JOIN ai_keys k ON k.id = t.key_id WHERE t.token_hash = ?
  `).bind(await tokenHash(token)).first<Pick<OAuthTokenRow, 'kind' | 'key_id'> & { client_id: string | null }>()
  // 渡した相手のアプリからだけ受ける（ほかのアプリの名前では止めない）
  if (row && row.client_id === (form.get('client_id') ?? '')) {
    if (row.kind === 'refresh') await revokeConnection(db, row.key_id, nowMs)
    else await db.prepare('UPDATE oauth_tokens SET revoked_at = COALESCE(revoked_at, ?) WHERE token_hash = ?').bind(new Date(nowMs).toISOString(), await tokenHash(token)).run()
  }
  return new Response(null, { status: 200 })
}

/** アクセストークン（pat_）から、つないだ許可（ai_keys の行の ID）を引く。切れた・止めたものは null */
export async function accessTokenKeyId(db: D1Database, token: string, nowMs: number): Promise<string | null> {
  const row = await db.prepare("SELECT key_id, expires_at, revoked_at FROM oauth_tokens WHERE token_hash = ? AND kind = 'access'")
    .bind(await tokenHash(token)).first<Pick<OAuthTokenRow, 'key_id' | 'expires_at' | 'revoked_at'>>()
  return row && !row.revoked_at && row.expires_at > nowMs ? row.key_id : null
}

/** 日次の掃除: 切れた要求とトークン、30日使われずつながっていないアプリの登録 */
export async function cleanupOAuth(db: D1Database, nowMs: number = Date.now()): Promise<void> {
  const idle = new Date(nowMs - OAUTH_CLIENT_IDLE_DAYS * 86_400_000).toISOString()
  // 掃除が失敗しても cron のほかの仕事は続ける（警告だけ）
  await db.batch([
    db.prepare('DELETE FROM oauth_requests WHERE expires_at < ?').bind(nowMs - 3_600_000),
    db.prepare('DELETE FROM oauth_tokens WHERE expires_at < ?').bind(nowMs),
    db.prepare(`DELETE FROM oauth_clients WHERE last_used_at < ?
      AND client_id NOT IN (SELECT client_id FROM ai_keys WHERE client_id IS NOT NULL AND revoked_at IS NULL)`).bind(idle),
  ]).catch((error: unknown) => { console.warn('[oauth] cleanup failed:', error instanceof Error ? error.message : error) })
}
