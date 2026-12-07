import { describe, it, expect, vi } from 'vitest'
import { measureAppHeight, installAppHeight } from './appHeight.js'

describe('画面の高さ（--app-h）', () => {
  it('innerHeight を --app-h に入れ、大きさが変わったら測り直す', () => {
    vi.useFakeTimers()
    const win = window
    Object.defineProperty(win, 'innerHeight', { configurable: true, value: 900 })
    installAppHeight(win)
    expect(document.documentElement.style.getPropertyValue('--app-h')).toBe('900px')
    Object.defineProperty(win, 'innerHeight', { configurable: true, value: 820 })   // ナビゲーションバーの分が引かれた
    vi.advanceTimersByTime(600)
    expect(document.documentElement.style.getPropertyValue('--app-h')).toBe('820px')
    Object.defineProperty(win, 'innerHeight', { configurable: true, value: 700 })
    win.dispatchEvent(new Event('resize'))
    expect(document.documentElement.style.getPropertyValue('--app-h')).toBe('700px')
    vi.useRealTimers()
  })
  it('高さが 0 のときは入れない', () => {
    const win = { innerHeight: 0, document }
    document.documentElement.style.setProperty('--app-h', '640px')
    expect(measureAppHeight(win)).toBe(0)
    expect(document.documentElement.style.getPropertyValue('--app-h')).toBe('640px')
  })
})
