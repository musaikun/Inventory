// MCP の入庫（record_stock_in）・担当（add_task の assignee・list_staff）・誤りの返事（next）（docs/mcp-server.md）。
// 実の SQLite（全 migration）と実の Worker の経路で確かめる: stock.in の鍵だけ・試しは記録しない・合わない行があれば記録しない・
// 直す欄と候補・単位のケース換算の案内・同じ中身は二重に入らない・記録帳に鍵の名前・担当は店の人だけ・401／413 にも次にすること
import { describe, it, expect } from 'vitest'
import { createD1 } from './d1Harness.js'
import worker from '../src/index.js'
import { planStock, stockMoveId } from '../src/mcpStockPlan.js'
import { findPerson } from '../src/mcpStaff.js'

const A = 'SHOPAA'
const ns = { idFromName: (n) => n, get: () => ({ fetch: async () => new Response('{}') }) }
const BASE = {
  order: ['生ビール 樽', 'キャベツ', '古い品'], hiddenItems: ['古い品'],
  units: { '生ビール 樽': '本', キャベツ: '玉' }, lotSizes: { キャベツ: '8' },
}

function setup() {
  const h = createD1()
  h.seedStore(A)
  const owner = h.seedToken(A)
  const env = { DB: h.db, ALLOWED_ORIGIN: 'https://app.test', ROOMS: ns, FEED: ns, IMAGES: { get: async () => null, put: async () => null, delete: async () => null } }
  const call = (method, path, { token, body, raw } = {}) => worker.fetch(new Request(`https://w.test${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.9', ...(token ? { Authorization: `Bearer ${token}` } : {}) },
    body: raw ?? (body === undefined ? undefined : JSON.stringify(body)),
  }), env, { waitUntil: () => {} })
  const issue = async (scopes = [], name = 'Claude') => (await (await call('POST', `/store/${A}/ai-keys`, { token: owner, body: { name, scopes } })).json())
  let seq = 0
  const tool = async (key, name, args = {}) => (await (await call('POST', '/mcp', {
    token: key, body: { jsonrpc: '2.0', id: ++seq, method: 'tools/call', params: { name, arguments: args } },
  })).json())
  const seed = async () => expect((await call('PUT', `/store/${A}/config`, { token: owner, body: BASE })).status).toBe(200)
  return { h, env, call, issue, tool, seed }
}

describe('入庫の行の確かめ方（mcpStockPlan.ts）', () => {
  it('ゆれは今ある品目名にそろえ、無い品目・数・単位・日付は直す欄と期待する形を返す', () => {
    const p = planStock(BASE, [
      { item: 'きゃべつ', qty: 16 },
      { item: '生ビール', qty: 2 },
      { item: 'キャベツ', qty: 2, unit: 'ケース' },
      { item: 'キャベツ', qty: '12玉' },
      { item: 'キャベツ', qty: 1, lotDate: '2026/12/31' },
      { item: 'トマト', qty: 1 },
      { item: '古い品', qty: 1, lotDate: '2026-12-31', lotKind: 'exp' },
    ])
    expect(p.rows[0]).toEqual({ index: 0, item: 'キャベツ', result: 'ok', qty: 16, unit: '玉', sentAs: 'きゃべつ' })
    expect(p.rows[1]).toMatchObject({ result: 'invalid', fix: { field: 'item', got: '生ビール' }, candidates: ['生ビール 樽'] })
    expect(p.rows[2]).toMatchObject({ result: 'invalid', fix: { field: 'unit', expected: expect.stringMatching(/qty を 16/) } })
    expect(p.rows[3]).toMatchObject({ result: 'invalid', fix: { field: 'qty', expected: expect.stringMatching(/数で/) } })
    expect(p.rows[4]).toMatchObject({ result: 'invalid', fix: { field: 'lotDate' } })
    expect(p.rows[5]).toMatchObject({ result: 'invalid', fix: { field: 'item', expected: expect.stringMatching(/import_items/) } })
    expect(p.rows[5]).not.toHaveProperty('candidates')
    expect(p.rows[6]).toMatchObject({ result: 'ok', hidden: true })
    expect(p.lines).toEqual([
      { item: 'キャベツ', qty: 16, unit: '玉', lotDate: null, lotKind: null },
      { item: '古い品', qty: 1, unit: '', lotDate: '2026-12-31', lotKind: 'exp' },
    ])
  })

  it('入庫の ID は中身で決まる（同じなら同じ・メモが違えば別）', async () => {
    const l = [{ item: 'キャベツ', qty: 1, unit: '玉', lotDate: null, lotKind: null }]
    expect(await stockMoveId('k1', '2026-12-15', '', l)).toBe(await stockMoveId('k1', '2026-12-15', '', l))
    expect(await stockMoveId('k1', '2026-12-15', '伝票2', l)).not.toBe(await stockMoveId('k1', '2026-12-15', '', l))
    expect(await stockMoveId('k1', '2026-12-15', '', l)).toMatch(/^ai-[0-9a-f]{32}$/)
  })
})

describe('record_stock_in（MCP の入口）', () => {
  it('stock.in の鍵だけに出る。試しは記録せず、合わない行があれば記録しない', async () => {
    const t = setup()
    await t.seed()
    const ro = await t.issue()
    expect((await t.tool(ro.key, 'record_stock_in', { lines: [{ item: 'キャベツ', qty: 1 }] })).error.code).toBe(-32003)
    const k = await t.issue(['stock.in'], 'Claude2')
    const dry = (await t.tool(k.key, 'record_stock_in', { lines: [{ item: 'キャベツ', qty: 8 }] })).result.structuredContent
    expect(dry).toMatchObject({ dryRun: true, recorded: false, ok: 1, invalid: 0, next: expect.stringMatching(/dryRun: false/) })
    const mixed = (await t.tool(k.key, 'record_stock_in', { lines: [{ item: 'キャベツ', qty: 8 }, { item: 'トマト', qty: 1 }], dryRun: false })).result.structuredContent
    expect(mixed).toMatchObject({ recorded: false, invalid: 1, next: expect.stringMatching(/直し/) })
    expect(t.h.rows('SELECT id FROM movements')).toEqual([])
  })

  it('記録すると入庫が1件でき、記録帳に鍵の名前で残る。同じ中身は二重に入らない', async () => {
    const t = setup()
    await t.seed()
    const k = await t.issue(['stock.in'])
    const args = { lines: [{ item: 'キャベツ', qty: 8 }, { item: '生ﾋﾞｰﾙ　樽', qty: 2 }], note: '伝票 A-12', dryRun: false }
    const r = (await t.tool(k.key, 'record_stock_in', args)).result.structuredContent
    expect(r).toMatchObject({ recorded: true, alreadyRecorded: false, ok: 2, id: expect.stringMatching(/^ai-/) })
    expect(t.h.rows('SELECT type, note, created_by, created_by_id FROM movements')).toEqual([{ type: 'in', note: '伝票 A-12', created_by: 'Claude（AI）', created_by_id: `ai_${k.id}` }])
    expect(t.h.rows('SELECT item, qty, unit FROM movement_lines ORDER BY item')).toEqual([{ item: 'キャベツ', qty: 8, unit: '玉' }, { item: '生ビール 樽', qty: 2, unit: '本' }])
    expect(t.h.rows("SELECT action, actor_name FROM change_log WHERE target = 'movement'")).toEqual([{ action: 'create', actor_name: 'Claude（AI）' }])
    const again = (await t.tool(k.key, 'record_stock_in', args)).result.structuredContent
    expect(again).toMatchObject({ recorded: false, alreadyRecorded: true, next: expect.stringMatching(/二重/) })
    expect(t.h.rows('SELECT id FROM movement_lines')).toHaveLength(2)
  })

  it('人が取り消した入庫と同じ中身を送ると、取り消しは戻さずに新しく記録する（24時間を過ぎても記録できる）', async () => {
    const t = setup()
    await t.seed()
    const k = await t.issue(['stock.in'])
    const args = { lines: [{ item: 'キャベツ', qty: 8 }], note: '伝票 B-1', dryRun: false }
    const first = (await t.tool(k.key, 'record_stock_in', args)).result.structuredContent
    const voidAt = async (id, ms) => t.h.db.prepare('UPDATE movements SET deleted_at = ? WHERE id = ?').bind(new Date(Date.now() - ms).toISOString(), id).run()
    await voidAt(first.id, 60_000)   // 人がアプリで取り消した
    const again = (await t.tool(k.key, 'record_stock_in', args)).result.structuredContent
    expect(again).toMatchObject({ recorded: true, alreadyRecorded: false })
    expect(again.id).not.toBe(first.id)
    expect(t.h.rows('SELECT id, deleted_at IS NOT NULL AS voided FROM movements ORDER BY saved_at, id').map((r) => [r.id === first.id, r.voided])).toEqual(expect.arrayContaining([[true, 1], [false, 0]]))
    // 同じ中身をもう一度送っても二重にはならない
    expect((await t.tool(k.key, 'record_stock_in', args)).result.structuredContent).toMatchObject({ recorded: false, alreadyRecorded: true, id: again.id })
    // 取り消しから24時間を過ぎていても記録できる（「元に戻せません」で止まらない）
    await voidAt(again.id, 25 * 3_600_000)
    const late = (await t.tool(k.key, 'record_stock_in', args)).result
    expect(late.isError).toBe(false)
    expect(late.structuredContent).toMatchObject({ recorded: true })
    expect(t.h.rows('SELECT id FROM movements WHERE deleted_at IS NULL')).toEqual([{ id: late.structuredContent.id }])
  })

  it('未来の日付・古すぎる日付は、次にすることを付けて断る', async () => {
    const t = setup()
    await t.seed()
    const k = await t.issue(['stock.in'])
    const future = (await t.tool(k.key, 'record_stock_in', { lines: [{ item: 'キャベツ', qty: 1 }], date: '2999-01-01' })).result
    expect(future.isError).toBe(true)
    expect(future.structuredContent).toMatchObject({ error: expect.stringMatching(/未来/), next: expect.any(String) })
    const old = (await t.tool(k.key, 'record_stock_in', { lines: [{ item: 'キャベツ', qty: 1 }], date: '2020-01-01' })).result
    expect(old.structuredContent.next).toMatch(/アプリ/)
  })
})

describe('add_task の担当・list_staff', () => {
  const people = [{ id: 'owner', name: '無才君', owner: true }, { id: 'st1', name: '佐藤' }]
  it('名前のゆれと「さん」を吸収し、名前に「君」が入る人もそのまま見つける', () => {
    expect(findPerson(people, '佐藤さん')?.id).toBe('st1')
    expect(findPerson(people, '無才君')?.id).toBe('owner')
    expect(findPerson(people, '田中')).toBeNull()
  })

  it('店の人を担当にでき、店にいない名前は選べる人の一覧を付けて断る', async () => {
    const t = setup()
    t.h.sqlite.prepare("INSERT INTO staff (id, shop_code, name, role, status, created_at, updated_at) VALUES ('st_0123456789abcdef', ?, '佐藤', 'staff', 'active', '2026-12-01', '2026-12-01')").run(A)
    const k = await t.issue(['tasks.add'])
    const staff = (await t.tool(k.key, 'list_staff')).result.structuredContent
    expect(staff.people.map((p) => p.name)).toContain('佐藤')
    expect(JSON.stringify(staff)).not.toContain('st_0123456789abcdef')
    const r = (await t.tool(k.key, 'add_task', { text: '冷蔵庫の掃除', assignee: '佐藤さん' })).result.structuredContent
    expect(r.task).toMatchObject({ assign: 'person', assigneeName: '佐藤' })
    expect(t.h.rows('SELECT assign_mode, assignee_id FROM tasks')).toEqual([{ assign_mode: 'person', assignee_id: 'st_0123456789abcdef' }])
    const bad = (await t.tool(k.key, 'add_task', { text: 'x', assignee: '田中' })).result
    expect(bad.isError).toBe(true)
    expect(bad.structuredContent).toMatchObject({ next: expect.any(String), staff: expect.arrayContaining(['佐藤']) })
    expect((await t.tool(k.key, 'add_task', { text: 'x', assign: 'all' })).result.structuredContent.task.assign).toBe('all')
  })
})

describe('入口の返事にも次にすること', () => {
  it('鍵が通らない 401 と、大きすぎる本文の 413 は error.data.next を持つ', async () => {
    const t = setup()
    const no = await (await t.call('POST', '/mcp', { body: { jsonrpc: '2.0', id: 1, method: 'ping' } })).json()
    expect(no.error.data.next).toMatch(/つなぎ直す/)
    const k = await t.issue()
    const big = await t.call('POST', '/mcp', { token: k.key, raw: JSON.stringify({ jsonrpc: '2.0', id: 1, method: 'ping', params: { pad: 'x'.repeat(300 * 1024) } }) })
    expect(big.status).toBe(413)
  })

  it('ChatGPT のドメインの確かめは、秘密を入れるまで 404、入れるとその文字だけを返す', async () => {
    const t = setup()
    expect((await t.call('GET', '/.well-known/openai-apps-challenge')).status).toBe(404)
    t.env.OPENAI_APPS_CHALLENGE = ' tok-123 '
    const res = await t.call('GET', '/.well-known/openai-apps-challenge')
    expect(res.status).toBe(200)
    expect(await res.text()).toBe('tok-123')
  })
})
