// MCP で業務を足す道具の二重登録の防止（docs/mcp-server.md §2f・User 2026-12-24）。
// 返事が届かずに送り直されても1件。済んだ・消した・人が直したものは戻さず、新しく足せる。実の SQLite と実の Worker の経路で確かめる
import { describe, it, expect } from 'vitest'
import { createD1 } from './d1Harness.js'
import worker from '../src/index.js'
import { jstDateKey } from '../../shared/dateKey.js'

const A = 'SHOPAA'
const ns = { idFromName: (n) => n, get: () => ({ fetch: async () => new Response('{}') }) }
const day = (n) => jstDateKey(Date.now() + n * 86400_000)

async function setup() {
  const h = createD1()
  h.seedStore(A)
  const owner = h.seedToken(A)
  const env = { DB: h.db, ALLOWED_ORIGIN: 'https://app.test', ROOMS: ns, FEED: ns }
  const post = async (path, token, body) => (await worker.fetch(new Request(`https://w.test${path}`, {
    method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.9', Authorization: `Bearer ${token}` }, body: JSON.stringify(body),
  }), env, { waitUntil: () => {} })).json()
  const issue = async (name) => (await post(`/store/${A}/ai-keys`, owner, { name, scopes: ['tasks.add', 'tasks.edit'] })).key
  const key = await issue('Claude')
  const ok = async (name, args, k = key) => {
    const r = await post('/mcp', k, { jsonrpc: '2.0', id: 1, method: 'tools/call', params: { name, arguments: args } })
    expect(r.result?.isError, JSON.stringify(r)).toBe(false)
    return r.result.structuredContent
  }
  const n = (table) => h.rows(`SELECT COUNT(*) AS n FROM ${table}`)[0].n
  const run = (sql, ...v) => h.sqlite.prepare(sql).run(...v)
  return { h, issue, ok, n, run }
}

describe('送り直しても1件', () => {
  it.each([
    ['やること', 'add_task', { text: '発注の確認', dueTime: '10:00', note: '野菜' }, 'tasks', 'task'],
    ['いつか・子タスク', 'add_task', { text: '棚の見直し', date: '', checklist: ['動線', '備品'] }, 'tasks', 'task'],
    ['進行中', 'add_task', { text: '修理', deadline: 'undecided' }, 'tasks', 'task'],
    ['その日のチェック表', 'add_task', { text: '閉店', checklist: ['施錠'], dueTime: '22:00' }, 'checklists', 'checklist'],
    ['イベント', 'add_event', { text: '研修', date: day(3), endDate: day(4) }, 'tasks', 'event'],
    ['定期', 'add_routine', { name: '温度', repeat: 'weekly', weekdays: [4, 1], times: ['21:00', '09:00'], items: ['冷蔵', '冷凍'] }, 'checklists', 'routine'],
    ['お気に入り', 'save_template', { kind: 'checklist', name: '開店', items: ['照明'] }, 'task_templates', 'template'],
  ])('%s', async (_n, tool, args, table, field) => {
    const t = await setup()
    const first = await t.ok(tool, args)
    const again = await t.ok(tool, args)
    expect(first.already).toBe(false)
    expect(again).toMatchObject({ already: true, next: expect.stringContaining('二重には足していない') })
    expect(again[field]).toEqual(first[field])
    expect(t.n(table)).toBe(1)
  })

  it('同時に2回届いても1件で、返した項目の id は保存したものと同じ', async () => {
    const t = await setup()
    const args = { name: '清掃', repeat: 'daily', items: ['床', '棚'] }
    const [a, b] = await Promise.all([t.ok('add_routine', args), t.ok('add_routine', args)])
    expect(t.n('checklists')).toBe(1)
    const saved = JSON.parse(t.h.rows('SELECT items_json FROM checklists')[0].items_json)
    expect(a.routine.items).toEqual(saved)
    expect(b.routine.items).toEqual(saved)
    await Promise.all([t.ok('add_task', { text: 'x' }), t.ok('add_task', { text: 'x' })])
    expect(t.n('tasks')).toBe(1)
  })

  it('経過は10分のうちの同じ文だけを送り直しとみなす', async () => {
    const t = await setup()
    const { id } = (await t.ok('add_task', { text: '修理', deadline: 'undecided' })).task
    const first = await t.ok('add_task_log', { id, body: '電話した' })
    expect(await t.ok('add_task_log', { id, body: '電話した' })).toMatchObject({ already: true, log: { id: first.log.id } })
    await t.ok('add_task_log', { id, body: '折り返し待ち' })
    expect(t.n('task_notes')).toBe(2)
    t.run('UPDATE task_notes SET created_at = ?', new Date(Date.now() - 11 * 60_000).toISOString())
    expect((await t.ok('add_task_log', { id, body: '電話した' })).already).toBe(false)
    expect(t.n('task_notes')).toBe(3)
  })
})

describe('別のものは足せる', () => {
  it('中身が違う・別の AI', async () => {
    const t = await setup()
    await t.ok('add_task', { text: '発注', date: day(1) })
    await t.ok('add_task', { text: '発注', date: day(2) })
    await t.ok('add_task', { text: '発注', date: day(1), note: '肉' })
    await t.ok('add_task', { text: '発注', date: day(1) }, await t.issue('ChatGPT'))
    expect(t.n('tasks')).toBe(4)
  })

  it.each([
    ['済んだ', "done_at = '2026-12-24T00:00:00.000Z'"],
    ['人が消した', "deleted_at = '2026-12-24T00:00:00.000Z'"],
    ['人が文面を変えた', "body = '別の業務'"],
    ['人が管理者だけにした', "visibility = 'admins'"],
  ])('%sやることは触らず、新しく足す。そのあとの送り直しは1件のまま', async (_n, set) => {
    const t = await setup()
    const first = await t.ok('add_task', { text: '牛乳を買う', date: '' })
    t.run(`UPDATE tasks SET ${set} WHERE id = ?`, first.task.id)
    const before = t.h.rows(`SELECT * FROM tasks WHERE id = '${first.task.id}'`)[0]
    const next = await t.ok('add_task', { text: '牛乳を買う', date: '' })
    expect(next.already).toBe(false)
    expect(next.task.id).not.toBe(first.task.id)
    expect(t.h.rows(`SELECT * FROM tasks WHERE id = '${first.task.id}'`)[0]).toEqual(before)
    expect(await t.ok('add_task', { text: '牛乳を買う', date: '' })).toMatchObject({ already: true, task: { id: next.task.id } })
    expect(t.n('tasks')).toBe(2)
  })

  it('消した・終わった定期、外したお気に入りも新しく足せる。何度くり返しても足せなくならない', async () => {
    const t = await setup()
    const r = { name: '温度', repeat: 'daily' }
    await t.ok('add_routine', r)
    t.run("UPDATE checklists SET deleted_at = '2026-12-24T00:00:00.000Z'")
    expect((await t.ok('add_routine', r)).already).toBe(false)
    t.run('UPDATE checklists SET end_date = ?', day(-1))
    expect((await t.ok('add_routine', r)).already).toBe(false)
    const tp = { kind: 'task', name: '朝の発注' }
    await t.ok('save_template', tp)
    t.run("UPDATE task_templates SET deleted_at = '2026-12-24T00:00:00.000Z'")
    expect((await t.ok('save_template', tp)).already).toBe(false)
    for (let i = 0; i < 23; i++) {
      expect((await t.ok('add_task', { text: '牛乳' })).already).toBe(false)
      t.run("UPDATE tasks SET done_at = '2026-12-24T00:00:00.000Z'")
    }
    expect(t.n('tasks')).toBe(23)
  })
})
