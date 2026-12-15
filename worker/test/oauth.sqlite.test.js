// AI の「つなぐ」→ pantops の「許可する」（OAuth 2.1・oauth.ts・oauthConsent.ts・migration 0054）。
// 実の SQLite（全 migration）と実の Worker の経路で、Claude・ChatGPT が通る順に確かめる:
// 401 の場所 → 設定 → 登録 → 許可の画面へ → 管理者が許可 → code と PKCE でトークン → /mcp → リフレッシュ → 取り消し
import { describe, it, expect } from 'vitest'
import { createHash } from 'node:crypto'
import { createD1 } from './d1Harness.js'
import worker from '../src/index.js'
import { redirectMatches, validRedirectUri, consentAppUrl, cleanupOAuth, OAUTH_ACCESS_TTL_S } from '../src/oauth.js'
import { clientTrust } from '../src/oauthTrust.js'
import { OAUTH_REGISTER_MAX_PER_IP, MAX_SMALL_BODY_BYTES } from '../src/constants.js'
import { AI_SCOPES } from '../src/aiScopes.js'

const A = 'SHOPAA'
const ORIGIN = 'https://w.test'
const CB = 'https://claude.ai/api/mcp/auth_callback'
const ns = { idFromName: (n) => n, get: () => ({ fetch: async () => new Response('{}') }) }
const verifier = 'v'.repeat(50)
const challenge = createHash('sha256').update(verifier).digest('base64url')

function setup() {
  const h = createD1()
  h.seedStore(A)
  const owner = h.seedToken(A)
  const env = { DB: h.db, ALLOWED_ORIGIN: 'https://old.test,https://app.test', ROOMS: ns, FEED: ns, IMAGES: { get: async () => null } }
  const call = (method, path, { token, body, form, headers = {} } = {}) => worker.fetch(new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json', 'CF-Connecting-IP': '203.0.113.9',
      ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers,
    },
    body: form ? new URLSearchParams(form).toString() : body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
  }), env, { waitUntil: () => {} })
  const register = async (uris = [CB], name = 'Claude') => (await call('POST', '/oauth/register', { body: { client_name: name, redirect_uris: uris, token_endpoint_auth_method: 'none' } })).json()
  const authorize = (clientId, extra = {}) => call('GET', `/oauth/authorize?${new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: CB, code_challenge: challenge, code_challenge_method: 'S256',
    state: 'st-1', scope: 'read tasks.add', resource: `${ORIGIN}/mcp`, ...extra,
  })}`)
  const reqId = (res) => new URL(res.headers.get('Location')).searchParams.get('ai-connect')
  const answer = async (id, body, token = owner) => call('POST', `/store/${A}/ai-connect/${id}`, { token, body })
  const codeOf = (redirect) => new URL(redirect).searchParams.get('code')
  const token = (form) => call('POST', '/oauth/token', { form })
  /** 登録から許可・code の交換までを通す */
  const connect = async (scopes = ['tasks.add']) => {
    const client = await register()
    const id = reqId(await authorize(client.client_id))
    const { redirect } = await (await answer(id, { allow: true, scopes })).json()
    const res = await token({ grant_type: 'authorization_code', code: codeOf(redirect), redirect_uri: CB, client_id: client.client_id, code_verifier: verifier })
    return { client, tokens: await res.json() }
  }
  let seq = 0
  const rpc = async (tok, method, params) => {
    const res = await call('POST', '/mcp', { token: tok, body: { jsonrpc: '2.0', id: ++seq, method, ...(params ? { params } : {}) } })
    return { status: res.status, headers: res.headers, body: await res.json() }
  }
  return { h, env, owner, call, register, authorize, reqId, answer, codeOf, token, connect, rpc }
}

describe('見つけ方（RFC 9728・8414）', () => {
  it('/mcp の 401 が設定の場所を指し、そこから認可サーバーの設定へたどれる', async () => {
    const t = setup()
    const res = await t.rpc(null, 'tools/list')
    expect(res.status).toBe(401)
    expect(res.headers.get('WWW-Authenticate')).toBe(`Bearer resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource"`)
    for (const p of ['/.well-known/oauth-protected-resource', '/.well-known/oauth-protected-resource/mcp']) {
      const meta = await (await t.call('GET', p)).json()
      expect(meta).toMatchObject({ resource: `${ORIGIN}/mcp`, authorization_servers: [ORIGIN] })
    }
    const as = await (await t.call('GET', '/.well-known/oauth-authorization-server')).json()
    expect(as).toMatchObject({
      issuer: ORIGIN, registration_endpoint: `${ORIGIN}/oauth/register`, token_endpoint: `${ORIGIN}/oauth/token`,
      code_challenge_methods_supported: ['S256'], token_endpoint_auth_methods_supported: ['none'],
    })
  })
})

describe('アプリの登録（RFC 7591）', () => {
  it('https か手元の http の戻り先だけ受け、client_id を返す', async () => {
    const t = setup()
    const ok = await t.register([CB, 'http://localhost/callback'])
    expect(ok.client_id).toMatch(/^pcl_[0-9a-f]{32}$/)
    expect(ok.token_endpoint_auth_method).toBe('none')
    for (const bad of [['http://evil.test/cb'], ['javascript:alert(1)'], [], ['https://a.test/cb#x']]) {
      const res = await t.call('POST', '/oauth/register', { body: { redirect_uris: bad } })
      expect(res.status, JSON.stringify(bad)).toBe(400)
    }
    expect((await t.call('POST', '/oauth/register', { body: { redirect_uris: [CB], token_endpoint_auth_method: 'client_secret_basic' } })).status).toBe(400)
  })

  it('手元のアプリ（Claude Code）は port を見ずに同じとみなす', () => {
    expect(redirectMatches(['http://localhost/callback'], 'http://localhost:3118/callback')).toBe(true)
    expect(redirectMatches(['http://127.0.0.1/callback'], 'http://127.0.0.1:9/callback')).toBe(true)
    expect(redirectMatches(['http://localhost/callback'], 'http://localhost:3118/other')).toBe(false)
    expect(redirectMatches([CB], 'https://claude.ai/api/mcp/auth_callback/x')).toBe(false)
    expect(validRedirectUri('http://example.com/cb')).toBe(false)
    expect(consentAppUrl('https://a.test, https://b.test')).toBe('https://b.test')
  })
})

describe('許可の入口と「許可する」画面', () => {
  it('正しい要求はアプリの画面（ALLOWED_ORIGIN の最後）へ送り、画面には AI の名前・戻り先・許す道具（全部）を出す', async () => {
    const t = setup()
    const client = await t.register()
    const res = await t.authorize(client.client_id)
    expect(res.status).toBe(302)
    expect(res.headers.get('Location')).toMatch(/^https:\/\/app\.test\/\?ai-connect=oar_[0-9a-f]{32}$/)
    const view = await (await t.call('GET', `/store/${A}/ai-connect/${t.reqId(res)}`, { token: t.owner })).json()
    expect(view).toEqual({ clientName: 'Claude', redirectHost: 'claude.ai', scopes: [...AI_SCOPES], trust: 'known', knownAs: 'Claude' })
  })

  it('知らないアプリ・登録と違う戻り先には戻らない（400）。PKCE が無ければ戻り先へエラーを返す', async () => {
    const t = setup()
    const client = await t.register()
    expect((await t.authorize('pcl_' + '0'.repeat(32))).status).toBe(400)
    expect((await t.authorize(client.client_id, { redirect_uri: 'https://evil.test/cb' })).status).toBe(400)
    const noPkce = await t.authorize(client.client_id, { code_challenge_method: 'plain' })
    const back = new URL(noPkce.headers.get('Location'))
    expect(back.origin + back.pathname).toBe(CB)
    expect(back.searchParams.get('error')).toBe('invalid_request')
    expect(back.searchParams.get('state')).toBe('st-1')
    expect(new URL((await t.authorize(client.client_id, { resource: 'https://other.test/mcp' })).headers.get('Location')).searchParams.get('error')).toBe('invalid_target')
  })

  it('許可できるのは管理者だけ。スタッフ・ログインしていない人・別の店は断る', async () => {
    const t = setup()
    const id = t.reqId(await t.authorize((await t.register()).client_id))
    expect((await t.answer(id, { allow: true }, null)).status).toBe(401)
    t.h.seedStore('SHOPBB')
    expect((await t.answer(id, { allow: true }, t.h.seedToken('SHOPBB'))).status).toBe(401)
    t.h.sqlite.prepare("INSERT INTO staff (id, shop_code, name, role, status, created_at, updated_at) VALUES ('st_0123456789abcdef', ?, '佐藤', 'staff', 'active', '2026-12-01', '2026-12-01')").run(A)
    t.h.sqlite.prepare('INSERT INTO auth_tokens (token, shop_code, staff_id, expires_at, created_at) VALUES (?, ?, ?, ?, ?)')
      .run('tok_staff', A, 'st_0123456789abcdef', new Date(Date.now() + 86400_000).toISOString(), new Date().toISOString())
    expect((await t.answer(id, { allow: true }, 'tok_staff')).status).toBe(403)
    expect(t.h.rows('SELECT shop_code FROM oauth_requests')[0].shop_code).toBeNull()
  })

  it('断ると戻り先へ access_denied を返し、同じ依頼はもう使えない', async () => {
    const t = setup()
    const id = t.reqId(await t.authorize((await t.register()).client_id))
    const { redirect } = await (await t.answer(id, { allow: false })).json()
    expect(new URL(redirect).searchParams.get('error')).toBe('access_denied')
    expect((await t.answer(id, { allow: true })).status).toBe(404)
  })
})

describe('トークン', () => {
  it('code と PKCE でトークンを受け取り、/mcp で道具を使える。許すのは全部の道具（選んだ印は見ない）。鍵の一覧に AI の名前で出る', async () => {
    const t = setup()
    const { tokens } = await t.connect(['tasks.add'])
    expect(tokens).toMatchObject({ token_type: 'Bearer', expires_in: OAUTH_ACCESS_TTL_S, scope: AI_SCOPES.join(' ') })
    expect(tokens.access_token).toMatch(/^pat_/)
    expect(tokens.refresh_token).toMatch(/^prt_/)
    const list = await t.rpc(tokens.access_token, 'tools/list')
    expect(list.status).toBe(200)
    expect(list.body.result.tools.map((x) => x.name)).toContain('add_task')
    const keys = await (await t.call('GET', `/store/${A}/ai-keys`, { token: t.owner })).json()
    expect(keys.keys).toMatchObject([{ name: 'Claude', scopes: [...AI_SCOPES] }])
    expect(JSON.stringify(t.h.rows('SELECT * FROM oauth_tokens'))).not.toContain(tokens.access_token)
  })

  it('code は1回だけ。2回目は断り、1回目で渡したトークンも止める', async () => {
    const t = setup()
    const client = await t.register()
    const id = t.reqId(await t.authorize(client.client_id))
    const code = t.codeOf((await (await t.answer(id, { allow: true })).json()).redirect)
    const form = { grant_type: 'authorization_code', code, redirect_uri: CB, client_id: client.client_id, code_verifier: verifier }
    const first = await (await t.token(form)).json()
    expect((await t.rpc(first.access_token, 'tools/list')).status).toBe(200)
    const again = await t.token(form)
    expect(again.status).toBe(400)
    expect((await again.json()).error).toBe('invalid_grant')
    expect((await t.rpc(first.access_token, 'tools/list')).status).toBe(401)
  })

  it('PKCE・戻り先・client_id が違えば invalid_grant', async () => {
    const t = setup()
    const client = await t.register()
    const base = async () => {
      const id = t.reqId(await t.authorize(client.client_id))
      return t.codeOf((await (await t.answer(id, { allow: true })).json()).redirect)
    }
    const ok = { grant_type: 'authorization_code', redirect_uri: CB, client_id: client.client_id, code_verifier: verifier }
    for (const bad of [{ code_verifier: 'w'.repeat(50) }, { redirect_uri: 'https://claude.ai/other' }, { client_id: 'pcl_' + '1'.repeat(32) }]) {
      const res = await t.token({ ...ok, code: await base(), ...bad })
      expect(res.status, JSON.stringify(bad)).toBe(400)
    }
    expect((await t.token({ grant_type: 'password' })).status).toBe(400)
  })

  it('リフレッシュで新しい組を受け取り、使ったリフレッシュトークンは2回目から断る', async () => {
    const t = setup()
    const { client, tokens } = await t.connect()
    const form = { grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: client.client_id }
    const next = await (await t.token(form)).json()
    expect(next.access_token).toMatch(/^pat_/)
    expect(next.refresh_token).not.toBe(tokens.refresh_token)
    expect((await t.token(form)).status).toBe(400)
    expect((await t.rpc(next.access_token, 'tools/list')).status).toBe(200)
  })

  it('アクセストークンは1時間で切れて 401（AI がリフレッシュする合図）', async () => {
    const t = setup()
    const { tokens } = await t.connect()
    t.h.sqlite.prepare("UPDATE oauth_tokens SET expires_at = 1 WHERE kind = 'access'").run()
    expect((await t.rpc(tokens.access_token, 'tools/list')).status).toBe(401)
  })

  it('鍵の一覧で取り消すと、アクセストークンもリフレッシュも通らない', async () => {
    const t = setup()
    const { client, tokens } = await t.connect()
    const keyId = t.h.rows('SELECT id FROM ai_keys')[0].id
    expect((await t.call('POST', `/store/${A}/ai-keys/${keyId}/revoke`, { token: t.owner })).status).toBe(200)
    expect((await t.rpc(tokens.access_token, 'tools/list')).status).toBe(401)
    expect((await t.token({ grant_type: 'refresh_token', refresh_token: tokens.refresh_token, client_id: client.client_id })).status).toBe(400)
  })

  it('同じアプリでつなぎ直すと前の許可を取り消す（つながりの数が増え続けない）', async () => {
    const t = setup()
    const client = await t.register()
    for (let i = 0; i < 2; i++) {
      const id = t.reqId(await t.authorize(client.client_id))
      await t.answer(id, { allow: true })
    }
    const rows = t.h.rows('SELECT revoked_at FROM ai_keys ORDER BY created_at')
    expect(rows).toHaveLength(2)
    expect(rows.filter((r) => !r.revoked_at)).toHaveLength(1)
  })

  it('日次の掃除は切れた要求・トークンと、つながっていない古い登録を消す', async () => {
    const t = setup()
    await t.connect()
    const lonely = await t.register(['https://x.test/cb'], 'Old')
    t.h.sqlite.prepare("UPDATE oauth_clients SET last_used_at = '2000-01-01T00:00:00.000Z'").run()
    await cleanupOAuth(t.h.db, Date.now() + 40 * 86_400_000)
    expect(t.h.rows('SELECT client_id FROM oauth_clients').map((r) => r.client_id)).not.toContain(lonely.client_id)
    expect(t.h.rows('SELECT client_id FROM oauth_clients')).toHaveLength(1)
    expect(t.h.rows('SELECT * FROM oauth_tokens')).toHaveLength(0)
    expect(t.h.rows('SELECT * FROM oauth_requests')).toHaveLength(0)
  })
})

describe('名乗りの偽物と登録の量（User 2026-12-15「1と2を直して」）', () => {
  it('戻り先で AI を見分ける: 公式の Claude・ChatGPT だけ確か、手元のアプリは local、ほかは unknown', () => {
    expect(clientTrust(CB)).toEqual({ trust: 'known', knownAs: 'Claude' })
    expect(clientTrust('https://chatgpt.com/connector_platform_oauth_redirect')).toEqual({ trust: 'known', knownAs: 'ChatGPT' })
    expect(clientTrust('https://chatgpt.com/connector/oauth/abc_123')).toEqual({ trust: 'known', knownAs: 'ChatGPT' })
    expect(clientTrust('http://localhost:3118/callback')).toEqual({ trust: 'local', knownAs: null })
    for (const bad of ['https://chatgpt.com.evil.test/connector_platform_oauth_redirect', 'https://claude.ai/other', 'https://claude.ai:8443/api/mcp/auth_callback', 'https://claude.ai/api/mcp/auth_callback?x=1', 'https://evil.test/cb', 'not a url']) {
      expect(clientTrust(bad), bad).toEqual({ trust: 'unknown', knownAs: null })
    }
  })

  it('「ChatGPT」と名乗っても、戻り先が公式でなければ許可の画面は unknown（名乗りの名前とは別に出す）', async () => {
    const t = setup()
    const fake = await t.register(['https://evil.test/cb'], 'ChatGPT')
    const id = t.reqId(await t.authorize(fake.client_id, { redirect_uri: 'https://evil.test/cb' }))
    const view = await (await t.call('GET', `/store/${A}/ai-connect/${id}`, { token: t.owner })).json()
    expect(view).toMatchObject({ clientName: 'ChatGPT', redirectHost: 'evil.test', trust: 'unknown', knownAs: null })
    const real = await t.register()
    const id2 = t.reqId(await t.authorize(real.client_id))
    expect(await (await t.call('GET', `/store/${A}/ai-connect/${id2}`, { token: t.owner })).json()).toMatchObject({ trust: 'known', knownAs: 'Claude' })
  })

  it('登録は IP ごとに1時間 OAUTH_REGISTER_MAX_PER_IP 回まで（成否を問わず数える）。ほかの IP は通る', async () => {
    const t = setup()
    for (let i = 0; i < OAUTH_REGISTER_MAX_PER_IP; i++) {
      expect((await t.call('POST', '/oauth/register', { body: i % 2 ? {} : { client_name: 'Claude', redirect_uris: [CB] } })).status).not.toBe(429)
    }
    const over = await t.call('POST', '/oauth/register', { body: { client_name: 'Claude', redirect_uris: [CB] } })
    expect(over.status).toBe(429)
    expect((await over.json()).error).toBe('too_many_requests')
    const other = await t.call('POST', '/oauth/register', { body: { client_name: 'Claude', redirect_uris: [CB] }, headers: { 'CF-Connecting-IP': '198.51.100.7' } })
    expect(other.status).toBe(201)
  })

  it('登録とトークンの本文は小さいものだけ（MAX_SMALL_BODY_BYTES を超えたら 413）', async () => {
    const t = setup()
    const big = 'x'.repeat(MAX_SMALL_BODY_BYTES + 10)
    expect((await t.call('POST', '/oauth/token', { form: { grant_type: 'refresh_token', refresh_token: big } })).status).toBe(413)
    expect((await t.call('POST', '/oauth/register', { body: { client_name: big, redirect_uris: [CB] } })).status).toBe(413)
  })
})
