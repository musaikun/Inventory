// ルーティンの✓: 続けて付けても消えない・圏外の分は端末に残って後で届く（UX-001）
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { localDateKey } from '../utils/localDate.js'

const day = localDateKey()
const cl = { id: 'c1', name: '開店', repeat: 'daily', startDate: day, items: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }] }
const run = (at, ...ids) => ({ checklistId: 'c1', date: day, slot: '', items: cl.items, marks: Object.fromEntries(ids.map(i => [i, { s: 'done', by: 'x' }])), updatedAt: at })
const T = n => `2026-01-01T00:00:0${n}.000Z`
const res = (body, status = 200) => ({ ok: status < 400, status, json: async () => body })

let C, S, posts, server
const login = id => localStorage.setItem(STORAGE_KEYS.authStaff, JSON.stringify({ id, name: id }))
/** アプリを開く（開き直しも同じ。localStorage は残る） */
async function open() {
  vi.stubEnv('VITE_SYNC_WORKER_URL', 'https://sync.example.dev')
  vi.resetModules()
  S = await import('./useStore.js'); C = await import('./useChecklists.js')
  await C.pullChecklists()
}
const on = () => Object.keys(C.runOf(cl, day)?.marks ?? {}).sort()
const tick = (id, state = 'done') => C.markChecklistItem(cl, { date: day, slot: '' }, id, state)
const flush = async () => { for (let i = 0; i < 10; i++) await Promise.resolve() }

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
  localStorage.clear()
  localStorage.setItem(STORAGE_KEYS.shopCode, 'ABCDEF'); localStorage.setItem(STORAGE_KEYS.authToken, 't'); login('st1')
  posts = []; server = run(T(0))
  vi.stubGlobal('fetch', vi.fn((url, opt = {}) => (opt.method === 'POST'
    ? new Promise((ok, ng) => posts.push({ url, body: JSON.parse(opt.body), ok: (...ids) => ok(res({ ok: true, run: run(...ids) })), no: (b, st) => ok(res(b, st)), off: () => ng(new TypeError('Failed to fetch')) }))
    : Promise.resolve(res({ ok: true, checklists: [cl], runs: server ? [server] : [] })))))
  await open()
})
afterEach(() => { vi.clearAllTimers(); vi.useRealTimers(); vi.unstubAllGlobals(); vi.unstubAllEnvs() })

describe('続けて✓を付ける', () => {
  it('先の答えが来ても、送っている途中の✓は消えない', async () => {
    const a = tick('a'), b = tick('b')
    posts[0].ok(T(1), 'a'); await a
    expect(on()).toEqual(['a', 'b'])
    posts[1].ok(T(2), 'a', 'b'); await b
    expect(on()).toEqual(['a', 'b'])
  })
  it('先の1件が断られても、保存できた✓は残る', async () => {
    const a = tick('a'), b = tick('b')
    posts[1].ok(T(2), 'b'); await b
    posts[0].no({ error: 'この日はお休みです' }, 409)
    await expect(a).rejects.toThrow('この日はお休みです')
    expect(on()).toEqual(['b'])
    expect(S.rejectedSaves.value).toEqual([])   // 押した画面が知らせるので、帯には出さない
  })
  it('答えの順番が入れ替わっても、新しい方を残す', async () => {
    const a = tick('a'), b = tick('b')
    posts[1].ok(T(2), 'a', 'b'); await b
    posts[0].ok(T(1), 'a'); await a
    expect(on()).toEqual(['a', 'b'])
  })
  it('送っている途中に読み直しても消えない。断られたら元に戻る', async () => {
    const a = tick('a')
    await C.pullChecklists()
    expect(on()).toEqual(['a'])
    posts[0].no({ error: 'x' }, 404); await expect(a).rejects.toThrow()
    expect(on()).toEqual([])
  })
  it('途中でログアウトしたら、あとから来た答えを残さない', async () => {
    const a = tick('a')
    C.resetLocalData()
    posts[0].ok(T(1), 'a'); await a
    expect(C.checklistRuns.value).toEqual({})
  })
})

describe('圏外の✓', () => {
  const offline = async (id, state) => { const p = tick(id, state); posts.at(-1).off(); await p }

  it('エラーにせず、開き直しても残り、戻ったら押した時刻を付けて届く', async () => {
    await offline('a')
    expect(on()).toEqual(['a'])
    expect(S.pendingDetails.value[0]).toMatchObject({ label: 'ルーティン', note: '開店・A' })
    const pressed = posts[0].body.at
    await open()   // サーバーの記録にはまだ無い
    expect(on()).toEqual(['a'])
    S.resumePendingSaves(); await flush()
    expect(posts[1].url).toContain(`/store/ABCDEF/checklists/c1/runs/${day}/mark`)
    expect(posts[1].body).toMatchObject({ itemId: 'a', state: 'done', slot: '', at: pressed })
    const p = S.retryPendingSaves(); posts[1].ok(T(3), 'a'); await p
    expect(S.pendingCount.value).toBe(0)
    expect(on()).toEqual(['a'])
  })
  it('付けて外したら、最後の1つだけを送る', async () => {
    await offline('a'); await offline('a', null)
    expect(on()).toEqual([])
    expect(S.pendingCount.value).toBe(1)
    S.retryPendingSaves(); await flush()
    expect(posts).toHaveLength(3)
    expect(posts[2].body.state).toBeNull()
  })
  it('戻ってから断られたら、✓を外して知らせる', async () => {
    await offline('a')
    const p = S.retryPendingSaves(); await flush()
    posts[1].no({ error: 'この定期は終了しています' }, 409); await p; await flush()
    expect(on()).toEqual([])
    expect(S.rejectedSaves.value[0]).toMatchObject({ label: 'ルーティン', message: 'この定期は終了しています' })
  })
  it('別の人がログインしている間は送らない（ほかの人の✓にしない）。本人が戻ると送る', async () => {
    await offline('a')
    login('st2'); await open()
    expect(S.pendingCount.value).toBe(0)
    S.resumePendingSaves(); await flush()
    expect(posts).toHaveLength(1)
    login('st1'); await open()
    expect(S.resumePendingSaves()).toBe(true); await flush()
    expect(posts).toHaveLength(2)
  })
})
