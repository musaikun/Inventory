/**
 * Worker の経路と docs/api-design.md の表の照合（SDD-02）: 経路が表にある・メソッドが同じ・認可（Bearer・鍵を見るか）が同じ。
 * 書いたことを読むのではなく、実の Worker に聞く: 店のオーナーのトークンで各メソッドを叩き、経路が無い（404 `no_route`）かで
 * 受けるメソッドを、トークン（と運用の鍵 X-Ops-Key）無しで 401・403 になり、あればならないかで認可を決める（ログインは本文が違えばどちらも 401）。役割ごとの権限は authzSweep（SEC-04）が見る。
 * scripts/health/ledgers.mjs が同じ経路の一覧と、この名前でテストの結果を読む。
 */
import { describe, it, expect, beforeAll } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createD1 } from './d1Harness.js'
import worker from '../src/index.js'
import { _hashPin, tokenHash } from '../src/credentials.js'
import { workerRouteList, parseApiDocTable, docAuthClass } from '../../scripts/check-api-contract.mjs'
import { workerRouteSource } from '../../scripts/sourceFiles.mjs'

const A = 'SHOPAA'
const UUID = '11111111-1111-4111-8111-111111111111'
// 入口は wrangler.toml の main から探し、入口が読む経路の表（*Routes）も読む（.ts へ改名・分割しても数え落とさない。TS-001 段階0a・REF-001）
const REPO = fileURLToPath(new URL('../../', import.meta.url))
const ROUTES = workerRouteList(workerRouteSource(REPO))
const DOC = parseApiDocTable(readFileSync(new URL('../../docs/api-design.md', import.meta.url), 'utf8'))
const METHODS = ['GET', 'POST', 'PUT', 'DELETE']
const PIN = '000000'
let pinHash
beforeAll(async () => { pinHash = await _hashPin(PIN) })
// 本人の確かめ直しを本文で求める経路は、正しい本文で叩く（違う本文だとトークンがあっても 401 で、見分けられない）
const BODY = {
  'POST /auth/pin': { currentPin: PIN, newPin: '284713' },
  'DELETE /auth/account': { requestId: '22222222-2222-4222-8222-222222222222', pin: PIN, confirmation: A },
}

// 形の * を、ルーターの正規表現に合う値で埋める（前の段の名前で決める）
const FILL = {
  store: A, room: A, history: '2026-08-09', orders: 'o1', movements: 'm1', staff: 'st_0123456789abcdef', invites: 'inv_0123456789abcdef',
  images: '0123456789abcdef0123456789abcdef', ledger: '1', tasks: 't1', checklists: 'c1', runs: '2026-08-09', sessions: UUID, imports: 'b1',
  'ai-keys': 'aik_0000000000000001',
  'ai-connect': 'oar_0123456789abcdef0123456789abcdef',
}
export function samplePath(shape) {
  if (shape === '/img/*/*/*') return `/img/${A}/${FILL.images}/t`
  const segs = shape.split('/')
  return segs.map((s, i) => (s !== '*' ? s : segs[i - 1] === '*' || FILL[segs[i - 1]] === undefined ? 'stop' : FILL[segs[i - 1]])).join('/')
}

async function probe(method, path, withToken, shape) {
  const h = createD1()
  h.seedStore(A, { sessionId: UUID })
  h.sqlite.prepare('UPDATE stores SET pin_hash = ? WHERE shop_code = ?').run(pinHash, A)
  // MCP の入口（/mcp）はログインのトークンを通さず、AI 用の鍵（pak_…・migration 0054）で入る
  const tok = shape === '/mcp' ? 'pak_0123456789abcdef' : h.seedToken(A)
  if (shape === '/mcp') {
    h.sqlite.prepare("INSERT INTO ai_keys (id, shop_code, name, key_hash, scopes_json, created_at) VALUES ('aik_0000000000000001', ?, 'AI', ?, '[\"read\"]', ?)")
      .run(A, await tokenHash(tok), new Date().toISOString())
  }
  const ns = { idFromName: (n) => n, get: () => ({ fetch: async () => new Response('{}') }) }
  const env = { DB: h.db, ALLOWED_ORIGIN: 'https://app.test', ROOMS: ns, FEED: ns, IMAGES: { get: async () => null, put: async () => null, delete: async () => null }, OPS_READ_KEY: 'k' }
  return worker.fetch(new Request(`https://w.test${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.9', ...(withToken ? { Authorization: `Bearer ${tok}`, 'X-Ops-Key': 'k' } : {}) },
    body: method === 'GET' ? undefined : JSON.stringify(BODY[`${method} ${shape}`] ?? {}),
  }), env, { waitUntil: () => {} })
}
const isNoRoute = async (res) => res.status === 404 && (await res.clone().json().catch(() => ({}))).code === 'no_route'

describe('Worker の経路と api-design.md', () => {
  it('経路と表が読めている', () => { expect(ROUTES.length).toBeGreaterThan(60); expect(DOC.size).toBeGreaterThan(60) })

  it.each(ROUTES)('%s は api-design.md とメソッド・認可が合う', async (shape) => {
    const path = samplePath(shape)
    const served = []
    const withTok = {}
    for (const m of METHODS) {
      const res = await probe(m, path, true, shape)
      if (!(await isNoRoute(res))) { served.push(m); withTok[m] = res.status }
    }
    expect(served, `${shape} の受けるメソッド`).toEqual(METHODS.filter((m) => DOC.has(`${m} ${shape}`)))
    for (const m of served) {
      const denied = (st) => st === 401 || st === 403
      const got = denied((await probe(m, path, false, shape)).status) && !denied(withTok[m]) ? 'auth' : 'open'
      expect(got, `${m} ${shape} の認可（表: ${DOC.get(`${m} ${shape}`)}）`).toBe(docAuthClass(DOC.get(`${m} ${shape}`)))
    }
  })
})
