// アプリの「許可する」画面の裏（OAuth の同意・oauth.ts の続き）。店の管理者（オーナーを含む）だけが使う。
// 許可すると ai_keys に1行（AI のアプリの名前・選んだ道具）を作り、1回だけ使える code を戻り先へ渡す。
// 同じアプリをつなぎ直したときは、前の許可を取り消してから新しく作る（鍵の数が増え続けない）。
import { tokenHash } from './credentials.js'
import { MAX_AI_KEYS_PER_STORE } from './aiKeys.js'
import { normalizeScopes } from './aiScopes.js'
import type { AiScope } from './aiScopes.js'
import { findClient, randHex, redirectWith } from './oauth.js'
import { clientTrust } from './oauthTrust.js'
import type { ClientTrust } from './oauthTrust.js'
import type { OAuthRequestRow } from './d1Rows.js'

interface Deny { _status: number, code?: string, error: string }

async function _pending(db: D1Database, id: string, nowMs: number): Promise<OAuthRequestRow | null> {
  const row = await db.prepare('SELECT * FROM oauth_requests WHERE id = ?').bind(id).first<OAuthRequestRow>()
  return row && !row.shop_code && !row.used_at && row.expires_at > nowMs ? row : null
}

const GONE: Deny = { _status: 404, code: 'request_gone', error: 'この許可の依頼は見つからないか、10分を過ぎて切れました。AI の画面からもう一度つないでください' }

function _scopes(row: Pick<OAuthRequestRow, 'scopes_json'>): AiScope[] {
  try { return normalizeScopes(JSON.parse(row.scopes_json)) } catch { return ['read'] }
}

/** 画面に出すもの。clientName は相手の名乗り、knownAs は戻り先で確かめた名前（oauthTrust.ts） */
export interface ConsentView { clientName: string, redirectHost: string, scopes: AiScope[], trust: ClientTrust, knownAs: string | null }

/** GET /store/:code/ai-connect/:id … 画面に出すもの（どの AI が・どこへ戻るか・確かめられたか・求めている道具） */
export async function readConsent(db: D1Database, id: string, nowMs: number): Promise<Deny | ConsentView> {
  const req = await _pending(db, id, nowMs)
  if (!req) return GONE
  const client = await findClient(db, req.client_id)
  if (!client) return GONE
  return { clientName: client.name, redirectHost: new URL(req.redirect_uri).host, scopes: _scopes(req), ...clientTrust(req.redirect_uri) }
}

/**
 * POST /store/:code/ai-connect/:id { allow, scopes[] } … 許可する・断る。どちらも戻り先の URL を返し、画面がそこへ移る。
 * 許可した道具は、AI が求めた範囲のうち画面で選んだもの（read は常に入る）。店が決まるのはここ（AI からは店を選べない）
 */
export interface ConsentAnswer { code: string, id: string, body: unknown, by: string | null, origin: string, nowMs: number }
export async function answerConsent(db: D1Database, a: ConsentAnswer): Promise<Deny | { redirect: string }> {
  const { code, id, body, by, origin, nowMs } = a
  const req = await _pending(db, id, nowMs)
  if (!req) return GONE
  const client = await findClient(db, req.client_id)
  if (!client) return GONE
  const get = (k: string): unknown => (body && typeof body === 'object' ? Reflect.get(body, k) : undefined)
  const nowIso = new Date(nowMs).toISOString()
  if (get('allow') !== true) {
    await db.prepare('UPDATE oauth_requests SET used_at = ?, shop_code = ? WHERE id = ? AND shop_code IS NULL').bind(nowIso, code, id).run()
    return { redirect: redirectWith(req.redirect_uri, { error: 'access_denied', error_description: 'the store administrator denied the request' }, req.state, origin) }
  }
  const live = await db.prepare(`
    SELECT COUNT(*) AS n FROM ai_keys WHERE shop_code = ? AND revoked_at IS NULL AND (client_id IS NULL OR client_id != ?)
  `).bind(code, client.id).first<{ n: number }>()
  if ((live?.n ?? 0) >= MAX_AI_KEYS_PER_STORE) {
    return { _status: 409, code: 'too_many_keys', error: `AI とのつながりは ${MAX_AI_KEYS_PER_STORE} 個までです。設定で使っていないものを取り消してください` }
  }
  // 許すのは AI が求めた範囲のうち、管理者が印を付けたものだけ（求めた以上は渡さない）
  const asked = _scopes(req)
  const scopes = normalizeScopes(get('scopes')).filter(s => asked.includes(s))
  const keyId = `aik_${randHex(8)}`
  const authCode = `pac_${randHex(24)}`
  // 店へ結び付けるのは1回だけ（同時に2回押しても code は1つ）
  const claimed = await db.prepare(`
    UPDATE oauth_requests SET shop_code = ?, key_id = ?, code_hash = ? WHERE id = ? AND shop_code IS NULL RETURNING id
  `).bind(code, keyId, await tokenHash(authCode), id).first<{ id: string }>()
  if (!claimed) return GONE
  await db.batch([
    db.prepare('UPDATE ai_keys SET revoked_at = COALESCE(revoked_at, ?) WHERE shop_code = ? AND client_id = ?').bind(nowIso, code, client.id),
    db.prepare(`
      INSERT INTO ai_keys (id, shop_code, name, key_hash, scopes_json, created_at, created_by, client_id) VALUES (?, ?, ?, ?, ?, ?, ?, ?)
    `).bind(keyId, code, client.name, await tokenHash(`unused_${randHex(24)}`), JSON.stringify(scopes), nowIso, by, client.id),
  ])
  return { redirect: redirectWith(req.redirect_uri, { code: authCode }, req.state, origin) }
}
