// 品目の変更のお知らせ: 初めての端末では出さず、そのあとの変更だけ・開いたら消える・店と人ごとに覚える
import { it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
const api = vi.hoisted(() => ({ rows: [], calls: [], fail: false }))
vi.mock('./storeRequests.js', () => ({ loadChangesFromD1: vi.fn(async q => { api.calls.push(q); return api.fail ? null : { changes: api.rows.filter(r => !q.before || r.seq < q.before).slice(0, q.limit).filter(r => !r.hide) } }) }))
vi.mock('./useAuth.js', async () => { const { ref } = await import('vue'); return { currentStaff: ref(null), isAuthenticated: ref(true) } })
import { useItemNews } from './useItemNews.js'
import { shopCode } from './storeShopCode.js'
let app
const settle = async () => { for (let i = 0; i < 6; i++) { await new Promise(r => setTimeout(r)); await nextTick() } }
async function mount() { app?.unmount(); let x; app = createApp({ setup() { x = useItemNews(); return () => h('i') } }); app.mount(document.createElement('div')); await settle(); return x }
const add = (seq, by = '高木') => ({ seq, at: '2026-12-31T03:00:00.000Z', by, byId: by, id: `i${seq}`, action: 'create', changes: { name: [null, `品${seq}`] } })
beforeEach(() => { localStorage.clear(); shopCode.value = 'SHOPAA'; Object.assign(api, { rows: [add(5)], calls: [], fail: false }) })
afterEach(() => { app?.unmount(); app = null })

it('初めては出さず、あとから変わった分だけ出し、開くと消える', async () => {
  expect((await mount()).news.value).toBeNull()
  api.rows = [add(7), add(6), add(5)]
  const x = await mount()
  expect(x.news.value.title).toBe('品目の変更：新規 2')
  x.confirm(); expect(x.news.value).toBeNull()
  expect((await mount()).news.value).toBeNull()
})
it('100件を超えても続きを読む。読めないときは見たことにしない', async () => {
  await mount()
  api.rows = Array.from({ length: 150 }, (_, i) => add(155 - i)).concat(add(5))
  api.fail = true
  expect((await mount()).news.value).toBeNull()
  api.fail = false
  expect((await mount()).news.value.title).toBe('品目の変更：新規 150')
})
it('サーバーが一部を抜いて返しても、続きを読む', async () => {
  await mount()
  api.rows = Array.from({ length: 150 }, (_, i) => ({ ...add(155 - i), hide: i < 40 })).concat(add(5))
  expect((await mount()).news.value.title).toBe('品目の変更：新規 110')
})
it('別の店の分は混ざらない', async () => {
  await mount()
  api.rows = [add(9), add(5)]
  shopCode.value = 'SHOPBB'
  expect((await mount()).news.value).toBeNull()
  shopCode.value = 'SHOPAA'
  expect((await mount()).news.value.title).toBe('品目の変更：新規 1')
})
