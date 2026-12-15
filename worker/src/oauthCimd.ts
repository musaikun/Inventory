// URL をクライアント ID にする形（CIMD: OAuth Client ID Metadata Document。MCP の認可 2025-11-25 で先に試す形）。
// AI のアプリは登録（/oauth/register）をせず、自分の説明の JSON を置いた https の URL を client_id として /oauth/authorize に来る。
// pantops はその URL を取り寄せ、中の client_id が URL と同じこと・戻り先が決まりに合うことを確かめてから、
// oauth_clients に控える（ID はその URL。以後の許可の画面・トークンは登録したアプリと同じ道を通る）。
// 取り寄せられない・形が違うときは戻り先へ送らずに止める（oauth.startAuthorize と同じ扱い）
import { isCimdClientId, validRedirectUri } from './oauth.js'
import { clientIp, isIpBlocked, recordIpFail } from './rateLimiter.js'
import { securityEvent } from './securityLog.js'
import { getField } from './unknownField.js'

/** 説明の JSON の大きさの上限（MCP の決まりの目安に合わせる） */
export const CIMD_MAX_BYTES = 5 * 1024
/** 取り寄せを待つ長さ */
export const CIMD_TIMEOUT_MS = 5000
const MAX_REDIRECT_URIS = 5
const CLIENT_NAME_MAX = 30

export type CimdResult = { ok: true } | { ok: false, reason: string }

/** 取り寄せた JSON を確かめ、控える行の中身にする（純粋・テストしやすい形） */
export function checkCimdDocument(clientId: string, doc: unknown): { name: string, uris: string[] } | { reason: string } {
  if (!doc || typeof doc !== 'object' || Array.isArray(doc)) return { reason: 'not a JSON object' }
  if (getField(doc, 'client_id') !== clientId) return { reason: 'client_id does not match the URL' }
  const uris = getField(doc, 'redirect_uris')
  if (!Array.isArray(uris) || uris.length === 0 || uris.length > MAX_REDIRECT_URIS || !uris.every(validRedirectUri)) {
    return { reason: 'redirect_uris must be 1-5 https or loopback http URLs' }
  }
  if (!_canBePublic(doc)) return { reason: 'the client must support token_endpoint_auth_method "none"' }
  const raw = getField(doc, 'client_name')
  const name = (typeof raw === 'string' ? raw : '').normalize('NFKC').replace(/\p{Cc}/gu, '').trim().slice(0, CLIENT_NAME_MAX) || new URL(clientId).hostname
  return { name, uris }
}

/**
 * pantops は秘密を持たない形（none・PKCE）だけ。AI は自分の方法と pantops の方法（none だけ）の重なりから選ぶ。
 * ChatGPT の説明は token_endpoint_auth_method に private_key_jwt（古い形の好み）、token_endpoint_auth_methods_supported に
 * ["none", "private_key_jwt"] を書く。一覧に none があれば受ける（none で来る）。none を選べないアプリは止める
 */
function _canBePublic(doc: object): boolean {
  const method = getField(doc, 'token_endpoint_auth_method')
  if (method === undefined || method === 'none') return true
  const supported = getField(doc, 'token_endpoint_auth_methods_supported')
  return Array.isArray(supported) && supported.includes('none')
}

async function _readCapped(res: Response): Promise<string | null> {
  const len = Number(res.headers.get('Content-Length') ?? '0')
  if (len > CIMD_MAX_BYTES) return null
  const text = await res.text()
  return new TextEncoder().encode(text).length > CIMD_MAX_BYTES ? null : text
}

/**
 * /oauth/authorize の前に、URL のクライアント ID を取り寄せて控える。登録口と同じく IP ごとに数える。
 * 転送（3xx）はたどらない（説明の置き場所はその URL そのもの）
 */
export async function resolveCimdClient(db: D1Database, request: Request, clientId: string, fetcher: typeof fetch = fetch): Promise<CimdResult> {
  if (!isCimdClientId(clientId)) return { ok: false, reason: 'not a client id URL' }
  const ip = clientIp(request)
  if (await isIpBlocked(db, ip, 'oauth_register')) return { ok: false, reason: 'too many requests' }
  await recordIpFail(db, ip, 'oauth_register', { quiet: true })
  let text: string | null
  try {
    const res = await fetcher(clientId, { headers: { Accept: 'application/json' }, redirect: 'manual', signal: AbortSignal.timeout(CIMD_TIMEOUT_MS) })
    if (res.status !== 200) return { ok: false, reason: `metadata document returned ${res.status}` }
    text = await _readCapped(res)
  } catch {
    return { ok: false, reason: 'metadata document could not be fetched' }
  }
  if (text === null) return { ok: false, reason: 'metadata document is too large' }
  let doc: unknown
  try { doc = JSON.parse(text) } catch { return { ok: false, reason: 'metadata document is not JSON' } }
  const checked = checkCimdDocument(clientId, doc)
  if ('reason' in checked) {
    securityEvent('oauth_cimd_rejected', { reason: checked.reason })
    return { ok: false, reason: checked.reason }
  }
  const nowIso = new Date().toISOString()
  // 説明が変われば（名前・戻り先）次の許可から新しいものを使う
  await db.prepare(`
    INSERT INTO oauth_clients (client_id, client_name, redirect_uris_json, created_at, last_used_at) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(client_id) DO UPDATE SET client_name = excluded.client_name, redirect_uris_json = excluded.redirect_uris_json, last_used_at = excluded.last_used_at
  `).bind(clientId, checked.name, JSON.stringify(checked.uris), nowIso, nowIso).run()
  return { ok: true }
}
