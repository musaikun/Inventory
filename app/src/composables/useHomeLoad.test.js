// ホームの読み込み中・取得できない・取得済みを分ける（UX-01）
import { it, expect, vi, afterEach } from 'vitest'
import { createApp, nextTick, ref } from 'vue'
const H = vi.hoisted(() => ({ tasks: true, lists: true, reconnect: null }))
vi.mock('./useTasks.js', async () => { const { notePull } = await import('./pullState.js'); return { pullTasks: vi.fn(async () => notePull('tasks', H.tasks)) } })
vi.mock('./useChecklists.js', async () => { const { notePull } = await import('./pullState.js'); return { pullChecklists: vi.fn(async () => notePull('checklists', H.lists)) } })
vi.mock('./useConnectivity.js', () => ({ onReconnect: fn => { H.reconnect = fn; return () => { H.reconnect = null } } }))
let app
async function mount(part) {
  const { useHomeLoad } = await import('./useHomeLoad.js')
  const { shopCode } = await import('./storeShopCode.js'); shopCode.value = 'SHOPAA'
  const got = vi.fn(); let r
  app = createApp({ setup() { r = useHomeLoad([part], got); return () => null } })
  app.mount(document.createElement('div')); await nextTick()
  return { r, got }
}
const settle = () => new Promise(x => setTimeout(x))
afterEach(() => { app?.unmount(); H.tasks = H.lists = true })

it('4つとも読み終えるまで読み込み中。揃ったら取得済み', async () => {
  const part = ref({ tried: false, failed: false, load: async () => {} })
  const { r, got } = await mount(part)
  expect(r.state.value).toBe('loading')
  await settle()
  expect(got).toHaveBeenCalledOnce()
  expect(r.state.value).toBe('loading')
  part.value.tried = true
  expect(r.state.value).toBe('ok')
})
it.each(['tasks', 'lists'])('%s が取れなければ取得できない。つながり直したら自分で読み直す', async k => {
  H[k] = false
  const load = vi.fn(async () => {})
  const { r } = await mount(ref({ tried: true, failed: false, load }))
  await settle()
  expect(r.state.value).toBe('failed')
  H[k] = true
  H.reconnect()
  expect(r.state.value).toBe('loading')
  await settle()
  expect(load).toHaveBeenCalledOnce()
  expect(r.state.value).toBe('ok')
})
it('自分のみ・全員完了だけが取れないときも、取得できない', async () => {
  const { r } = await mount(ref({ tried: true, failed: true, load: async () => {} }))
  await settle()
  expect(r.state.value).toBe('failed')
})
