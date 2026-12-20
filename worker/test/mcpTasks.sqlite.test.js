// MCP の業務の道具（docs/task-mcp-map.md）。実の SQLite（全 migration）と実の Worker の経路で確かめる:
// 足す（期限付き・いつか・その日のチェック表・子タスク・イベント・定期・お気に入り）と直す（やること・イベント・進行中・定期・チェック表）は
// アプリと同じ保存の形になる。済みにする・消すはできない。直すには tasks.edit の許可が要る（User 2026-12-16）
import { describe, it, expect } from 'vitest'
import { createD1 } from './d1Harness.js'
import worker from '../src/index.js'
import { jstDateKey } from '../../shared/dateKey.js'

const A = 'SHOPAA'
const ns = { idFromName: (n) => n, get: () => ({ fetch: async () => new Response('{}') }) }
const today = () => jstDateKey(Date.now())
const day = (n) => jstDateKey(Date.now() + n * 86400_000)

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
  const issue = async (scopes = ['tasks.add', 'tasks.edit'], name = 'Claude') => (await (await call('POST', `/store/${A}/ai-keys`, { token: owner, body: { name, scopes } })).json())
  let seq = 0
  const raw = async (key, name, args = {}) => (await (await call('POST', '/mcp', {
    token: key, body: { jsonrpc: '2.0', id: ++seq, method: 'tools/call', params: { name, arguments: args } },
  })).json())
  /** 成り立った結果（失敗なら中身ごと落とす） */
  const ok = async (key, name, args) => {
    const r = await raw(key, name, args)
    expect(r.result?.isError, JSON.stringify(r)).toBe(false)
    return r.result.structuredContent
  }
  const err = async (key, name, args) => {
    const r = await raw(key, name, args)
    expect(r.result?.isError, JSON.stringify(r)).toBe(true)
    return r.result.structuredContent ?? r.result
  }
  const tasks = async () => (await (await call('GET', `/store/${A}/tasks`, { token: owner })).json())
  const checklists = async () => (await (await call('GET', `/store/${A}/checklists`, { token: owner })).json()).checklists
  return { h, owner, call, issue, raw, ok, err, tasks, checklists }
}

const taskRow = async (t, id) => (await t.tasks()).find((x) => x.id === id)

describe('add_task: 入れた中身で種類が決まる（アプリの「やることを足す」と同じ）', () => {
  it('日付なし＝いつか・今日・先の日・締め切り（日付・未定）＝進行中', async () => {
    const t = setup()
    const { key } = await t.issue()
    expect((await t.ok(key, 'add_task', { text: 'いつか棚を直す', date: '' })).kind).toBe('someday')
    const td = await t.ok(key, 'add_task', { text: '仕込み', dueTime: '09:00', endTime: '10:30', note: '2回分' })
    expect(td).toMatchObject({ kind: 'today', task: { date: today(), dueTime: '09:00', endTime: '10:30', note: '2回分' } })
    expect((await t.ok(key, 'add_task', { text: '発注', date: day(3) })).kind).toBe('plan')
    const pr = await t.ok(key, 'add_task', { text: '見積もりを集める', deadline: day(5) })
    expect(pr).toMatchObject({ kind: 'progress', task: { kind: 'progress', progress: 'doing', deadline: day(5), date: today() } })
    const und = await t.ok(key, 'add_task', { text: '冷蔵庫の修理', deadline: 'undecided', date: day(2) })
    expect(und.task).toMatchObject({ progress: 'doing', deadline: null, date: day(2) })
    expect((await taskRow(t, pr.task.id))).toMatchObject({ progress: 'doing', deadline: day(5), createdBy: 'Claude（AI）' })
  })

  it('過ぎた日・締め切りに時刻・終わりだけの時刻・締め切りが始める日より前は断る', async () => {
    const t = setup()
    const { key } = await t.issue()
    expect(JSON.stringify(await t.err(key, 'add_task', { text: 'x', date: day(-1) }))).toContain('add_event')
    await t.err(key, 'add_task', { text: 'x', deadline: day(3), dueTime: '09:00' })
    await t.err(key, 'add_task', { text: 'x', endTime: '10:00' })
    await t.err(key, 'add_task', { text: 'x', dueTime: '10:00', endTime: '09:00' })
    await t.err(key, 'add_task', { text: 'x', date: day(4), deadline: day(2) })
    await t.err(key, 'add_task', { text: 'x', deadline: '来週' })
    expect((await t.tasks()).length).toBe(0)
  })

  it('チェック項目: 本日・予定はその日1回のチェック表、いつか・進行中は子タスク', async () => {
    const t = setup()
    const { key } = await t.issue()
    const cl = await t.ok(key, 'add_task', { text: '閉店の確認', checklist: ['ガスの元栓', '施錠'], dueTime: '22:00' })
    expect(cl.kind).toBe('checklist')
    const saved = (await t.checklists()).find((x) => x.id === cl.checklist.id)
    expect(saved).toMatchObject({ name: '閉店の確認', repeat: 'none', startDate: today(), dueTimes: ['22:00'], createdBy: 'Claude（AI）' })
    expect(saved.items.map((x) => x.text)).toEqual(['ガスの元栓', '施錠'])
    expect(saved.items.every((x) => /^i_/.test(x.id))).toBe(true)
    const st = await t.ok(key, 'add_task', { text: '開店準備の見直し', date: '', checklist: ['動線', '備品'] })
    expect(st.task.steps.map((x) => [x.text, x.done])).toEqual([['動線', false], ['備品', false]])
    await t.err(key, 'add_task', { text: '閉店', checklist: ['a'], note: 'メモ' })   // その日のチェック表はメモを持たない（画面と同じ）
  })

  it('担当の人にすると、その人を担当に残す（通知は担当の人へ）', async () => {
    const t = setup()
    t.h.sqlite.prepare("INSERT INTO staff (id, shop_code, name, role, status, created_at, updated_at) VALUES ('st_0123456789abcdef', ?, '佐藤', 'staff', 'active', '2026-12-01', '2026-12-01')").run(A)
    const { key } = await t.issue()
    const r = await t.ok(key, 'add_task', { text: '冷蔵庫の掃除', assignee: '佐藤さん', adminsOnly: false })
    expect(r.task).toMatchObject({ assign: 'person', assigneeName: '佐藤' })
  })
})

describe('add_event', () => {
  it('過ぎた日にも残せ、終わりの日は deadline に入る。済みの印は無い', async () => {
    const t = setup()
    const { key } = await t.issue(['tasks.add'])
    const ev = await t.ok(key, 'add_event', { text: '保健所の立ち入り', date: day(-2) })
    expect(ev.event).toMatchObject({ kind: 'event', date: day(-2) })
    const trip = await t.ok(key, 'add_event', { text: '研修', date: day(3), endDate: day(5), startTime: '10:00', endTime: '17:00' })
    expect(await taskRow(t, trip.event.id)).toMatchObject({ category: 'event', deadline: day(5), dueTime: '10:00', endTime: '17:00' })
    await t.err(key, 'add_event', { text: 'x', date: day(3), endDate: day(3) })
  })
})

describe('update_task（tasks.edit）', () => {
  it('入れた項目だけ変え、記録に残す。担当・メモ・日付・時刻も直せる', async () => {
    const t = setup()
    const { key } = await t.issue()
    const a = (await t.ok(key, 'add_task', { text: '発注', date: day(2), dueTime: '09:00', endTime: '10:00' })).task
    const r = await t.ok(key, 'update_task', { id: a.id, text: '野菜の発注', date: day(3), note: '業者に電話' })
    expect(r.changed.sort()).toEqual(['date', 'note', 'text'])
    expect(await taskRow(t, a.id)).toMatchObject({ text: '野菜の発注', date: day(3), dueTime: '09:00', endTime: '10:00', note: '業者に電話' })
    // 時刻を外すと終わりも外れる。日付なしにすると時刻も外れる
    await t.ok(key, 'update_task', { id: a.id, dueTime: null })
    expect(await taskRow(t, a.id)).toMatchObject({ dueTime: null, endTime: null })
    await t.ok(key, 'update_task', { id: a.id, date: '' })
    expect((await taskRow(t, a.id)).date).toBe('')
    const logs = t.h.rows("SELECT action, actor_name FROM change_log WHERE target = 'task' ORDER BY rowid")
    expect(logs.map((x) => x.action)).toEqual(['create', 'edit', 'edit', 'edit'])
    expect(logs.every((x) => x.actor_name === 'Claude（AI）')).toBe(true)
  })

  it('始める（進行中に）・待ち・締め切り・子タスクを足す／名前を直す（済みの印は残す）', async () => {
    const t = setup()
    const { key } = await t.issue()
    const a = (await t.ok(key, 'add_task', { text: '修理の手配', date: '', checklist: ['見積もり', '日程'] })).task
    // 子タスクの1つを人が済みにした
    const row = await taskRow(t, a.id)
    const steps = row.steps.map((s, i) => ({ ...s, done: i === 0 }))
    const done = await t.call('POST', `/store/${A}/tasks`, { token: t.owner, body: { ...row, steps, changed: ['steps'], base: { steps: row.steps }, updatedAt: new Date().toISOString() } })
    expect((await done.json()).task.steps[0].done).toBe(true)
    await t.ok(key, 'update_task', { id: a.id, progress: 'doing', deadline: day(7) })
    expect(await taskRow(t, a.id)).toMatchObject({ progress: 'doing', date: today(), deadline: day(7) })
    await t.ok(key, 'update_task', { id: a.id, progress: 'waiting', waitNote: '業者の返事' })
    const r = await t.ok(key, 'update_task', { id: a.id, addSteps: ['支払い'], renameSteps: [{ id: steps[1].id, text: '日程を決める' }] })
    expect(r.task.steps.map((x) => [x.text, x.done])).toEqual([['見積もり', true], ['日程を決める', false], ['支払い', false]])
    expect(await taskRow(t, a.id)).toMatchObject({ progress: 'waiting', waitNote: '業者の返事' })
    await t.err(key, 'update_task', { id: a.id, dueTime: '09:00' })   // 進行中に時刻は付けない
    await t.err(key, 'update_task', { id: a.id, renameSteps: [{ id: 's_none', text: 'x' }] })
  })

  it('イベントは endDate・始まりの時刻を直せ、進行中にはできない', async () => {
    const t = setup()
    const { key } = await t.issue()
    const ev = (await t.ok(key, 'add_event', { text: '研修', date: day(3) })).event
    await t.ok(key, 'update_task', { id: ev.id, endDate: day(4), startTime: '13:00' })
    expect(await taskRow(t, ev.id)).toMatchObject({ category: 'event', deadline: day(4), dueTime: '13:00' })
    await t.err(key, 'update_task', { id: ev.id, progress: 'doing' })
    await t.err(key, 'update_task', { id: ev.id, deadline: day(5) })
  })

  it('済みにする・消すはできない。済んだもの・消したもの・管理者だけのものは直せない', async () => {
    const t = setup()
    const { key } = await t.issue()
    const a = (await t.ok(key, 'add_task', { text: 'x' })).task
    await t.err(key, 'update_task', { id: a.id, doneAt: new Date().toISOString() })
    await t.err(key, 'update_task', { id: a.id, deletedAt: new Date().toISOString() })
    expect(await taskRow(t, a.id)).toMatchObject({ doneAt: null, deletedAt: null })
    expect((await t.call('POST', `/store/${A}/tasks`, { token: t.owner, body: { ...(await taskRow(t, a.id)), changed: ['doneAt'], base: { doneAt: null }, doneAt: new Date().toISOString(), updatedAt: new Date().toISOString() } })).status).toBe(200)
    expect(JSON.stringify(await t.err(key, 'update_task', { id: a.id, text: 'y' }))).toContain('済んだ')
    const b = (await t.ok(key, 'add_task', { text: '内緒', adminsOnly: true })).task
    await t.err(key, 'update_task', { id: b.id, text: 'z' })
    await t.err(key, 'update_task', { id: 'nope', text: 'z' })
  })

  it('tasks.edit が無い鍵は直せない（足すだけの鍵）', async () => {
    const t = setup()
    const { key } = await t.issue(['tasks.add'])
    const a = (await t.ok(key, 'add_task', { text: 'x' })).task
    const r = await t.raw(key, 'update_task', { id: a.id, text: 'y' })
    expect(r.error?.code ?? r.result?.isError).toBeTruthy()
    expect((await taskRow(t, a.id)).text).toBe('x')
  })
})

describe('add_task_log', () => {
  it('経過を書き足し、カードの最後の経過にも出る', async () => {
    const t = setup()
    const { key } = await t.issue()
    const a = (await t.ok(key, 'add_task', { text: '修理', deadline: 'undecided' })).task
    const r = await t.ok(key, 'add_task_log', { id: a.id, body: '業者から明日来ると連絡' })
    expect(r.log).toMatchObject({ body: '業者から明日来ると連絡', by: 'Claude（AI）' })
    expect((await taskRow(t, a.id)).lastNote).toMatchObject({ body: '業者から明日来ると連絡' })
    const listed = (await t.ok(key, 'list_tasks', {})).tasks.find((x) => x.id === a.id)
    expect(listed.lastLog).toMatchObject({ body: '業者から明日来ると連絡' })
  })
})

describe('定期・チェック表（add_routine・list_checklists・update_checklist）', () => {
  it('曜日の定期を足し、項目を足す・名前を直す・繰り返しを変える・お休みにする', async () => {
    const t = setup()
    const { key } = await t.issue()
    const r = await t.ok(key, 'add_routine', { name: '冷蔵庫の温度', repeat: 'weekly', weekdays: [1, 4], times: ['21:00', '09:00'], items: ['冷蔵', '冷凍'] })
    expect(r.routine).toMatchObject({ kind: 'routine', repeat: 'weekly', weekdays: [1, 4], times: ['09:00', '21:00'], startDate: today(), paused: false })
    const id = r.routine.id
    const listed = await t.ok(key, 'list_checklists', {})
    expect(listed.checklists.map((x) => x.id)).toEqual([id])
    const item0 = listed.checklists[0].items[0].id
    await t.ok(key, 'update_checklist', { id, addItems: ['製氷機'], renameItems: [{ id: item0, text: '冷蔵庫' }], repeat: 'monthly', monthDays: [1, 'L'] })
    let saved = (await t.checklists()).find((x) => x.id === id)
    expect(saved).toMatchObject({ repeat: 'monthly', repeatDays: '1,L', startDate: today() })
    expect(saved.items.map((x) => x.text)).toEqual(['冷蔵庫', '冷凍', '製氷機'])
    expect(saved.items[0].id).toBe(item0)
    await t.ok(key, 'update_checklist', { id, paused: true })
    saved = (await t.checklists()).find((x) => x.id === id)
    expect(saved.paused).toBe(true)
    expect(t.h.rows("SELECT actor_name FROM change_log WHERE target = 'checklist'").every((x) => x.actor_name === 'Claude（AI）')).toBe(true)
  })

  it('形の誤りは直してもらう。その日1回のチェック表は繰り返し・お休みを持たない', async () => {
    const t = setup()
    const { key } = await t.issue()
    await t.err(key, 'add_routine', { name: 'x', repeat: 'weekly' })
    await t.err(key, 'add_routine', { name: 'x', repeat: 'weekly', weekdays: [7] })
    await t.err(key, 'add_routine', { name: 'x', repeat: 'daily', monthDays: [1] })
    await t.err(key, 'add_routine', { name: 'x', repeat: 'daily', startDate: day(-1) })
    const day1 = (await t.ok(key, 'add_task', { text: '棚卸の準備', date: day(2), checklist: ['用紙'] })).checklist
    await t.err(key, 'update_checklist', { id: day1.id, paused: true })
    await t.ok(key, 'update_checklist', { id: day1.id, startDate: day(3), times: ['08:00'] })
    expect((await t.checklists()).find((x) => x.id === day1.id)).toMatchObject({ startDate: day(3), dueTimes: ['08:00'], repeat: 'none' })
  })
})

describe('お気に入り（list_templates・save_template）', () => {
  it('チェック表の項目のひな形を足し、直すには tasks.edit が要る', async () => {
    const t = setup()
    const add = await t.issue(['tasks.add'], 'Add')
    const s = await t.ok(add.key, 'save_template', { kind: 'checklist', name: '開店チェック', items: ['照明', 'レジ'] })
    expect(s.template).toMatchObject({ kind: 'checklist', name: '開店チェック' })
    // 直す許可が無いときは、ほかの道具と同じく追加の許可を求める（-32003・403・WWW-Authenticate の insufficient_scope）
    const denied = await t.call('POST', '/mcp', { token: add.key, body: { jsonrpc: '2.0', id: 900, method: 'tools/call', params: { name: 'save_template', arguments: { id: s.template.id, name: '開店前チェック' } } } })
    expect(denied.status).toBe(403)
    expect(denied.headers.get('WWW-Authenticate')).toContain('insufficient_scope')
    expect(denied.headers.get('WWW-Authenticate')).toContain('tasks.edit')
    expect((await denied.json()).error).toMatchObject({ code: -32003, data: { requiredScope: 'tasks.edit', next: expect.stringContaining('AI とつなぐ') } })
    const both = await t.issue()
    await t.ok(both.key, 'save_template', { id: s.template.id, name: '開店前チェック', addItems: ['看板'] })
    const listed = (await t.ok(both.key, 'list_templates', {})).templates
    expect(listed).toHaveLength(1)
    expect(listed[0]).toMatchObject({ name: '開店前チェック' })
    expect(listed[0].data.items.map((x) => x.text)).toEqual(['照明', 'レジ', '看板'])
    const task = await t.ok(both.key, 'save_template', { kind: 'task', name: '朝の発注', dueTime: '08:30', note: '野菜' })
    expect(task.template.data).toMatchObject({ dueTime: '08:30', note: '野菜' })
    await t.err(both.key, 'save_template', { kind: 'task', name: 'x', items: ['a'] })
  })
})
