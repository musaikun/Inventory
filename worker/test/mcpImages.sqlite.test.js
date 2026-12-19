// MCP の品目の画像（set_item_images・imageFetch.ts・docs/mcp-server.md）。実の SQLite（全 migration）と実の Worker の経路で確かめる:
// URL の守り（https・IP や内向きの名前を受けない・転送先も確かめる）・中身で形式を見る・items.image の鍵だけ・
// 画像がある品目は replace のときだけ差し替える・使わなかったファイルは消す・変更の記録・1時間の上限・一覧用が無ければ大きい方を返す
import { describe, it, expect, vi, afterEach } from 'vitest'
import { createD1 } from './d1Harness.js'
import worker from '../src/index.js'
import { checkImageUrl, fetchImage } from '../src/imageFetch.js'
import { AI_IMAGES_PER_HOUR } from '../src/constants.js'

const A = 'SHOPAA'
const ns = { idFromName: (n) => n, get: () => ({ fetch: async () => new Response('{}') }) }
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4])
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0, 0, 0, 0, 0x57, 0x45, 0x42, 0x50, 9])
const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
const BASE = { order: ['キャベツ', '玉ねぎ', '豚バラ'], images: { 豚バラ: `${A}/oldimage00000000000000000000000` } }

afterEach(() => { vi.unstubAllGlobals() })

/** URL ごとの答え（Response を作る関数）で fetch を差し替える */
const stubFetch = (map) => {
  const f = vi.fn(async (url) => {
    const make = map[url]
    if (!make) throw new Error('no route')
    return make()
  })
  vi.stubGlobal('fetch', f)
  return f
}
const img = (bytes) => () => new Response(bytes, { status: 200 })

function setup() {
  const h = createD1()
  h.seedStore(A)
  const owner = h.seedToken(A)
  const objects = new Map()
  const IMAGES = {
    get: async (k) => (objects.has(k) ? { body: objects.get(k).bytes, httpMetadata: { contentType: objects.get(k).type } } : null),
    put: async (k, bytes, o) => { objects.set(k, { bytes, type: o?.httpMetadata?.contentType }) },
    delete: async (keys) => { for (const k of [keys].flat()) objects.delete(k) },
  }
  const env = { DB: h.db, ALLOWED_ORIGIN: 'https://app.test', ROOMS: ns, FEED: ns, IMAGES }
  const call = (method, path, { token, body } = {}) => worker.fetch(new Request(`https://w.test${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.9', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  }), env, { waitUntil: () => {} })
  const issue = async (scopes = []) => (await (await call('POST', `/store/${A}/ai-keys`, { token: owner, body: { name: 'Claude', scopes } })).json())
  let seq = 0
  const tool = async (key, args) => (await (await call('POST', '/mcp', {
    token: key, body: { jsonrpc: '2.0', id: ++seq, method: 'tools/call', params: { name: 'set_item_images', arguments: args } },
  })).json())
  const config = async () => (await call('GET', `/store/${A}/config`, { token: owner })).json()
  const seed = async () => expect((await call('PUT', `/store/${A}/config`, { token: owner, body: BASE })).status).toBe(200)
  return { h, owner, call, issue, tool, config, seed, objects }
}
const out = (r) => JSON.parse(r.result.content[0].text)

describe('画像の URL の守り（imageFetch.ts）', () => {
  it('https の公開の名前だけ。IP・内向きの名前・番号付き・ユーザー名付きは受けない', () => {
    expect(checkImageUrl('https://cdn.example.com/a.jpg')).toHaveProperty('url')
    for (const bad of ['http://cdn.example.com/a.jpg', 'https://127.0.0.1/a.jpg', 'https://[::1]/a.jpg', 'https://2130706433/a.jpg', 'https://0x7f.0.0.1/a.jpg',
      'https://localhost/a.jpg', 'https://printer.local/a.jpg', 'https://intra/a.jpg', 'https://x.internal/a.jpg', 'https://cdn.example.com:8443/a.jpg',
      'https://u:p@cdn.example.com/a.jpg', 'file:///etc/passwd', 'not a url', '', 42, 'https://a.example/' + 'x'.repeat(2100)]) {
      expect(checkImageUrl(bad), String(bad)).toHaveProperty('reason')
    }
  })

  it('転送はたどるが、転送先も同じ決まりで確かめる（内向きへ逃げる転送は止める）。3回を超えたら止める', async () => {
    const ok = vi.fn(async (u) => (u === 'https://a.example/x' ? new Response(null, { status: 302, headers: { Location: '/y.jpg' } }) : new Response(JPEG)))
    expect(await fetchImage('https://a.example/x', ok)).toMatchObject({ ok: true, type: 'image/jpeg' })
    expect(ok).toHaveBeenCalledWith('https://a.example/y.jpg', expect.objectContaining({ redirect: 'manual' }))
    const evil = vi.fn(async () => new Response(null, { status: 301, headers: { Location: 'https://169.254.169.254/latest' } }))
    expect(await fetchImage('https://a.example/x', evil)).toMatchObject({ ok: false, reason: expect.stringMatching(/IP/) })
    expect(evil).toHaveBeenCalledTimes(1)
    const loop = vi.fn(async () => new Response(null, { status: 302, headers: { Location: 'https://a.example/x' } }))
    expect(await fetchImage('https://a.example/x', loop)).toMatchObject({ ok: false, reason: expect.stringMatching(/転送/) })
    expect(loop).toHaveBeenCalledTimes(4)
  })

  it('形式は中身で見る（申告は信じない）。PNG・ページ・大きすぎ・404・つながらないは直し方つきで断る', async () => {
    const f = (body, init) => vi.fn(async () => new Response(body, init))
    expect(await fetchImage('https://a.example/x', f(WEBP, { headers: { 'Content-Type': 'text/plain' } }))).toMatchObject({ ok: true, type: 'image/webp' })
    expect(await fetchImage('https://a.example/x', f(PNG, { headers: { 'Content-Type': 'image/jpeg' } }))).toMatchObject({ ok: false, reason: expect.stringMatching(/PNG/) })
    expect(await fetchImage('https://a.example/x', f('<!doctype html><p>hi'))).toMatchObject({ ok: false, reason: expect.stringMatching(/ページ/) })
    expect(await fetchImage('https://a.example/x', f(new Uint8Array(700 * 1024 + 1)))).toMatchObject({ ok: false, reason: expect.stringMatching(/大きすぎ/) })
    expect(await fetchImage('https://a.example/x', f(JPEG, { headers: { 'Content-Length': String(10_000_000) } }))).toMatchObject({ ok: false, reason: expect.stringMatching(/大きすぎ/) })
    expect(await fetchImage('https://a.example/x', f('no', { status: 404 }))).toMatchObject({ ok: false, reason: expect.stringMatching(/404/) })
    expect(await fetchImage('https://a.example/x', vi.fn(async () => { throw new Error('x') }))).toMatchObject({ ok: false, reason: expect.stringMatching(/取り寄せられません/) })
  })
})

describe('set_item_images（MCP）', () => {
  it('items.image の鍵だけ。無ければ 403 で何も取り寄せない', async () => {
    const t = setup()
    await t.seed()
    const f = stubFetch({})
    const ro = await t.issue(['items.add'])
    const res = await t.call('POST', '/mcp', { token: ro.key, body: { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name: 'set_item_images', arguments: { images: [{ item: 'キャベツ', imageUrl: 'https://a.example/c.jpg' }] } } } })
    expect(res.status).toBe(403)
    expect(f).not.toHaveBeenCalled()
  })

  it('画像の無い品目に付け、画像のある品目は変えない（kept）。名前のゆれと候補・直し方を行ごとに返す。変更の記録に AI の名前', async () => {
    const t = setup()
    await t.seed()
    stubFetch({ 'https://a.example/c.jpg': img(JPEG), 'https://a.example/o.webp': img(WEBP), 'https://a.example/p.png': img(PNG) })
    const { key } = await t.issue(['items.image'])
    const r = out(await t.tool(key, { images: [
      { item: 'きゃべつ', imageUrl: 'https://a.example/c.jpg' },
      { item: '玉ねぎ', imageUrl: 'https://a.example/p.png' },
      { item: '豚バラ', imageUrl: 'https://a.example/o.webp' },
      { item: 'トマト', imageUrl: 'https://a.example/c.jpg' },
      { item: 'キャベツ', imageUrl: 'https://a.example/c.jpg' },
    ] }))
    expect(r.set).toBe(1)
    expect(r.rows.map(x => [x.item, x.result])).toEqual([['キャベツ', 'set'], ['玉ねぎ', 'invalid'], ['豚バラ', 'kept'], ['トマト', 'invalid'], ['キャベツ', 'invalid']])
    expect(r.rows[1].error).toMatchObject({ field: 'imageUrl', expected: expect.stringMatching(/JPEG/) })
    expect(r.rows[1].reason).toMatch(/PNG/)
    expect(r.rows[3].error).toMatchObject({ field: 'item' })
    expect(r.next).toMatch(/invalid/)
    const cfg = await t.config()
    expect(cfg.images.キャベツ).toMatch(new RegExp(`^${A}/[0-9a-f]{32}$`))
    expect(cfg.images.豚バラ).toBe(BASE.images.豚バラ)
    expect(cfg.images.玉ねぎ).toBeUndefined()
    // 置いたのは大きい方（f）だけで、付けた1枚だけが残る
    expect([...t.objects.keys()]).toEqual([`${cfg.images.キャベツ}_f`])
    const log = t.h.rows("SELECT actor_name FROM change_log WHERE actor_id LIKE 'ai_%'")
    expect(log.length).toBeGreaterThan(0)
    expect(log[0].actor_name).toBe('Claude（AI）')
  })

  it('replace: true のときだけ差し替える。前の画像のファイルは消さない。一覧用（t）が無ければ大きい方（f）を返す', async () => {
    const t = setup()
    await t.seed()
    t.objects.set(`${BASE.images.豚バラ}_f`, { bytes: JPEG, type: 'image/jpeg' })
    stubFetch({ 'https://a.example/o.webp': img(WEBP) })
    const { key } = await t.issue(['items.image'])
    const r = out(await t.tool(key, { images: [{ item: '豚バラ', imageUrl: 'https://a.example/o.webp' }], replace: true }))
    expect(r).toMatchObject({ set: 0, replaced: 1 })
    const ref = (await t.config()).images.豚バラ
    expect(ref).not.toBe(BASE.images.豚バラ)
    expect(t.objects.has(`${BASE.images.豚バラ}_f`)).toBe(true)
    const [, id] = ref.split('/')
    const got = await t.call('GET', `/img/${A}/${id}/t`)
    expect(got.status).toBe(200)
    expect(got.headers.get('Content-Type')).toBe('image/webp')
  })

  it('1回は10品目まで。店ごとに1時間の上限を超えた行は limit で、取り寄せない', async () => {
    const t = setup()
    await t.seed()
    const { key } = await t.issue(['items.image'])
    const many = Array.from({ length: 11 }, () => ({ item: 'キャベツ', imageUrl: 'https://a.example/c.jpg' }))
    expect((await t.tool(key, { images: many })).result.isError).toBe(true)
    const now = new Date().toISOString()
    const ins = t.h.sqlite.prepare("INSERT INTO ip_attempts (ip, kind, attempted_at) VALUES (?, 'ai_image', ?)")
    for (let i = 0; i < AI_IMAGES_PER_HOUR; i++) ins.run(`ai_image:${A}`, now)
    const f = stubFetch({ 'https://a.example/c.jpg': img(JPEG) })
    const r = out(await t.tool(key, { images: [{ item: 'キャベツ', imageUrl: 'https://a.example/c.jpg' }] }))
    expect(r.rows[0]).toMatchObject({ result: 'limit' })
    expect(f).not.toHaveBeenCalled()
    expect((await t.config()).images.キャベツ).toBeUndefined()
  })
})
