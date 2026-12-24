// 時刻の意味（までに・から）と、登録した人への完了の通知（0063・UX-001）
import { it, expect, vi, beforeEach } from 'vitest'
import { createD1 } from './d1Harness.js'
const push = vi.hoisted(() => ({ sent: [] }))
vi.mock('../src/pushHandler.js', async orig => ({ ...await orig(), notifyAssignment: async (_e, _c, to, body) => { push.sent.push([to, body]) }, notifyTaskAdded: async () => {}, notifyTaskAssigned: async () => {} }))
import { STORE_TASK_ROUTES } from '../src/storeTaskRoutes.js'
import { dispatch } from '../src/routeTable.js'
import { handleTasksGet } from '../src/taskStore.js'

const code = 'SHOPAA'
beforeEach(() => { push.sent = [] })
async function setup() {
  const h = createD1()
  h.seedStore(code)
  const owner = h.seedToken(code, 'tok-owner'), staff = h.seedToken(code, 'tok-staff')
  h.sqlite.exec("INSERT INTO staff(id,shop_code,name,role,status,created_at,updated_at) VALUES ('s','SHOPAA','鈴木','arbeit','active','2026','2026')")
  h.sqlite.prepare("UPDATE auth_tokens SET staff_id='s' WHERE token=?").run(staff)
  const post = async (token, path, body) => {
    const url = new URL('https://test.invalid/store/' + code + path)
    const request = new Request(url, { method: 'POST', headers: { Authorization: 'Bearer ' + token }, body: JSON.stringify(body) })
    const res = await dispatch(STORE_TASK_ROUTES, { request, env: { DB: h.db }, url, code, origin: '', allowedOrigin: '', ctx: { waitUntil() {} } }, path)
    return { status: res.status, ...await res.json() }
  }
  const add = (extra = {}) => post(owner, '/tasks', { id: 't1', date: '2026-12-01', text: '発注', updatedAt: '2026-12-01T00:00:00.000Z', ...extra })
  const list = async () => (await handleTasksGet(h.db, code, 3650, { viewer: 'owner' }))[0]
  const done = (token, at) => post(token, '/tasks', { id: 't1', changed: ['doneAt'], doneAt: at, base: { doneAt: null } })
  return { h, owner, staff, post, add, list, done }
}
it('までに・から を保存する。終わりがあれば「から」、時刻が無ければ持たない', async () => {
  const { add, list, post, owner } = await setup()
  await add({ dueTime: '15:00', timeMode: 'by', notifyDone: true })
  expect(await list()).toMatchObject({ timeMode: 'by', notifyDone: true })
  await post(owner, '/tasks', { id: 't1', changed: ['endTime'], endTime: '16:00' })
  expect(await list()).toMatchObject({ timeMode: 'from', endTime: '16:00' })
  await post(owner, '/tasks', { id: 't1', changed: ['dueTime'], dueTime: null })
  expect((await list()).timeMode).toBeNull()
})
it('知らない古い端末の丸ごとの保存では、前の値を残し、記録にも出さない', async () => {
  const { h, add, list } = await setup()
  await add({ dueTime: '15:00', timeMode: 'from', notifyDone: true })
  await add({ dueTime: '15:00', text: '発注する', updatedAt: '2026-12-01T01:00:00.000Z' })
  expect(await list()).toMatchObject({ text: '発注する', timeMode: 'from', notifyDone: true })
  expect(JSON.stringify(h.rows("select changes_json from change_log where action='edit'"))).not.toMatch(/timeMode|notifyDone/)
})
it('直せない人は、時刻の意味も通知も変えられない', async () => {
  const { add, post, staff } = await setup()
  await add({ dueTime: '15:00', timeMode: 'by' })
  expect((await post(staff, '/tasks', { id: 't1', changed: ['timeMode'], timeMode: 'from' })).status).toBe(403)
  expect((await post(staff, '/tasks', { id: 't1', changed: ['notifyDone'], notifyDone: true })).status).toBe(403)
})
it('完了の通知は、選んだときだけ登録した人へ。自分の完了・付け直しでは送らない', async () => {
  const { h, add, done, post, staff, owner } = await setup()
  await add()
  await done(staff, new Date().toISOString())
  expect(push.sent).toEqual([])
  h.sqlite.exec('UPDATE tasks SET done_at=NULL, done_by_id=NULL, notify_done=1')
  await done(staff, new Date().toISOString())
  expect(push.sent).toEqual([['owner', '鈴木さんが完了しました：発注']])
  expect((await post(staff, '/tasks', { id: 't1', changed: ['doneAt'], doneAt: null })).status).toBe(200)
  await done(staff, new Date().toISOString())
  expect(push.sent).toHaveLength(1)
  h.sqlite.exec('UPDATE tasks SET done_at=NULL, done_by_id=NULL, prev_done_at=NULL, prev_done_by_id=NULL')
  await done(owner, new Date().toISOString())
  expect(push.sent).toHaveLength(1)
})
it('「全員」は最後の印でそろったときに1回だけ', async () => {
  const { add, post, staff, owner } = await setup()
  await add({ assign: 'all', notifyDone: true })
  await post(owner, '/tasks/t1/mark', { done: true })
  expect(push.sent).toEqual([])
  await post(staff, '/tasks/t1/mark', { done: true })
  await post(staff, '/tasks/t1/mark', { done: true })
  expect(push.sent).toHaveLength(1)
})
