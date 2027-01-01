// 根幹: 業務の流れと記録（UX-001・0066・0067）。画面を通さず API だけで確かめる。
// 守るもの: 他の人の完了は管理者でも通常の保存では消えず、専用の操作と理由が残る。スキップは印として残る。
import { test, expect } from '@playwright/test'
import { api, newStore, newStaff, WORKER } from './client.js'

test('開始・差し戻し・担当の付け直し・対応不要で終了が、版を確かめて進む', async () => {
  const { code, token } = await newStore()
  const a = await newStaff(code, token, '田中')
  const url = `/store/${code}/tasks`
  const at = new Date().toISOString(), date = at.slice(0, 10)
  expect((await api('POST', url, { token, body: { id: 'flow1', text: '清掃', date, assign: 'person', assigneeId: a.staffId, assigneeName: '田中', updatedAt: at } })).status).toBe(200)
  const get = async (t = token) => (await api('GET', url, { token: t })).body.find((x) => x.id === 'flow1')
  const act = async (t, assignmentAction, more = {}) => api('POST', url, { token: t, body: { claimTaskId: 'flow1', expectedAt: (await get()).updatedAt, assignmentAction, ...more } })

  expect((await act(token, 'start')).status).toBe(409)
  expect((await act(a.token, 'start')).status).toBe(200)
  expect((await get()).startedAt).toBeTruthy()
  const cur = await get()
  expect((await api('POST', url, { token: a.token, body: { ...cur, waitNote: '業者の見積もり', updatedAt: new Date(Date.now() + 1000).toISOString() } })).status).toBe(200)
  expect(await get()).toMatchObject({ waitNote: '業者の見積もり', startedAt: cur.startedAt })
  expect((await act(a.token, 'stop')).status).toBe(200)
  expect((await get()).waitNote).toBeNull()
  expect((await get()).startedAt).toBeNull()
  expect((await act(a.token, 'start')).status).toBe(200)
  expect((await act(a.token, 'return')).status).toBe(400)
  expect((await act(a.token, 'return', { reason: '別の作業中' })).status).toBe(200)
  expect(await get()).toMatchObject({ assign: 'none', startedAt: null, returnedBy: '田中', returnReason: '別の作業中' })
  expect((await act(token, 'force', { targetId: a.staffId })).status).toBe(200)
  expect(await get()).toMatchObject({ assign: 'person', assigneeId: a.staffId, returnedBy: null })
  expect((await act(a.token, 'close')).status).toBe(409)
  expect((await act(token, 'close', { reason: '不要' })).status).toBe(200)
  expect(await get()).toMatchObject({ closeReason: '不要' })
  expect((await act(token, 'revive')).status).toBe(200)
  expect((await get()).doneAt).toBeNull()
})

test('他の人の業務は、許された人だけが直せて、消すことはできない', async () => {
  const { code, token } = await newStore()
  const a = await newStaff(code, token, '田中', { groups: ['tasks'] })
  const b = await newStaff(code, token, '鈴木', { groups: ['tasks', 'taskEdit'] })
  const url = `/store/${code}/tasks`, date = new Date().toISOString().slice(0, 10)
  expect((await api('POST', url, { token, body: { id: 'edit1', text: '清掃', date, assign: 'anyone', updatedAt: new Date().toISOString() } })).status).toBe(200)
  const edit = (t, more) => api('POST', url, { token: t, body: { id: 'edit1', text: '清掃', date, assign: 'anyone', updatedAt: new Date(Date.now() + 1000).toISOString(), ...more } })
  expect((await edit(a.token, { text: '清掃2' })).status).toBe(403)
  expect((await edit(b.token, { text: '清掃2' })).status).toBe(200)
  expect((await edit(b.token, { text: '清掃2', deletedAt: new Date().toISOString() })).status).toBe(403)
})

test('店の休業日は管理者だけが変え、定期は先の日から変えられる', async () => {
  const { code, token } = await newStore()
  const a = await newStaff(code, token, '田中')
  const url = `/store/${code}/checklists`
  const day = (n) => new Date(Date.now() + 9 * 3600_000 + n * 86400_000).toISOString().slice(0, 10)
  const closed = { week: [[day(0), '0']], dates: [], baseUpdatedAt: null }
  expect((await api('POST', `${url}/closed`, { token: a.token, body: closed })).status).toBe(403)
  expect((await api('POST', `${url}/closed`, { body: closed })).status).toBe(401)
  expect((await api('POST', `${url}/closed`, { token, body: closed })).status).toBe(200)
  const made = await api('POST', url, { token, body: { id: 'r1', name: '掃除', repeat: 'daily', startDate: day(-3), items: [] } })
  const body = { id: 'r1', nextId: 'r2', fromDate: day(3), name: '掃除', repeat: 'weekly', repeatDays: '1', items: [], baseUpdatedAt: made.body.checklist.updatedAt }
  expect((await api('POST', url, { token: a.token, body })).status).toBe(403)
  expect((await api('POST', url, { token, body })).status).toBe(200)
  const got = (await api('GET', url, { token: a.token })).body
  expect(got.closed.week).toEqual(closed.week)
  expect(got.checklists.map((c) => [c.id, c.startDate, c.endDate])).toEqual([['r1', day(-3), day(2)], ['r2', day(3), null]])
})

test('全員完了は繰り返せて、添付は対象者だけが見られる', async () => {
  const { code, token } = await newStore()
  const a = await newStaff(code, token, '田中'), b = await newStaff(code, token, '佐藤')
  const url = `/store/${code}/tasks`
  const today = new Date(Date.now() + 9 * 3600_000).toISOString().slice(0, 10)
  const made = await api('POST', url, { token, body: { groupTask: { actor: 'owner', op: 'add', text: '検温', day: today, repeat: 'daily', ids: ['owner', a.staffId] } } })
  expect(made.status).toBe(200)
  const list = async (t) => (await api('GET', `${url}?groups=1&days=31`, { token: t })).body
  const [mine] = (await list(a.token)).groups
  expect(mine).toMatchObject({ day: today, percent: 0, rule: made.body.id })
  expect((await list(b.token)).groups).toEqual([])
  const mark = (who, actor) => api('POST', url, { token: who, body: { groupTask: { actor, op: 'mark', id: mine.id, version: 0, done: true } } })
  expect((await mark(b.token, b.staffId)).status).toBe(409)
  expect((await mark(a.token, a.staffId)).status).toBe(200)
  expect((await list(token)).groups[0].percent).toBe(50)
  expect((await mark(token, 'owner')).status).toBe(200)
  expect((await list(token)).groups[0].percent).toBe(100)

  const files = `${url}/${made.body.id}/files?of=group`
  const send = (t) => { const f = new FormData(); f.append('file', new Blob(['手順']), '手順.pdf'); return fetch(`${WORKER}${files}`, { method: 'POST', headers: { Authorization: `Bearer ${t}` }, body: f }) }
  expect((await send(a.token)).status).toBe(403)
  expect((await send(token)).status).toBe(200)
  expect((await api('GET', files, { token: a.token })).body).toMatchObject({ files: [{ name: '手順.pdf' }], editable: false })
  expect((await api('GET', files, { token: b.token })).status).toBe(404)
})
