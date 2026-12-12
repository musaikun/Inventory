// トースト（composables/useToast.js）: 出して、決めた時間で消える。続けて出すと前の時間は捨てる。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { useToast } from './useToast.js'

beforeEach(() => vi.useFakeTimers())
afterEach(() => vi.useRealTimers())

describe('useToast', () => {
  it('出すと文言と種類が入り、時間が来ると消える', () => {
    const t = useToast()
    t.showToast('保存しました', 1000, 'success')
    expect([t.toastShow.value, t.toastMsg.value, t.toastType.value]).toEqual([true, '保存しました', 'success'])
    vi.advanceTimersByTime(999)
    expect(t.toastShow.value).toBe(true)
    vi.advanceTimersByTime(1)
    expect(t.toastShow.value).toBe(false)
  })

  it('既定は 2.6 秒・default', () => {
    const t = useToast()
    t.showToast('a')
    expect(t.toastType.value).toBe('default')
    vi.advanceTimersByTime(2599)
    expect(t.toastShow.value).toBe(true)
    vi.advanceTimersByTime(1)
    expect(t.toastShow.value).toBe(false)
  })

  it('続けて出すと後の時間で消える', () => {
    const t = useToast()
    t.showToast('a', 1000)
    vi.advanceTimersByTime(800)
    t.showToast('b', 1000)
    vi.advanceTimersByTime(500)
    expect([t.toastShow.value, t.toastMsg.value]).toEqual([true, 'b'])
    vi.advanceTimersByTime(500)
    expect(t.toastShow.value).toBe(false)
  })

  it('呼ぶたびに別の状態', () => {
    const a = useToast(), b = useToast()
    a.showToast('x')
    expect(b.toastShow.value).toBe(false)
  })
})
