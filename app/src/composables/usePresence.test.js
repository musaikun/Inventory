// 在席の知らせ: 店の常時接続（SYNC-2 段2）が在席を持つ間は送らず、切れたらまた 90秒ごとに送る
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { ref, nextTick } from 'vue'

const auth = ref(true)
const feedPresence = ref(false)
const apiFetch = vi.fn(async () => ({}))
vi.mock('../utils/api.js', () => ({ apiFetch: (...a) => apiFetch(...a) }))
vi.mock('./useAuth.js', () => ({ isAuthenticated: auth }))
vi.mock('./useStore.js', () => ({ shopCode: { value: 'ABCD' } }))
vi.mock('./useDeviceId.js', () => ({ deviceName: { value: 'レジ横' }, actorId: () => 'dev_1' }))
vi.mock('./useStoreFeed.js', () => ({ feedPresence }))

const beats = () => apiFetch.mock.calls.filter(c => c[0] === '/store/ABCD/presence' && JSON.parse(c[1].body).state === 'on').length
const flush = async () => { for (let i = 0; i < 4; i++) await Promise.resolve() }

let p
beforeEach(async () => {
  vi.useFakeTimers()
  apiFetch.mockClear(); feedPresence.value = false; auth.value = true
  Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
  p = await import('./usePresence.js')
})
afterEach(() => { p._stopPresence(); vi.useRealTimers() })

describe('在席の知らせ', () => {
  it('常時接続が在席を持てば止まり、切れたらまた送る', async () => {
    p.startPresence()
    await flush()
    expect(beats()).toBe(1)
    feedPresence.value = true
    await nextTick()
    await vi.advanceTimersByTimeAsync(200_000); await flush()
    expect(beats()).toBe(1)
    feedPresence.value = false
    await nextTick(); await flush()
    expect(beats()).toBe(2)
    await vi.advanceTimersByTimeAsync(90_000); await flush()
    expect(beats()).toBe(3)
  })
})
