// MCP の品目の道具（add_item・import_items・docs/mcp-server.md）。実の SQLite（全 migration）と実の Worker の経路で確かめる:
// items.add の鍵だけ・名前のゆれで同じ品目は足さない・今ある品目は変えない・試し（dryRun）は保存しない・
// 単価は money の鍵だけ・分類の近くに並ぶ・ID と変更の記録が付く
import { describe, it, expect } from 'vitest'
import { createD1 } from './d1Harness.js'
import worker from '../src/index.js'
import { checkItem, planItems, addItemsToConfig } from '../src/mcpItemPlan.js'

const A = 'SHOPAA'
const ns = { idFromName: (n) => n, get: () => ({ fetch: async () => new Response('{}') }) }
const BASE = {
  order: ['キャベツ', '玉ねぎ', '豚バラ', '古い品'], hiddenItems: ['古い品'],
  units: { キャベツ: '玉', 豚バラ: 'kg' }, categories: { キャベツ: '野菜', 玉ねぎ: '野菜', 豚バラ: '肉' }, prices: { キャベツ: 150 },
  deletedItems: ['しいたけ'],
}

function setup() {
  const h = createD1()
  h.seedStore(A)
  const owner = h.seedToken(A)
  const env = { DB: h.db, ALLOWED_ORIGIN: 'https://app.test', ROOMS: ns, FEED: ns, IMAGES: { get: async () => null, put: async () => null, delete: async () => null } }
  const call = (method, path, { token, body } = {}) => worker.fetch(new Request(`https://w.test${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.9', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: body === undefined ? undefined : JSON.stringify(body),
  }), env, { waitUntil: () => {} })
  const issue = async (scopes = [], name = 'Claude') => (await (await call('POST', `/store/${A}/ai-keys`, { token: owner, body: { name, scopes } })).json())
  let seq = 0
  const tool = async (key, name, args = {}) => (await (await call('POST', '/mcp', {
    token: key, body: { jsonrpc: '2.0', id: ++seq, method: 'tools/call', params: { name, arguments: args } },
  })).json())
  const config = async () => (await call('GET', `/store/${A}/config`, { token: owner })).json()
  const seed = async () => expect((await call('PUT', `/store/${A}/config`, { token: owner, body: BASE })).status).toBe(200)
  return { h, owner, call, issue, tool, config, seed }
}

describe('品目の確かめ方（mcpItemPlan.ts）', () => {
  it('名前は必須。欄ごとの形が合わなければ、直す欄・期待する形・来た値を返す', () => {
    expect(checkItem({ name: ' トマト ', unit: '個', price: 80, caseSize: 24 })).toEqual({ name: 'トマト', unit: '個', price: 80, caseSize: 24 })
    expect(checkItem({ name: '' })).toMatchObject({ reason: '品目名がありません', error: { field: 'name' } })
    expect(checkItem({ name: '__proto__' })).toMatchObject({ reason: 'この名前は使えません' })
    expect(checkItem({ name: 'a\nb' })).toMatchObject({ reason: expect.stringMatching(/制御文字/), error: { field: 'name' } })
    expect(checkItem({ name: 'x', price: 0 })).toMatchObject({ error: { field: 'price', got: 0 } })
    expect(checkItem({ name: 'x', price: '1,200円' })).toMatchObject({ error: { field: 'price', expected: expect.stringMatching(/1200/) } })
    expect(checkItem({ name: 'x', caseSize: 1.5 })).toMatchObject({ reason: expect.stringMatching(/整数/), error: { field: 'caseSize' } })
    expect(checkItem({ name: 'x', unit: 3 })).toMatchObject({ reason: expect.stringMatching(/文字/), error: { field: 'unit', got: 3 } })
  })

  it('ゆれで同じ品目は exists（非表示も）、同じ回の重複は duplicate、似た名前を添える', () => {
    const p = planItems(BASE, [{ name: 'きゃべつ' }, { name: '古い品' }, { name: 'トマト', category: '野菜' }, { name: 'とまと' }, { name: '豚バラ肉' }, { name: '' }], { money: true })
    expect(p.rows).toEqual([
      { index: 0, name: 'きゃべつ', result: 'exists', existing: 'キャベツ', hidden: false },
      { index: 1, name: '古い品', result: 'exists', existing: '古い品', hidden: true },
      { index: 2, name: 'トマト', result: 'add' },
      { index: 3, name: 'とまと', result: 'duplicate', reason: '同じ名前がこの中に先にあります' },
      { index: 4, name: '豚バラ肉', result: 'add', similar: ['豚バラ'] },
      { index: 5, name: '', result: 'invalid', reason: '品目名がありません', error: { field: 'name', expected: expect.any(String), got: '' } },
    ])
    expect(p.categories).toEqual(['肉', '野菜'])
    expect(planItems(BASE, [{ name: 'ビール', category: '酒', price: 300 }], { money: false }).rows[0]).toEqual({ index: 0, name: 'ビール', result: 'add', newCategory: true, priceSkipped: true })
  })

  it('分類・単位は表記のゆれだけなら今あるものにそろえ、無ければ新しい印と似た候補を付ける', () => {
    const p = planItems(BASE, [{ name: 'ピーマン', unit: 'ＫＧ', category: '野菜' }, { name: '牛すじ', unit: 'キロ', category: '肉類' }], { money: true })
    expect(p.rows[0]).toEqual({ index: 0, name: 'ピーマン', result: 'add', aligned: { unit: ['ＫＧ', 'kg'] } })
    expect(p.add[0]).toMatchObject({ unit: 'kg', category: '野菜' })
    expect(p.rows[1]).toEqual({ index: 1, name: '牛すじ', result: 'add', newCategory: true, categoryCandidates: ['肉'], newUnit: true })
  })

  it('足すと同じ分類の後ろに並び、今ある値は変えず、ID・手で足した印・削除の取り消しが付く', () => {
    const next = addItemsToConfig(BASE, [{ name: 'トマト', category: '野菜', unit: '個', caseSize: 24, reorderPoint: 10 }, { name: 'しいたけ' }], { shop: A, nowIso: '2026-12-15T00:00:00.000Z' })
    expect(next.order).toEqual(['キャベツ', '玉ねぎ', 'トマト', '豚バラ', '古い品', 'しいたけ'])
    expect(next.units).toEqual({ キャベツ: '玉', 豚バラ: 'kg', トマト: '個' })
    expect(next.lotSizes).toEqual({ トマト: '24' })
    expect(next.reorderPoints).toEqual({ トマト: 10 })
    expect(next.prices).toEqual({ キャベツ: 150 })
    expect(next.manualItems).toEqual(['トマト', 'しいたけ'])
    expect(next.deletedItems).toEqual([])
    expect(next.itemIds.トマト).toMatch(/^it_[0-9a-f]{16}$/)
    expect(BASE.units).toEqual({ キャベツ: '玉', 豚バラ: 'kg' })   // 元の設定は変えない
  })
})

describe('add_item・import_items（MCP の入口）', () => {
  it('items.add の鍵だけが使える（一覧には全部出る）', async () => {
    const t = setup()
    const ro = await t.issue()
    const rw = await t.issue(['items.add'], 'Claude2')
    expect(rw.scopes).toEqual(['read', 'items.add'])
    const list = async (k) => (await (await t.call('POST', '/mcp', { token: k, body: { jsonrpc: '2.0', id: 1, method: 'tools/list' } })).json()).result.tools.map((x) => x.name)
    expect(await list(ro.key)).toEqual(expect.arrayContaining(['add_item', 'import_items']))   // 一覧は許可に関わらず全部（使えるかは呼んだときに見る）
    expect(await list(rw.key)).toEqual(expect.arrayContaining(['add_item', 'import_items']))
    expect((await t.tool(ro.key, 'add_item', { name: 'x' })).error.code).toBe(-32003)
  })

  it('add_item は品目を足し、変更の記録に「鍵の名前（AI）」で残す。もうある品目は足さない', async () => {
    const t = setup()
    await t.seed()
    const k = await t.issue(['items.add'])
    const r = (await t.tool(k.key, 'add_item', { name: 'トマト', unit: '個', category: '野菜' })).result
    expect(r.isError).toBe(false)
    expect(r.structuredContent).toMatchObject({ ok: true, name: 'トマト', result: 'add' })
    const cfg = await t.config()
    expect(cfg.order).toEqual(['キャベツ', '玉ねぎ', 'トマト', '豚バラ', '古い品'])
    expect(cfg.units.トマト).toBe('個')
    expect(t.h.rows("SELECT action, target_id FROM change_log WHERE target = 'config' AND actor_name = 'Claude（AI）' AND action = 'create'")).toEqual([{ action: 'create', target_id: cfg.itemIds?.トマト ?? expect.any(String) }])
    const again = (await t.tool(k.key, 'add_item', { name: 'ﾄﾏﾄ' })).result.structuredContent
    expect(again).toMatchObject({ ok: false, result: 'exists', existing: 'トマト', next: expect.stringMatching(/もうある/) })
    const bad = (await t.tool(k.key, 'add_item', { name: 'ナス', caseSize: 0 })).result
    expect(bad.isError).toBe(true)
    expect(bad.structuredContent).toMatchObject({ error: expect.stringMatching(/ケース入数/), next: expect.stringMatching(/fix.field/), fix: { field: 'caseSize', got: 0 } })
    expect(bad.content[0].text).toMatch(/次にすること/)
  })

  it('import_items は既定で試すだけ。dryRun:false で足し、今ある品目は変えない', async () => {
    const t = setup()
    await t.seed()
    const k = await t.issue(['items.add', 'money'])
    const items = [{ name: 'キャベツ', unit: '個' }, { name: '生ビール 樽 19L', category: '酒', price: 12000 }, { name: '人参', category: '野菜' }, { name: 'x', price: -1 }]
    const dry = (await t.tool(k.key, 'import_items', { items })).result.structuredContent
    expect(dry).toMatchObject({ dryRun: true, added: 0, willAdd: 2, exists: 1, invalid: 1, categories: ['肉', '野菜'], next: expect.stringMatching(/invalid の1行/) })
    expect(dry.rows[3]).toMatchObject({ index: 3, result: 'invalid', error: { field: 'price', got: -1 } })
    expect((await t.config()).order).toEqual(BASE.order)
    const done = (await t.tool(k.key, 'import_items', { items, dryRun: false })).result.structuredContent
    expect(done).toMatchObject({ dryRun: false, added: 2, willAdd: 0 })
    const cfg = await t.config()
    expect(cfg.order).toEqual(['キャベツ', '玉ねぎ', '人参', '豚バラ', '古い品', '生ビール 樽 19L'])
    expect(cfg.units.キャベツ).toBe('玉')
    expect(cfg.prices['生ビール 樽 19L']).toBe(12000)
    expect((await t.tool(k.key, 'import_items', { items: [] })).result.isError).toBe(true)
  })

  it('money の無い鍵の単価は入れず、そう伝える', async () => {
    const t = setup()
    await t.seed()
    const k = await t.issue(['items.add'])
    const r = (await t.tool(k.key, 'import_items', { items: [{ name: '卵', price: 25 }], dryRun: false })).result.structuredContent
    expect(r).toMatchObject({ added: 1, note: '単価は金額を扱える鍵ではないため入れていません' })
    expect(t.h.rows('SELECT config_json FROM store_configs')[0].config_json).not.toContain('"卵":25')
  })
})
