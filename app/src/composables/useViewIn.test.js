// 画面の移り変わり（composables/useViewIn.js）: 奥へ進むときだけ 0.4 秒動かす。戻る・同じ深さでは動かさない。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ref, nextTick } from 'vue'
import { useViewIn } from './useViewIn.js'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

async function go(view, to) { view.value = to; await nextTick() }

describe('useViewIn', () => {
  it('奥へ進むと 0.4 秒だけ true', async () => {
    const view = ref('sessions'), on = useViewIn(view)
    await go(view, 'session-detail')
    expect(on.value).toBe(true)
    vi.advanceTimersByTime(399)
    expect(on.value).toBe(true)
    vi.advanceTimersByTime(1)
    expect(on.value).toBe(false)
  })

  it('戻る・同じ深さでは動かさない', async () => {
    const view = ref('session-detail'), on = useViewIn(view)
    await go(view, 'sessions')
    expect(on.value).toBe(false)
    await go(view, 'auth')
    expect(on.value).toBe(false)
  })

  it('知らない画面は深さ 2 と見る', async () => {
    const view = ref('sessions'), on = useViewIn(view)
    await go(view, 'somewhere')
    expect(on.value).toBe(true)
  })
})
