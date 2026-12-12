/**
 * 意見を集める2つのシート（App.vue から移した。TS-001 段階A）。
 * フィードバックは親の openFeedback() で開き、送ると閉じる。
 * レビューのお願いは完了ごとに checkReviewPrompt() で数え、3回目で1度だけ出す。高い評価ならもう出さない。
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

  it('レビューのお願い: 3回目の完了で出し、高い評価ならもう出さない', async () => {
    await mount()
    api.value.checkReviewPrompt()
    api.value.checkReviewPrompt()
    await nextTick()
    expect(host.querySelector('.feedback-overlay')).toBeNull()
    api.value.checkReviewPrompt()
    await nextTick()
    expect(title()).toBe('pantopsはいかがですか？')
    host.querySelectorAll('.review-star')[4].click()
    await nextTick()
    expect(title()).toBe('ありがとうございます！')
    expect(localStorage.getItem(STORAGE_KEYS.reviewPrompted)).toBe('1')
    btn('閉じる').click()
    api.value.checkReviewPrompt()
    await nextTick()
    expect(host.querySelector('.feedback-overlay')).toBeNull()
  })

  it('レビューのお願い: 低い評価なら改善点を訊く', async () => {
    localStorage.setItem(STORAGE_KEYS.completedCount, '2')
    await mount()
    api.value.checkReviewPrompt()
    await nextTick()
    host.querySelectorAll('.review-star')[1].click()
    await nextTick()
    expect(title()).toBe('改善点を教えてください')
    btn('スキップ').click()
    await nextTick()
    expect(host.querySelector('.feedback-overlay')).toBeNull()
    expect(localStorage.getItem(STORAGE_KEYS.reviewPrompted)).toBe('1')
  })
})
