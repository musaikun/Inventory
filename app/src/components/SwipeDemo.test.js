// 行スワイプのお手本（User 2026-12-07）: 端末ごとに1回だけ流し、自分で消える。品目は登録しない
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

let app = null, host = null
async function mount(props = {}) {
  const { default: C } = await import('./SwipeDemo.vue')
  host = document.createElement('div'); document.body.appendChild(host)
  app = createApp({ render: () => h(C, props) }); app.mount(host)
  await nextTick()
}
function unmount() { app?.unmount(); host?.remove(); app = null }

describe('SwipeDemo', () => {
  beforeEach(async () => {
    localStorage.clear()
    ;(await import('../composables/useHints.js'))._reloadHints()
    vi.useFakeTimers()
  })
  afterEach(() => { unmount(); vi.useRealTimers() })

  it('初めは流れて、時間がたつと消える。2回目は出ない', async () => {
    await mount()
    expect(document.body.querySelector('.sd')).not.toBeNull()
    expect(document.body.textContent).toContain('あとで数える')
    vi.advanceTimersByTime(9000); await nextTick(); vi.advanceTimersByTime(500); await nextTick()
    expect(document.body.querySelector('.sd-row')).toBeNull()
    unmount()
    await mount()
    expect(document.body.querySelector('.sd')).toBeNull()
  })

  it('発注は「発注数 0」の説明で、棚卸とは別に1回', async () => {
    await mount(); unmount()
    await mount({ order: true })
    expect(document.body.textContent).toContain('発注数 0')
  })
})
