// 店に1本の常時接続（SYNC-2）: 切符をもらってつなぎ、「変わった」で読み直す。見えない間は切る
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ref, nextTick } from 'vue'

const auth = ref(true)
const shop = ref('ABCD')
const apiFetch = vi.fn()
const pullTasks = vi.fn(async () => true)
const pullChecklists = vi.fn(async () => true)
const pullHandoffs = vi.fn(async () => true)
vi.mock('../utils/api.js', () => ({ apiFetch: (...a) => apiFetch(...a), WS_BASE: 'wss://w.test' }))
vi.mock('./useAuth.js', () => ({ isAuthenticated: auth }))
vi.mock('./useStore.js', () => ({ shopCode: shop }))
vi.mock('./useTasks.js', () => ({ pullTasks: () => pullTasks() }))
vi.mock('./useChecklists.js', () => ({ pullChecklists: () => pullChecklists() }))
vi.mock('./useHandoffs.js', () => ({ pullHandoffs: () => pullHandoffs() }))
vi.mock('./useDeviceId.js', () => ({ deviceName: { value: 'レジ横' }, actorId: () => 'dev_1' }))

const sockets = []
class FakeWS {
  constructor(url) { this.url = url; this.sent = []; this.closed = false; sockets.push(this) }
  send(m) { this.sent.push(m) }
  close() { this.closed = true }
  emit(m) { this.onmessage?.({ data: typeof m === 'string' ? m : JSON.stringify(m) }) }
}

let feed
const flush = async () => { for (let i = 0; i < 5; i++) await Promise.resolve() }
const setVisible = v => { Object.defineProperty(document, 'visibilityState', { value: v ? 'visible' : 'hidden', configurable: true }); document.dispatchEvent(new Event('visibilitychange')) }

beforeEach(async () => {
  vi.useFakeTimers()
  sockets.length = 0
  auth.value = true; shop.value = 'ABCD'
  apiFetch.mockReset(); apiFetch.mockResolvedValue({ ticket: 'tk1' })
  pullTasks.mockClear(); pullChecklists.mockClear(); pullHandoffs.mockClear()
  globalThis.WebSocket = FakeWS
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
  feed = await import('./useStoreFeed.js')
})
afterEach(() => { feed._stopStoreFeed(); vi.useRealTimers() })

describe('店の常時接続', () => {
  it('切符をもらってつなぐ。hello で両方を読み直し、changed で知らされた方だけ読み直す（続けて来ても1回）', async () => {
    feed.startStoreFeed()
    await flush()
    expect(apiFetch).toHaveBeenCalledWith('/store/ABCD/feed/ticket', { method: 'POST', body: JSON.stringify({ by: 'レジ横', byId: 'dev_1' }) })
    expect(sockets[0].url).toBe('wss://w.test/store/ABCD/feed?t=tk1')
    sockets[0].emit({ type: 'hello' })
    await vi.advanceTimersByTimeAsync(1000)
    expect(pullTasks).toHaveBeenCalledTimes(1)
    expect(pullChecklists).toHaveBeenCalledTimes(1)
    sockets[0].emit({ type: 'changed', kinds: ['tasks'] })
    sockets[0].emit({ type: 'changed', kinds: ['tasks'] })
    sockets[0].emit('pong')
    await vi.advanceTimersByTimeAsync(1000)
    expect(pullTasks).toHaveBeenCalledTimes(2)
    expect(pullChecklists).toHaveBeenCalledTimes(1)
    expect(pullHandoffs).toHaveBeenCalledTimes(1)
    sockets[0].emit({ type: 'changed', kinds: ['handoffs'] })
    await vi.advanceTimersByTimeAsync(1000)
    expect(pullHandoffs).toHaveBeenCalledTimes(2)
  })

  it('見えなくなったら切り、戻ったらつなぎ直す。切れたら間を空けてつなぎ直す', async () => {
    feed.startStoreFeed()
    await flush()
    setVisible(false)
    expect(sockets[0].closed).toBe(true)
    setVisible(true)
    await flush()
    expect(sockets.length).toBe(2)
    sockets[1].onclose?.()
    await vi.advanceTimersByTimeAsync(2100)
    await flush()
    expect(sockets.length).toBe(3)
  })

  it('この接続を持たない Worker（404）には、つなぎ直さない', async () => {
    apiFetch.mockRejectedValue(Object.assign(new Error('x'), { status: 404 }))
    feed.startStoreFeed()
    await flush()
    await vi.advanceTimersByTimeAsync(120_000)
    expect(apiFetch).toHaveBeenCalledTimes(1)
    expect(sockets.length).toBe(0)
  })

  it('段2: hello の presence で在席を持つ。ルームの知らせは聞いている画面だけへ。切れたら外す', async () => {
    const rooms = vi.fn()
    const stock = vi.fn()
    const off = feed.onFeed('rooms', rooms)
    feed.onFeed('stock', stock)
    feed.startStoreFeed()
    await flush()
    sockets[0].emit({ type: 'hello', presence: true })
    expect(feed.feedLive.value).toBe(true)
    expect(feed.feedPresence.value).toBe(true)
    await vi.advanceTimersByTimeAsync(1000)
    expect(rooms).toHaveBeenCalledTimes(1)   // つながったときも読み直す
    expect(stock).toHaveBeenCalledTimes(1)
    sockets[0].emit({ type: 'changed', kinds: ['rooms'] })
    await vi.advanceTimersByTimeAsync(1000)
    expect(rooms).toHaveBeenCalledTimes(2)
    off()
    sockets[0].emit({ type: 'changed', kinds: ['rooms'] })
    await vi.advanceTimersByTimeAsync(1000)
    expect(rooms).toHaveBeenCalledTimes(2)
    sockets[0].onclose?.()
    expect(feed.feedLive.value).toBe(false)
    expect(feed.feedPresence.value).toBe(false)
  })

  it('ログアウトしたら切る', async () => {
    feed.startStoreFeed()
    await flush()
    auth.value = false
    await nextTick(); await flush()
    expect(sockets[0].closed).toBe(true)
    expect(feed._feedState().wanted).toBe(false)
  })
})
