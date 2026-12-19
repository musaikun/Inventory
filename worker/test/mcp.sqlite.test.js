// MCP の入口と AI 用の鍵（docs/mcp-server.md・migration 0054）。実の SQLite（全 migration）と実の Worker の経路で確かめる:
// 鍵の発行は管理者だけ・鍵そのものは一覧に出ない・ログインのトークンでは /mcp に入れない・道具は鍵の scopes だけ・
// 金額は money の鍵だけ・やることを足すと作った人が鍵の名前で残る・取り消した鍵と回数の上限
import { describe, it, expect } from 'vitest'
import { createD1 } from './d1Harness.js'
import worker from '../src/index.js'
import { checkAiKey, AI_KEY_CALLS_PER_MIN } from '../src/aiKeys.js'
import { foldName } from '../src/mcpTools.js'
import { jstDateKey } from '../../shared/dateKey.js'

const A = 'SHOPAA'
const ns = { idFromName: (n) => n, get: () => ({ fetch: async () => new Response('{}') }) }

function setup() {
  const h = createD1()
  h.seedStore(A)
  const owner = h.seedToken(A)
  const env = { DB: h.db, ALLOWED_ORIGIN: 'https://app.test', ROOMS: ns, FEED: ns, IMAGES: { get: async () => null, put: async () => null, delete: async () => null } }
  const call = (method, path, { token, body, headers = {} } = {}) => worker.fetch(new Request(`https://w.test${path}`, {
    method,
    headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.9', ...(token ? { Authorization: `Bearer ${token}` } : {}), ...headers },
    body: body === undefined ? undefined : JSON.stringify(body),
  }), env, { waitUntil: () => {} })
  const issue = async (scopes = [], name = 'Claude') => (await (await call('POST', `/store/${A}/ai-keys`, { token: owner, body: { name, scopes } })).json())
  let seq = 0
  const rpc = async (key, method, params) => {
    const res = await call('POST', '/mcp', { token: key, body: { jsonrpc: '2.0', id: ++seq, method, ...(params ? { params } : {}) } })
    return { status: res.status, body: res.status === 202 ? null : await res.json() }
  }
  const tool = async (key, name, args = {}) => (await rpc(key, 'tools/call', { name, arguments: args })).body
  return { h, env, owner, call, issue, rpc, tool }
}

describe('AI 用の鍵の発行・一覧・取り消し', () => {
  it('管理者（オーナー）が発行でき、鍵はその応答でだけ返る。一覧にはハッシュも鍵も出ない', async () => {
    const t = setup()
    const k = await t.issue(['tasks.add', 'bogus'])
    expect(k.key).toMatch(/^pak_[0-9a-f]{48}$/)
    expect(k.scopes).toEqual(['read', 'tasks.add'])
    const list = await (await t.call('GET', `/store/${A}/ai-keys`, { token: t.owner })).json()
    expect(list.keys).toHaveLength(1)
    expect(JSON.stringify(list)).not.toContain(k.key)
    expect(list.keys[0]).not.toHaveProperty('key_hash')
    expect(t.h.rows('SELECT key_hash FROM ai_keys')[0].key_hash).toMatch(/^h1:/)
  })

  it('ログインしていない・別の店のトークンでは発行も一覧もできない', async () => {
    const t = setup()
    t.h.seedStore('SHOPBB')
    const other = t.h.seedToken('SHOPBB')
    expect((await t.call('POST', `/store/${A}/ai-keys`, { body: { name: 'x' } })).status).toBe(401)
    expect((await t.call('GET', `/store/${A}/ai-keys`, { token: other })).status).toBe(401)
  })

  it('名前は必須、生きている鍵は5つまで', async () => {
    const t = setup()
    expect((await t.call('POST', `/store/${A}/ai-keys`, { token: t.owner, body: { name: ' ' } })).status).toBe(400)
    for (let i = 0; i < 5; i++) expect((await t.issue([], `k${i}`)).key).toBeTruthy()
    expect((await t.call('POST', `/store/${A}/ai-keys`, { token: t.owner, body: { name: 'k6' } })).status).toBe(409)
  })

  it('取り消した鍵はすぐ通らなくなる', async () => {
    const t = setup()
    const k = await t.issue()
    expect((await t.rpc(k.key, 'ping')).status).toBe(200)
    expect((await t.call('POST', `/store/${A}/ai-keys/${k.id}/revoke`, { token: t.owner })).status).toBe(200)
    expect((await t.rpc(k.key, 'ping')).status).toBe(401)
  })
})

describe('POST /mcp の入口', () => {
  it('鍵が無い・ログインのトークン・でたらめな鍵は 401（WWW-Authenticate 付き）', async () => {
    const t = setup()
    for (const token of [undefined, t.owner, 'pak_00']) {
      const res = await t.call('POST', '/mcp', { token, body: { jsonrpc: '2.0', id: 1, method: 'ping' } })
      expect(res.status).toBe(401)
      expect(res.headers.get('WWW-Authenticate')).toMatch(/^Bearer/)
    }
  })

  it('initialize は版をそろえて返し、通知は 202、GET は 405', async () => {
    const t = setup()
    const k = await t.issue()
    const init = await t.rpc(k.key, 'initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '1' } })
    expect(init.body.result).toMatchObject({ protocolVersion: '2025-06-18', capabilities: { tools: {} }, serverInfo: { name: 'pantops' } })
    expect((await t.rpc(k.key, 'initialize', { protocolVersion: '1999-01-01' })).body.result.protocolVersion).toBe('2025-11-25')
    // 最初の説明は今の道具に合っている: 直せるもの（業務・品目の画像）とできないもの（消す・済み）を伝え、「変更はできない」とは言わない
    const { instructions, serverInfo } = init.body.result
    for (const w of ['update_task', 'update_checklist', 'save_template', 'set_item_images', '消す', '済み']) expect(instructions).toContain(w)
    expect(instructions).not.toContain('変更・削除はできない')
    expect(serverInfo.description).toContain('直す')
    const n = await t.call('POST', '/mcp', { token: k.key, body: { jsonrpc: '2.0', method: 'notifications/initialized' } })
    expect(n.status).toBe(202)
    expect((await t.call('GET', '/mcp', { token: k.key })).status).toBe(405)
    expect((await t.rpc(k.key, 'resources/list')).body.error.code).toBe(-32601)
  })

  it('道具は許可に関わらず全部見える（広げたらつなぎ直さずに使える）。読むだけの鍵で add_task を呼ぶと許可が足りない（-32003・403）', async () => {
    const t = setup()
    const ro = await t.issue()
    const rw = await t.issue(['tasks.add'], 'Claude2')
    const names = async (key) => (await t.rpc(key, 'tools/list')).body.result.tools.map((x) => x.name)
    const all = ['get_store', 'search_items', 'get_last_count', 'list_movements', 'list_tasks', 'list_staff', 'add_task', 'add_event', 'update_task', 'add_task_log',
      'list_checklists', 'add_routine', 'update_checklist', 'list_templates', 'save_template', 'add_item', 'import_items', 'record_stock_in', 'set_item_images']
    expect(await names(ro.key)).toEqual(all)
    expect(await names(rw.key)).toEqual(all)   // 一覧は許可で変わらない（クライアントが覚えた一覧が古くならない）
    const roTools = (await t.rpc(ro.key, 'tools/list')).body.result.tools
    expect(roTools.find((x) => x.name === 'record_stock_in').description).toContain('入庫を記録する')   // 要る許可を説明に書く
    expect(roTools.find((x) => x.name === 'search_items').description).not.toContain('許可「')
    const tools = (await t.rpc(rw.key, 'tools/list')).body.result.tools
    expect(tools.find((x) => x.name === 'add_task').annotations).toMatchObject({ readOnlyHint: false, destructiveHint: false })
    expect(tools.find((x) => x.name === 'search_items').annotations.readOnlyHint).toBe(true)
    // 今あるものを書き換えうる道具は destructiveHint: true（Claude の審査基準・確認を出す材料）。足すだけ・読むだけは false
    const destructive = tools.filter((x) => x.annotations.destructiveHint).map((x) => x.name)
    expect(destructive).toEqual(['update_task', 'update_checklist', 'save_template', 'set_item_images'])
    expect(tools.filter((x) => x.annotations.readOnlyHint && x.annotations.destructiveHint)).toEqual([])
    // 外の世界（利用者が渡した URL）へ取りに行くのは画像の道具だけ（openWorldHint）
    expect(tools.filter((x) => x.annotations.openWorldHint).map((x) => x.name)).toEqual(['set_item_images'])
    const denied = await t.tool(ro.key, 'add_task', { text: 'x' })
    expect(denied.error.code).toBe(-32003)
    expect(denied.error.data.next).toContain('AI とつなぐ')
  })
})

describe('道具の中身', () => {
  async function withConfig(t) {
    const cfg = { order: ['キャベツ', '豚バラ', '古い品'], hiddenItems: ['古い品'], units: { キャベツ: '玉', 豚バラ: 'kg' }, categories: { キャベツ: '野菜', 豚バラ: '肉' }, prices: { キャベツ: 150, 豚バラ: 1200 } }
    expect((await t.call('PUT', `/store/${A}/config`, { token: t.owner, body: cfg })).status).toBe(200)
  }

  it('search_items は名前のゆれを吸収し、単価は money の鍵だけに見せる', async () => {
    const t = setup()
    await withConfig(t)
    const ro = await t.issue()
    const money = await t.issue(['money'], 'Money')
    const r = (await t.tool(ro.key, 'search_items', { query: 'きゃべつ' })).result
    expect(r.isError).toBe(false)
    expect(r.structuredContent.items).toEqual([{ name: 'キャベツ', unit: '玉', category: '野菜', hidden: false }])
    const m = (await t.tool(money.key, 'search_items', { category: '肉' })).result.structuredContent
    expect(m.items[0]).toMatchObject({ name: '豚バラ', price: 1200 })
    expect((await t.tool(ro.key, 'search_items', {})).result.structuredContent.total).toBe(2)
    expect((await t.tool(ro.key, 'search_items', { includeHidden: true })).result.structuredContent.total).toBe(3)
    expect((await t.tool(ro.key, 'search_items', { limit: 0 })).result.isError).toBe(true)
  })

  it('add_task は作った人を「鍵の名前（AI）」で残し、変更の記録にも載せる', async () => {
    const t = setup()
    const k = await t.issue(['tasks.add'])
    const day = jstDateKey(Date.now() + 4 * 86400_000)   // 過ぎた日には足せないので、いつ回しても先の日
    const r = (await t.tool(k.key, 'add_task', { text: '来週から卵が欠品と連絡あり', date: day, dueTime: '09:30' })).result
    expect(r.isError).toBe(false)
    expect(r.structuredContent.task).toMatchObject({ date: day, text: '来週から卵が欠品と連絡あり', dueTime: '09:30', createdBy: 'Claude（AI）' })
    const row = t.h.rows('SELECT created_by, created_by_id FROM tasks')[0]
    expect(row).toEqual({ created_by: 'Claude（AI）', created_by_id: `ai_${k.id}` })
    expect(t.h.rows("SELECT action, actor_name FROM change_log WHERE target = 'task'")).toEqual([{ action: 'create', actor_name: 'Claude（AI）' }])
    const listed = (await t.tool(k.key, 'list_tasks', { from: day, to: day })).result.structuredContent
    expect(listed.tasks.map((x) => x.text)).toEqual(['来週から卵が欠品と連絡あり'])
    expect((await t.tool(k.key, 'add_task', { text: 'x', dueTime: '9時' })).result.isError).toBe(true)
    expect((await t.tool(k.key, 'add_task', { text: '' })).result.isError).toBe(true)
  })

  it('get_last_count は棚卸が無ければ found:false', async () => {
    const t = setup()
    const k = await t.issue()
    expect((await t.tool(k.key, 'get_last_count')).result.structuredContent).toMatchObject({ found: false })
  })
})

describe('鍵の回数の上限と名前の比べ方', () => {
  it(`1分に ${AI_KEY_CALLS_PER_MIN} 回を超えると 429、次の分で戻る`, async () => {
    const t = setup()
    const k = await t.issue()
    const req = () => new Request('https://w.test/mcp', { method: 'POST', headers: { Authorization: `Bearer ${k.key}` } })
    const t0 = 1_800_000_000_000
    for (let i = 0; i < AI_KEY_CALLS_PER_MIN; i++) expect((await checkAiKey(t.h.db, req(), t0)).ok).toBe(true)
    expect(await checkAiKey(t.h.db, req(), t0 + 1000)).toMatchObject({ ok: false, status: 429 })
    expect((await checkAiKey(t.h.db, req(), t0 + 60_000)).ok).toBe(true)
  })

  it('foldName は全角半角・大文字小文字・カタカナとひらがな・空白をそろえる', () => {
    expect(foldName('ｷｬﾍﾞﾂ')).toBe(foldName('きゃべつ'))
    expect(foldName('Ｔ ボーン')).toBe('tぼーん')
  })
})
