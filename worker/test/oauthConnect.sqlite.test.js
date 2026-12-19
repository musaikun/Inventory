// 無才君の「MCP かんたん接続チェックリスト」（docs/mcp-connect-checklist.md）の P0 を、実の SQLite と実の経路で確かめる:
// つなぐと全部の道具を許す（User 2026-12-15・P0 の「求めた以上を渡さない」を持ち主の判断で改めた）・足りない許可は 403 で伝える・版の交渉と見出し・CIMD・トークンの取り消し・リフレッシュの使い回し
import { describe, it, expect, vi, afterEach } from 'vitest'
import { createHash } from 'node:crypto'
import { createD1 } from './d1Harness.js'
import worker from '../src/index.js'
import { isCimdClientId, OAUTH_REFRESH_REUSE_GRACE_MS } from '../src/oauth.js'
import { checkCimdDocument, CIMD_MAX_BYTES } from '../src/oauthCimd.js'
import { MCP_PROTOCOL_VERSIONS } from '../src/mcpServer.js'
import { AI_SCOPES } from '../src/aiScopes.js'

const A = 'SHOPAA'
const ORIGIN = 'https://w.test'
const CB = 'https://claude.ai/api/mcp/auth_callback'
const CIMD = 'https://muse.example/oauth/client.json'
const ns = { idFromName: (n) => n, get: () => ({ fetch: async () => new Response('{}') }) }
const verifier = 'v'.repeat(50)
const challenge = createHash('sha256').update(verifier).digest('base64url')

afterEach(() => { vi.unstubAllGlobals() })

function setup() {
  const h = createD1()
  h.seedStore(A)
  const owner = h.seedToken(A)
  const env = { DB: h.db, ALLOWED_ORIGIN: 'https://app.test', ROOMS: ns, FEED: ns, IMAGES: { get: async () => null } }
  const call = (method, path, { token, body, form, headers = {} } = {}) => worker.fetch(new Request(`${ORIGIN}${path}`, {
    method,
    headers: {
      'Content-Type': form ? 'application/x-www-form-urlencoded' : 'application/json', 'CF-Connecting-IP': '203.0.113.9',
      ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers,
    },
    body: form ? new URLSearchParams(form).toString() : body === undefined ? undefined : JSON.stringify(body),
    redirect: 'manual',
  }), env, { waitUntil: () => {} })
  const register = async () => (await call('POST', '/oauth/register', { body: { client_name: 'Claude', redirect_uris: [CB] } })).json()
  const authorize = (clientId, extra = {}) => call('GET', `/oauth/authorize?${new URLSearchParams({
    response_type: 'code', client_id: clientId, redirect_uri: CB, code_challenge: challenge, code_challenge_method: 'S256', state: 's', ...extra,
  })}`)
  const reqId = (res) => new URL(res.headers.get('Location')).searchParams.get('ai-connect')
  /** 許可して code をトークンに換える。ask は AI が求める scope（undefined は送らない）、pick は昔の画面が送っていた印（今は見ない） */
  const connect = async ({ ask, pick, clientId } = {}) => {
    const cid = clientId ?? (await register()).client_id
    const id = reqId(await authorize(cid, ask === undefined ? {} : { scope: ask }))
    const { redirect } = await (await call('POST', `/store/${A}/ai-connect/${id}`, { token: owner, body: { allow: true, scopes: pick } })).json()
    const code = new URL(redirect).searchParams.get('code')
    const tok = await (await call('POST', '/oauth/token', { form: { grant_type: 'authorization_code', code, redirect_uri: CB, client_id: cid, code_verifier: verifier } })).json()
    return { cid, tok }
  }
  let seq = 0
  const rpc = async (tok, method, params, headers = {}) => {
    const res = await call('POST', '/mcp', { token: tok, headers, body: { jsonrpc: '2.0', id: ++seq, method, ...(params ? { params } : {}) } })
    return { status: res.status, headers: res.headers, body: await res.json() }
  }
  return { h, owner, call, register, authorize, reqId, connect, rpc }
}

const cimdFetch = (doc, status = 200) => vi.fn(async () => new Response(JSON.stringify(doc), { status, headers: { 'Content-Type': 'application/json' } }))

describe('許可の範囲（つなぐと全部・狭めるのはあとから）', () => {
  // User 2026-12-15「MCP接続する時点で、すべての権限はONにして選択させない、これは管理者かオーナーがやる想定だから」
  const narrow = (t, scopes) => t.call('POST', `/store/${A}/ai-keys/${t.h.rows('SELECT id FROM ai_keys WHERE revoked_at IS NULL')[0].id}/scopes`, { token: t.owner, body: { scopes } })

  it('AI が read だけ求めても、画面が印を送っても、渡すのは全部の道具', async () => {
    const t = setup()
    const { tok } = await t.connect({ ask: 'read', pick: ['money'] })
    expect(tok.scope).toBe(AI_SCOPES.join(' '))
    expect((await t.rpc(tok.access_token, 'tools/call', { name: 'add_task', arguments: { text: 'x' } })).status).toBe(200)
    expect(JSON.parse(t.h.rows('SELECT scopes_json FROM ai_keys')[0].scopes_json)).toEqual([...AI_SCOPES])
  })

  it('scope を送らない AI・印の無い画面でも全部', async () => {
    const t = setup()
    expect((await t.connect({ pick: [] })).tok.scope).toBe(AI_SCOPES.join(' '))
    expect((await t.connect({})).tok.scope).toBe(AI_SCOPES.join(' '))
  })

  it('狭めた道具を呼ぶと 403 と insufficient_scope（今の許可と足りないもの）で伝える', async () => {
    const t = setup()
    const { tok } = await t.connect({ ask: 'read' })
    await narrow(t, ['read'])
    const res = await t.rpc(tok.access_token, 'tools/call', { name: 'add_task', arguments: { title: 'x' } })
    expect(res.status).toBe(403)
    expect(res.headers.get('WWW-Authenticate')).toBe(`Bearer error="insufficient_scope", scope="read tasks.add", resource_metadata="${ORIGIN}/.well-known/oauth-protected-resource"`)
    expect(res.body.error).toMatchObject({ code: -32003, data: { requiredScope: 'tasks.add' } })
    expect(res.body.error.data.next).toContain('つなぎ直')
    // 無い道具は今までどおり（403 にしない）
    expect((await t.rpc(tok.access_token, 'tools/call', { name: 'no_such_tool' })).status).toBe(200)
  })
})

describe('版の交渉と MCP-Protocol-Version', () => {
  it('2025-11-25・2025-06-18・2025-03-26 はその版で、知らない版は一番新しい版で返す', async () => {
    const t = setup()
    const { tok } = await t.connect({ ask: 'read' })
    for (const v of ['2025-11-25', '2025-06-18', '2025-03-26']) {
      const res = await t.rpc(tok.access_token, 'initialize', { protocolVersion: v, capabilities: {}, clientInfo: { name: 'x', version: '1' } })
      expect(res.status).toBe(200)
      expect(res.body.result.protocolVersion).toBe(v)
    }
    expect((await t.rpc(tok.access_token, 'initialize', { protocolVersion: '2099-01-01' })).body.result.protocolVersion).toBe(MCP_PROTOCOL_VERSIONS[0])
  })

  it('見出しの版が知っている版なら通し、知らない版なら 400 と受ける版を返す', async () => {
    const t = setup()
    const { tok } = await t.connect({ ask: 'read' })
    expect((await t.rpc(tok.access_token, 'tools/list', null, { 'MCP-Protocol-Version': '2025-11-25' })).status).toBe(200)
    const bad = await t.rpc(tok.access_token, 'tools/list', null, { 'MCP-Protocol-Version': '1999-01-01' })
    expect(bad.status).toBe(400)
    expect(bad.body.error.data.supported).toEqual([...MCP_PROTOCOL_VERSIONS])
  })
})

describe('CIMD（URL のクライアント ID）', () => {
  it('設定に CIMD と取り消しの場所を出す', async () => {
    const as = await (await setup().call('GET', '/.well-known/oauth-authorization-server')).json()
    expect(as).toMatchObject({ client_id_metadata_document_supported: true, revocation_endpoint: `${ORIGIN}/oauth/revoke` })
  })

  it('URL の説明を取り寄せて確かめ、登録なしで許可からトークンまで通る', async () => {
    const t = setup()
    const f = cimdFetch({ client_id: CIMD, client_name: 'Muse', redirect_uris: [CB] })
    vi.stubGlobal('fetch', f)
    const res = await t.authorize(CIMD, { scope: 'read' })
    expect(res.status).toBe(302)
    expect(f).toHaveBeenCalledWith(CIMD, expect.objectContaining({ redirect: 'manual' }))
    const view = await (await t.call('GET', `/store/${A}/ai-connect/${t.reqId(res)}`, { token: t.owner })).json()
    expect(view.clientName).toBe('Muse')
    const { tok } = await t.connect({ ask: 'read', clientId: CIMD })
    expect(tok.access_token).toMatch(/^pat_/)
    expect((await t.rpc(tok.access_token, 'tools/list')).status).toBe(200)
  })

  it('中の client_id が違う・戻り先が違う・読めない・大きすぎるときは 400 で止め、戻り先へ送らない', async () => {
    const t = setup()
    for (const f of [
      cimdFetch({ client_id: 'https://other.example/c.json', redirect_uris: [CB] }),
      cimdFetch({ client_id: CIMD, redirect_uris: ['http://evil.example/cb'] }),
      cimdFetch({ client_id: CIMD, redirect_uris: [CB] }, 404),
      vi.fn(async () => { throw new Error('timeout') }),
      vi.fn(async () => new Response('x'.repeat(CIMD_MAX_BYTES + 1))),
    ]) {
      vi.stubGlobal('fetch', f)
      const res = await t.authorize(CIMD)
      expect(res.status).toBe(400)
      expect(res.headers.get('Location')).toBeNull()
    }
    // 戻り先が説明に無い
    vi.stubGlobal('fetch', cimdFetch({ client_id: CIMD, redirect_uris: ['https://muse.example/cb'] }))
    expect((await t.authorize(CIMD)).status).toBe(400)
  })

  it('ChatGPT の説明（古い形の好みは private_key_jwt、一覧に none）も受け、none（秘密なし・PKCE）でトークンまで通る', async () => {
    // 2026-12-15 足し直すと「only token_endpoint_auth_method "none" is supported」で止まった。形は ChatGPT の説明に合わせる
    const t = setup()
    const chatgpt = {
      client_id: CIMD, client_name: 'ChatGPT', client_uri: 'https://chatgpt.com/', redirect_uris: [CB],
      grant_types: ['authorization_code', 'refresh_token'], response_types: ['code'],
      token_endpoint_auth_method: 'private_key_jwt', token_endpoint_auth_methods_supported: ['none', 'private_key_jwt'],
      token_endpoint_auth_signing_alg: 'RS256', jwks_uri: 'https://chatgpt.com/oauth/jwks.json',
    }
    expect(checkCimdDocument(CIMD, chatgpt)).toEqual({ name: 'ChatGPT', uris: [CB] })
    vi.stubGlobal('fetch', cimdFetch(chatgpt))
    const { tok } = await t.connect({ ask: 'read', clientId: CIMD })
    expect(tok.access_token).toMatch(/^pat_/)
    // 秘密の形しか選べないアプリは受けない
    expect(checkCimdDocument(CIMD, { ...chatgpt, token_endpoint_auth_methods_supported: ['private_key_jwt'] })).toHaveProperty('reason')
    expect(checkCimdDocument(CIMD, { ...chatgpt, token_endpoint_auth_methods_supported: 'none' })).toHaveProperty('reason')
  })

  it('URL の形: https で道を持つものだけ（IP の直書き・手元・# は受けない）', () => {
    expect(isCimdClientId(CIMD)).toBe(true)
    for (const bad of ['https://muse.example', 'https://muse.example/', 'http://muse.example/c.json', 'https://127.0.0.1/c.json',
      'https://[::1]/c.json', 'https://localhost/c.json', 'https://muse.example/c.json#x', 'https://u:p@muse.example/c.json', 'https://muse.example:8443/c.json']) {
      expect(isCimdClientId(bad), bad).toBe(false)
    }
    expect(checkCimdDocument(CIMD, { client_id: CIMD, redirect_uris: [CB], token_endpoint_auth_method: 'client_secret_basic' })).toHaveProperty('reason')
    expect(checkCimdDocument(CIMD, { client_id: CIMD, redirect_uris: [CB] })).toEqual({ name: 'muse.example', uris: [CB] })
  })
})

describe('トークンの取り消しと使い回し', () => {
  it('/oauth/revoke にリフレッシュトークンを返すと接続ごと止まる。ほかのアプリの名前では止まらない', async () => {
    const t = setup()
    const { cid, tok } = await t.connect({ ask: 'read' })
    expect((await t.call('POST', '/oauth/revoke', { form: { token: tok.refresh_token, client_id: 'pcl_' + '0'.repeat(32) } })).status).toBe(200)
    expect((await t.rpc(tok.access_token, 'tools/list')).status).toBe(200)
    expect((await t.call('POST', '/oauth/revoke', { form: { token: tok.refresh_token, client_id: cid } })).status).toBe(200)
    expect((await t.rpc(tok.access_token, 'tools/list')).status).toBe(401)
    expect(await t.h.db.prepare('SELECT revoked_at FROM ai_keys').first()).toHaveProperty('revoked_at', expect.any(String))
    expect((await t.call('POST', '/oauth/revoke', { form: { token: 'pat_unknown', client_id: cid } })).status).toBe(200)
  })

  it('アクセストークンを返すとその1つだけ止まる', async () => {
    const t = setup()
    const { cid, tok } = await t.connect({ ask: 'read' })
    await t.call('POST', '/oauth/revoke', { form: { token: tok.access_token, client_id: cid } })
    expect((await t.rpc(tok.access_token, 'tools/list')).status).toBe(401)
    const again = await (await t.call('POST', '/oauth/token', { form: { grant_type: 'refresh_token', refresh_token: tok.refresh_token, client_id: cid } })).json()
    expect(again.access_token).toMatch(/^pat_/)
  })

  it('使い終えたリフレッシュトークンが猶予の後にまた来たら接続を止める。猶予の中なら止めない', async () => {
    const t = setup()
    const { cid, tok } = await t.connect({ ask: 'read' })
    const refresh = (rt) => t.call('POST', '/oauth/token', { form: { grant_type: 'refresh_token', refresh_token: rt, client_id: cid } })
    const next = await (await refresh(tok.refresh_token)).json()
    expect((await refresh(tok.refresh_token)).status).toBe(400)   // すぐ（猶予の中）
    expect((await t.rpc(next.access_token, 'tools/list')).status).toBe(200)
    const old = new Date(Date.now() - OAUTH_REFRESH_REUSE_GRACE_MS - 1000).toISOString()
    await t.h.db.prepare("UPDATE oauth_tokens SET revoked_at = ? WHERE kind = 'refresh' AND revoked_at IS NOT NULL").bind(old).run()
    expect((await refresh(tok.refresh_token)).status).toBe(400)
    expect((await t.rpc(next.access_token, 'tools/list')).status).toBe(401)
  })

  it('トークンの resource が別の入口なら invalid_target', async () => {
    const t = setup()
    const { cid, tok } = await t.connect({ ask: 'read' })
    const res = await t.call('POST', '/oauth/token', { form: { grant_type: 'refresh_token', refresh_token: tok.refresh_token, client_id: cid, resource: 'https://other.test/mcp' } })
    expect((await res.json()).error).toBe('invalid_target')
  })
})

describe('あとから許可を変える（POST /store/:code/ai-keys/:id/scopes）', () => {
  const keyId = (t) => t.h.rows('SELECT id FROM ai_keys WHERE revoked_at IS NULL')[0].id
  const setScopes = (t, id, scopes, token = t.owner) => t.call('POST', `/store/${A}/ai-keys/${id}/scopes`, { token, body: { scopes } })
  // 一覧は許可で変わらない（全部見える）ので、使えるかは呼んで見る。空の引数なら許可があれば入力の誤り（200）、無ければ 403
  const allowed = async (t, tok, name) => (await t.rpc(tok, 'tools/call', { name, arguments: {} })).status !== 403

  it('狭めると今のアクセストークンにすぐ効き、リフレッシュで取り直しても狭いまま。記録帳に変えた人が残る', async () => {
    const t = setup()
    const { cid, tok } = await t.connect({})
    expect(await allowed(t, tok.access_token, 'add_task')).toBe(true)
    const res = await setScopes(t, keyId(t), ['read', 'money'])
    expect(await res.json()).toEqual({ ok: true, scopes: ['read', 'money'], changed: true })
    expect(await allowed(t, tok.access_token, 'add_task')).toBe(false)
    expect((await t.rpc(tok.access_token, 'tools/call', { name: 'add_task', arguments: { text: 'x' } })).status).toBe(403)
    const again = await (await t.call('POST', '/oauth/token', { form: { grant_type: 'refresh_token', refresh_token: tok.refresh_token, client_id: cid } })).json()
    expect(again.scope).toBe('read money')
    const log = t.h.rows("SELECT actor_id, target, action, changes_json FROM change_log WHERE target = 'ai_key'")
    expect(log).toHaveLength(1)
    expect(log[0]).toMatchObject({ actor_id: 'owner', action: 'scopes' })
    expect(JSON.parse(log[0].changes_json)).toEqual({ _name: 'Claude', scopes: [[...AI_SCOPES], ['read', 'money']] })
  })

  it('広げるのはつなぎ直しなしでそのまま効く。同じなら書かず記録も足さない。read は外せない', async () => {
    const t = setup()
    const { tok } = await t.connect({ ask: 'read' })
    await setScopes(t, keyId(t), ['read'])
    expect(await allowed(t, tok.access_token, 'record_stock_in')).toBe(false)
    await setScopes(t, keyId(t), ['stock.in'])
    expect(await allowed(t, tok.access_token, 'record_stock_in')).toBe(true)   // 同じトークン・同じ道具の一覧のまま使える
    expect(await (await setScopes(t, keyId(t), ['read', 'stock.in'])).json()).toMatchObject({ changed: false })
    expect(t.h.rows("SELECT seq FROM change_log WHERE target = 'ai_key'")).toHaveLength(2)
  })

  it('管理者だけ・自分の店だけ。並びでない・知らない・外した接続は断る。記録はスタッフの一覧に出ない', async () => {
    const t = setup()
    const { cid, tok } = await t.connect({ ask: 'read' })
    const id = keyId(t)
    expect((await setScopes(t, id, ['read'], null)).status).toBe(401)
    t.h.sqlite.prepare("INSERT INTO staff (id, shop_code, name, role, status, created_at, updated_at) VALUES ('st_0123456789abcdef', ?, '佐藤', 'staff', 'active', '2026-12-01', '2026-12-01')").run(A)
    t.h.sqlite.prepare('INSERT INTO auth_tokens (token, shop_code, staff_id, expires_at, created_at) VALUES (?, ?, ?, ?, ?)')
      .run('tok_staff', A, 'st_0123456789abcdef', new Date(Date.now() + 86400_000).toISOString(), new Date().toISOString())
    expect((await setScopes(t, id, ['read', 'tasks.add'], 'tok_staff')).status).toBe(403)
    t.h.seedStore('SHOPBB')
    expect((await setScopes(t, id, ['read'], t.h.seedToken('SHOPBB'))).status).toBe(401)
    expect((await setScopes(t, id, 'tasks.add')).status).toBe(400)
    expect((await setScopes(t, 'aik_0000000000000000', ['read'])).status).toBe(404)
    await setScopes(t, id, ['read', 'tasks.add'])
    const staffView = await (await t.call('GET', `/store/${A}/changes`, { token: 'tok_staff' })).json()
    expect(staffView.changes.some(c => c.target === 'ai_key')).toBe(false)
    await t.call('POST', '/oauth/revoke', { form: { token: tok.refresh_token, client_id: cid } })
    expect((await setScopes(t, id, ['read'])).status).toBe(409)
  })
})
