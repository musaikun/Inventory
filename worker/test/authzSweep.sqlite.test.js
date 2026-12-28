/**
 * Worker の全経路の認可の異常系（SEC-04・G-SEC-4 の台帳 quality/authz-cases.json の read・write）。
 *
 * 経路ごとに「トークン無し」と「別の店のトークン」で叩き、401・403 で断る（DO・R2 にも届かない）ことを見る。
 * 鍵を持たずに呼べるのが仕様の経路（ログイン・招待・公開の結果など）は、それぞれの鍵の検査を見る。
 * 経路を足したら、ここに1行足す（scripts/health/ledgers.mjs が Worker の経路と台帳を突き合わせる）。
 * 実の SQLite（全 migration）へ worker.fetch を通す。DO・R2 は触ったら記録する偽物。
 */
import { describe, it, expect } from 'vitest'
import { createD1 } from './d1Harness.js'
import worker from '../src/index.js'

const A = 'SHOPAA', B = 'SHOPBB'
const UUID = '11111111-1111-4111-8111-111111111111'
const ST = 'st_0123456789abcdef', INV = 'inv_0123456789abcdef', IMG = '0123456789abcdef0123456789abcdef'

function setup() {
  const h = createD1()
  for (const c of [A, B]) { h.seedStore(c, { sessionId: c === A ? UUID : null }); h.sqlite.prepare("UPDATE stores SET pin_hash = 'x' WHERE shop_code = ?").run(c) }
  const tokB = h.seedToken(B)
  const touched = []
  const stubNs = (name) => ({
    idFromName: (n) => n,
    get: (id) => ({ fetch: async () => { touched.push(`${name}:${id}`); return new Response('{}', { status: 200 }) } }),
  })
  const IMAGES = new Proxy({}, { get: (_, k) => async () => { touched.push(`IMAGES.${String(k)}`); return null } })
  const env = { DB: h.db, ALLOWED_ORIGIN: 'https://app.test', ROOMS: stubNs('ROOMS'), FEED: stubNs('FEED'), IMAGES }
  return { h, env, tokB, touched }
}

const call = (env, method, path, token, body = {}) => worker.fetch(new Request(`https://w.test${path}`, {
  method,
  headers: { 'Content-Type': 'application/json', ...(token ? { Authorization: `Bearer ${token}` } : {}), 'CF-Connecting-IP': '203.0.113.9' },
  body: method === 'GET' ? undefined : JSON.stringify(body),
}), env, { waitUntil: () => {} })

// 店のデータの経路: トークン無し・別の店のトークンで断る
const S = `/store/${A}`
const DENY = [
  ['POST', '/store/*/feed/ticket', `${S}/feed/ticket`],
  ['GET', '/store/*/config', `${S}/config`],
  ['PUT', '/store/*/config', `${S}/config`],
  ['POST', '/store/*/config/patch', `${S}/config/patch`],
  ['GET', '/store/*/inventory', `${S}/inventory`],
  ['PUT', '/store/*/inventory', `${S}/inventory`],
  ['GET', '/store/*/history', `${S}/history`],
  ['POST', '/store/*/history', `${S}/history`],
  ['DELETE', '/store/*/history/*', `${S}/history/2026-08-09`],
  ['PUT', '/store/*/room', `${S}/room`],
  ['GET', '/store/*/orders', `${S}/orders`],
  ['POST', '/store/*/orders', `${S}/orders`],
  ['DELETE', '/store/*/orders/*', `${S}/orders/o1`],
  ['GET', '/store/*/movements', `${S}/movements`],
  ['POST', '/store/*/movements', `${S}/movements`],
  ['DELETE', '/store/*/movements/*', `${S}/movements/m1`],
  ['POST', '/store/*/push/subscribe', `${S}/push/subscribe`],
  ['DELETE', '/store/*/push/subscribe', `${S}/push/subscribe`],
  ['POST', '/store/*/presence', `${S}/presence`],
  ['GET', '/store/*/presence', `${S}/presence`],
  ['GET', '/store/*/staff/names', `${S}/staff/names`],
  ['GET', '/store/*/staff/*/activity', `${S}/staff/${ST}/activity`],
  ['PUT', '/store/*/owner-name', `${S}/owner-name`],
  ['PUT', '/store/*/store-name', `${S}/store-name`],
  ['GET', '/store/*/staff', `${S}/staff`],
  ['POST', '/store/*/staff/invites', `${S}/staff/invites`],
  ['DELETE', '/store/*/staff/invites/*', `${S}/staff/invites/${INV}`],
  ['POST', '/store/*/staff/*/*', `${S}/staff/${ST}/stop`],
  ['PUT', '/store/*/push/prefs', `${S}/push/prefs`],
  ['POST', '/store/*/push/test', `${S}/push/test`],
  ['POST', '/store/*/images', `${S}/images`],
  ['DELETE', '/store/*/images/*', `${S}/images/${IMG}`],
  ['GET', '/store/*/sessions', `${S}/sessions`],
  ['POST', '/store/*/sessions', `${S}/sessions`],
  ['GET', '/store/*/changes', `${S}/changes`],
  ['GET', '/store/*/ledger', `${S}/ledger`],
  ['GET', '/store/*/ledger/*/rows', `${S}/ledger/1/rows`],
  ['GET', '/store/*/export', `${S}/export`],
  ['GET', '/store/*/tasks', `${S}/tasks`],
  ['POST', '/store/*/tasks', `${S}/tasks`],
  ['GET', '/store/*/reminders', `${S}/reminders`],
  ['POST', '/store/*/reminders', `${S}/reminders`],
  ['GET', '/store/*/tasks/*/files', `${S}/tasks/t1/files`],
  ['GET', '/store/*/tasks/*/notes', `${S}/tasks/t1/notes`],
  ['POST', '/store/*/tasks/*/files', `${S}/tasks/t1/files`],
  ['POST', '/store/*/tasks/*/notes', `${S}/tasks/t1/notes`],
  ['POST', '/store/*/tasks/*/mark', `${S}/tasks/t1/mark`],
  ['GET', '/store/*/checklists', `${S}/checklists`],
  ['POST', '/store/*/checklists', `${S}/checklists`],
  ['POST', '/store/*/checklists/closed', `${S}/checklists/closed`],
  ['POST', '/store/*/checklists/*/runs/*/mark', `${S}/checklists/c1/runs/2026-08-09/mark`],
  ['GET', '/store/*/templates', `${S}/templates`],
  ['POST', '/store/*/templates', `${S}/templates`],
  ['GET', '/store/*/sessions/discarded', `${S}/sessions/discarded`],
  ['POST', '/store/*/sessions/purge-unfinished', `${S}/sessions/purge-unfinished`],
  ['POST', '/store/*/sessions/*/restore', `${S}/sessions/${UUID}/restore`],
  ['PUT', '/store/*/sessions/*', `${S}/sessions/${UUID}`],
  ['DELETE', '/store/*/sessions/*', `${S}/sessions/${UUID}`],
  ['GET', '/store/*/sessions/*/lines', `${S}/sessions/${UUID}/lines`],
  ['POST', '/store/*/imports/*/sessions', `${S}/imports/b1/sessions`],
  ['DELETE', '/store/*/imports/*', `${S}/imports/b1`],
  ['POST', '/store/*/sessions/*/complete', `${S}/sessions/${UUID}/complete`],
  ['POST', '/store/*/sessions/*/reopen', `${S}/sessions/${UUID}/reopen`],
  ['POST', '/store/*/sessions/*/audit', `${S}/sessions/${UUID}/audit`],
  ['GET', '/store/*/sessions/*/audit', `${S}/sessions/${UUID}/audit`],
  ['GET', '/store/*/ai-keys', `${S}/ai-keys`],
  ['POST', '/store/*/ai-keys', `${S}/ai-keys`],
  ['POST', '/store/*/ai-keys/*/revoke', `${S}/ai-keys/aik_0000000000000001/revoke`],
  ['POST', '/store/*/ai-keys/*/scopes', `${S}/ai-keys/aik_0000000000000001/scopes`],
  ['GET', '/store/*/ai-connect/*', `${S}/ai-connect/oar_0123456789abcdef0123456789abcdef`],
  ['POST', '/store/*/ai-connect/*', `${S}/ai-connect/oar_0123456789abcdef0123456789abcdef`],
]
// 自分のアカウントの経路（店の ID を受けない）: トークン無しで断る。運用の経路は鍵 X-Ops-Key
const SELF = [
  ['GET', '/auth/me', '/auth/me'],
  ['POST', '/auth/pin', '/auth/pin', { currentPin: '0000', newPin: '1234' }],
  ['DELETE', '/auth/account', '/auth/account', { requestId: UUID, pin: '0000', confirmation: A }],
  ['GET', '/ops/errors', '/ops/errors'],
  ['POST', '/mcp', '/mcp', { jsonrpc: '2.0', id: 1, method: 'tools/list' }],   // AI 用の鍵（pak_）だけで入る。ログインのトークンでも断る
]

describe('店のデータ・ログインの経路は、トークン無し・別の店のトークンを断る', () => {
  it.each(DENY)('%s %s は鍵が無ければ断る', async (method, _shape, path) => {
    const { env, tokB, touched } = setup()
    for (const token of [null, tokB]) {
      const res = await call(env, method, path, token)
      expect([401, 403], `${method} ${path} token=${token ? '別の店' : '無し'}`).toContain(res.status)
    }
    expect(touched).toEqual([])
  })
  it.each(SELF)('%s %s は鍵が無ければ断る', async (method, _shape, path, body) => {
    const { env, touched } = setup()
    const res = await call({ ...env, OPS_READ_KEY: 'k' }, method, path, null, body)
    expect(res.status, `${method} ${path}`).toBe(401)
    expect(touched).toEqual([])
  })
})

// 鍵を持たずに呼べるのが仕様の経路。それぞれの鍵（招待・PIN・結果の ID・推測できない画像の ID）を見る
const OPEN = [
  ['POST', '/errors', '画面のエラーの報告（ログイン前も送る）。中身は伏せて残すだけ', '/errors', (r) => r.status < 500],
  ['GET', '/auth/register', '新規登録の受付中か（open だけ）', '/auth/register', async (r) => Object.keys(await r.json()).join() === 'open'],
  ['POST', '/auth/register', '新規登録（入力が足りなければ断る）', '/auth/register', (r) => r.status === 400],
  ['POST', '/auth/login', 'ログイン（PIN が合わなければ断る）', '/auth/login', (r) => [400, 401].includes(r.status)],
  ['POST', '/auth/staff-login', 'スタッフのログイン（合わなければ断る）', '/auth/staff-login', (r) => [400, 401].includes(r.status)],
  ['GET', '/staff/invite', '招待の中身（招待の鍵が無ければ断る）', '/staff/invite', (r) => r.status >= 400 && r.status < 500],
  ['GET', '/staff/pending', '承認待ちの状態（鍵が無ければ断る）', '/staff/pending', (r) => r.status >= 400 && r.status < 500],
  ['POST', '/staff/join', '招待で参加（招待の鍵が無ければ断る）', '/staff/join', (r) => r.status >= 400 && r.status < 500],
  ['POST', '/auth/logout', 'ログアウト（自分のトークンを消すだけ）', '/auth/logout', (r) => r.status < 500],
  ['GET', '/store/*', '店があるか・契約の種類だけ（名前・在庫を返さない）', S, async (r) => Object.keys(await r.json()).every((k) => ['shopCode', 'activeRoom', 'createdAt', 'plan', 'inTrial', 'trialEndsAt', 'isPro'].includes(k))],
  ['GET', '/api/push/vapid-key', '通知の公開鍵', '/api/push/vapid-key', (r) => r.status < 500],
  ['GET', '/health', '死活', '/health', (r) => r.status === 200],
  ['GET', '/img/*/*/*', '画像は推測できない ID が鍵（無い ID は 404）', `/img/${A}/${IMG}/t`, (r) => r.status === 404],
  ['GET', '/room/*/result', '完了の結果は棚卸の ID が鍵（無ければ断る）', `/room/${A}/result`, (r) => r.status >= 400 && r.status < 500],
  ['GET', '/.well-known/oauth-protected-resource', 'AI の「つなぐ」の設定（店のデータを持たない）', '/.well-known/oauth-protected-resource', async (r) => Object.keys(await r.json()).every((k) => ['resource', 'authorization_servers', 'scopes_supported', 'bearer_methods_supported', 'resource_name'].includes(k))],
  ['GET', '/.well-known/oauth-protected-resource/mcp', 'AI の「つなぐ」の設定（同じもの）', '/.well-known/oauth-protected-resource/mcp', (r) => r.status === 200],
  ['GET', '/.well-known/oauth-authorization-server', '認可サーバーの設定（店のデータを持たない）', '/.well-known/oauth-authorization-server', (r) => r.status === 200],
  ['GET', '/.well-known/openai-apps-challenge', 'ChatGPT のドメインの確かめ（秘密を入れるまで 404。店のデータを持たない）', '/.well-known/openai-apps-challenge', (r) => r.status === 404],
  ['POST', '/oauth/register', 'AI のアプリの登録（戻り先が無ければ断る）', '/oauth/register', (r) => r.status === 400],
  ['GET', '/oauth/authorize', '許可の入口（登録したアプリと戻り先が無ければ断る。許可はアプリで管理者が押す）', '/oauth/authorize', (r) => r.status === 400],
  ['POST', '/oauth/token', 'トークン（code か refresh_token が無ければ断る）', '/oauth/token', (r) => r.status === 400],
  ['POST', '/oauth/revoke', 'トークンを返す（token が無ければ断る）', '/oauth/revoke', (r) => r.status === 400],
]

describe('鍵を持たずに呼べる経路は、その経路の鍵で守る', () => {
  it.each(OPEN)('%s %s は公開（%s）', async (method, _shape, _why, path, ok) => {
    const { env, touched } = setup()
    const res = await call(env, method, path, null)
    expect(await ok(res), `${method} ${path} → ${res.status}`).toBe(true)
    expect(touched.filter((t) => !t.startsWith('IMAGES.get'))).toEqual([])
  })
})

// 店の ID が URL にあるが鍵を持たない経路: 別の店の ID に付け替えても、元の店のものは出ない
describe('店の境界', () => {
  it('写真: 店 A の写真は、店 B の URL では読めない', async () => {
    const { env } = setup()
    const objs = new Map([[`${A}/${IMG}_t`, { body: 'jpeg', httpMetadata: { contentType: 'image/jpeg' } }]])
    env.IMAGES = { get: async (k) => objs.get(k) ?? null }
    expect((await call(env, 'GET', `/img/${A}/${IMG}/t`, null)).status).toBe(200)
    expect((await call(env, 'GET', `/img/${B}/${IMG}/t`, null)).status).toBe(404)
  })

  it('完了の結果: 店 A の棚卸の ID は、店 B の URL では読めない', async () => {
    const { h, env } = setup()
    const snap = { sessionId: UUID, savedAt: new Date().toISOString(), date: new Date().toISOString().slice(0, 10), inventory: {} }
    h.sqlite.prepare('INSERT INTO store_history (shop_code, session_id, snapshot_date, snapshot_json) VALUES (?, ?, ?, ?)').run(A, UUID, snap.date, JSON.stringify(snap))
    expect((await call(env, 'GET', `/room/${A}/result?s=${UUID}`, null)).status).toBe(200)
    expect((await call(env, 'GET', `/room/${B}/result?s=${UUID}`, null)).status).toBe(404)
  })
})

