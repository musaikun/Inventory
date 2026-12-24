// 消した業務（進行中）が、すぐ画面に戻ってこないこと（User 2026-12-24）
import { it, expect, beforeEach, vi } from 'vitest'

vi.mock('../utils/api.js', async load => ({ ...await load(), HTTP_BASE: 'https://api.test', apiFetch: vi.fn() }))
vi.mock('./usePush.js', () => ({ ownPushEndpoint: async () => '' }))

const OLD = { id: 't1', date: '2026-12-01', text: '冷蔵庫の修理', progress: 'doing', assign: 'anyone', createdById: 'owner', doneAt: null, deletedAt: null, updatedAt: '2026-12-01T00:00:00.000Z' }
const flush = () => new Promise(r => setTimeout(r, 5))
const later = () => new Date(Date.now() + 60_000).toISOString()
let T, S, api, post, get
async function open() {
  vi.resetModules()
  api = (await import('../utils/api.js')).apiFetch
  api.mockReset()
  api.mockImplementation((path, o) => (o?.method === 'POST' ? post(JSON.parse(o.body)) : get()))
  S = await import('./useStore.js')
  T = await import('./useTasks.js')
}
const shown = () => T.progressTasks.value.map(t => t.id)
const written = b => ({ ok: true, task: { ...OLD, deletedAt: b.deletedAt, updatedAt: new Date(Date.now() + 5).toISOString() } })

beforeEach(async () => {
  localStorage.clear()
  localStorage.setItem('_shop_code', 'AAAAAA')
  get = async () => [{ ...OLD }]
  post = async b => written(b)
  await open()
  await T.pullTasks()
  expect(shown()).toEqual(['t1'])
})

it('消す前に取りに行った一覧が、消した後に届いても戻らない', async () => {
  let arrive
  get = () => new Promise(r => { arrive = () => r([{ ...OLD }]) })
  const pull = T.pullTasks()
  T.removeTask('t1'); await flush()   // 消した返事はもう届いている
  arrive(); await pull
  expect(shown()).toEqual([])
})

it('消した返事を待つ間に届いた一覧では、サーバーの時刻が先でも戻らない', async () => {
  post = () => new Promise(() => {})
  T.removeTask('t1')
  get = async () => [{ ...OLD, updatedAt: later() }]
  await T.pullTasks()
  expect(shown()).toEqual([])
})

it('電波が無くて送れないまま開き直しても戻らず、つながったら消した変更が届く', async () => {
  post = async () => { throw new TypeError('Failed to fetch') }
  T.removeTask('t1'); await flush()
  await open()
  await T.pullTasks()
  expect(shown()).toEqual([])
  expect(T.isTaskSyncing('t1')).toBe(true)
  const sent = []
  post = async b => { sent.push(b); return written(b) }
  await S.retryPendingSaves()
  expect(sent).toMatchObject([{ id: 't1', changed: ['deletedAt'] }])
  expect(T.isTaskSyncing('t1')).toBe(false)
  expect(shown()).toEqual([])
})

it('断られた・サーバーに書かれなかったときは、消えたままに見せず、戻して知らせる', async () => {
  const say = vi.fn()
  T.setTaskNoticeCallback(say)
  post = async () => { throw Object.assign(new Error('x'), { status: 403, code: 'task_forbidden' }) }
  T.removeTask('t1'); await flush()
  expect(shown()).toEqual(['t1'])
  post = async () => ({ ok: true, created: false, stale: true })
  T.removeTask('t1'); await flush()
  expect(shown()).toEqual(['t1'])
  expect(say.mock.calls).toEqual([['「冷蔵庫の修理」を消せませんでした'], ['「冷蔵庫の修理」を消せませんでした']])
})

it('消した後に他の人が戻したら、次の一覧で戻る', async () => {
  T.removeTask('t1'); await flush()
  get = async () => [{ ...OLD, updatedAt: later() }]
  await T.pullTasks()
  expect(shown()).toEqual(['t1'])
})
