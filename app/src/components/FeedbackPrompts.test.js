/**
 * 意見を集めるシート（App.vue から移した。TS-001 段階A）。
 * フィードバックは親の openFeedback() で開き、送ると閉じる。
 * レビューのお願いは消した（User 2026-12-13）。端末に残った値は開いたときに消す。
 */
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
vi.mock('../utils/analytics.js', () => ({ track: vi.fn() }))
import { createApp, h, ref, nextTick } from 'vue'
import { STORAGE_KEYS } from '../utils/storageKeys.js'

let app = null, host = null
const api = ref(null)

async function mount() {
  const { default: FeedbackPrompts } = await import('./FeedbackPrompts.vue')
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(FeedbackPrompts, { ref: api }) })
  app.mount(host)
  await nextTick()
}
const btn = (t) => [...host.querySelectorAll('button')].find(b => b.textContent.includes(t))
const title = () => host.querySelector('.feedback-title')?.textContent

beforeEach(() => { localStorage.clear(); vi.useFakeTimers() })
afterEach(() => { app?.unmount(); host?.remove(); app = null; vi.useRealTimers() })

describe('FeedbackPrompts', () => {
  it('はじめは何も出さない', async () => {
    await mount()
    expect(host.querySelector('.feedback-overlay')).toBeNull()
  })

  it('フィードバック: 開いて書いて送ると、お礼の後に閉じる', async () => {
    await mount()
    api.value.openFeedback()
    await nextTick()
    expect(title()).toBe('フィードバック')
    expect(btn('送信').disabled).toBe(true)
    const ta = host.querySelector('textarea')
    ta.value = '使いやすい'
    ta.dispatchEvent(new Event('input'))
    await nextTick()
    btn('送信').click()
    await nextTick()
    expect(host.textContent).toContain('ありがとうございます！')
    vi.advanceTimersByTime(2000)
    await nextTick()
    expect(host.querySelector('.feedback-overlay')).toBeNull()
  })

  it('以前のレビューのお願いが残した値を消す', async () => {
    localStorage.setItem(STORAGE_KEYS.completedCountLegacy, '2')
    localStorage.setItem(STORAGE_KEYS.reviewPromptedLegacy, '1')
    await mount()
    expect(localStorage.getItem(STORAGE_KEYS.completedCountLegacy)).toBeNull()
    expect(localStorage.getItem(STORAGE_KEYS.reviewPromptedLegacy)).toBeNull()
    expect(api.value.checkReviewPrompt).toBeUndefined()
  })
})
