// 棚卸の経過の時計（composables/useSessionClock.js）。実働時間の出し方と一時停止を見る。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ref, createApp, h } from 'vue'

const m = vi.hoisted(() => ({}))
vi.mock('./useInventory.js', () => ({ useInventory: () => ({ isCompleted: m.isCompleted }) }))
const { useSessionClock } = await import('./useSessionClock.js')

let d, api, app
beforeEach(() => {
  vi.useFakeTimers()
  vi.setSystemTime(new Date('2026-12-13T00:00:00Z'))
  m.isCompleted = ref(false)
  d = { currentView: ref('session'), activeTimer: { activeMs: ref(0), lastActivityAt: ref(Date.now()) } }
  app = createApp({ setup() { api = useSessionClock(d); return () => h('div') } })
  app.mount(document.createElement('div'))
})
afterEach(() => { app.unmount(); vi.useRealTimers() })

describe('useSessionClock', () => {
  it('1分未満は出さず、分・時間で出す', () => {
    expect(api.sessionElapsed.value).toBeNull()
    d.activeTimer.activeMs.value = 65 * 60000
    expect(api.sessionElapsed.value).toBe('1時間5分')
    d.activeTimer.activeMs.value = 120 * 60000
    expect(api.sessionElapsed.value).toBe('2時間')
  })

  it('動かないまま時間が過ぎると一時停止。棚卸の外・完了後は出さない', () => {
    expect(api.sessionPaused.value).toBe(false)
    vi.advanceTimersByTime(6 * 60000)   // 15 秒ごとの時計が進む
    expect(api.sessionPaused.value).toBe(true)
    m.isCompleted.value = true
    expect(api.sessionPaused.value).toBe(false)
    expect(api.sessionElapsed.value).toBeNull()
  })
})
