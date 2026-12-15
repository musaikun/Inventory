// 品目整理の「非表示」（D-067・User 2026-12-05）。候補を選んで隠す・候補から外す、非表示中を選んで戻す
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

vi.mock('../utils/api.js', () => ({
  HTTP_BASE: '', WS_BASE: '',
  apiFetch: vi.fn(async () => ({})),
  setAuthInvalidatedHandler: vi.fn(),
}))

let app = null, host = null, cfg = null, ask = null
const tick = async () => { for (let i = 0; i < 4; i++) await nextTick() }
async function click(el) { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); await tick() }
async function check(el) { el.checked = !el.checked; el.dispatchEvent(new Event('change', { bubbles: true })); await tick() }
const btn = (root, label) => [...root.querySelectorAll('button')].find(b => b.textContent.trim().startsWith(label))
const pane = k => host.querySelector(`.hm-pane[data-k="${k}"]`)
const rowOf = (k, n) => [...pane(k).querySelectorAll('.hm-row')].find(r => r.querySelector('b').textContent === n)

async function mountPage() {
  const { default: Page } = await import('./HideManagePage.vue')
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(Page) })
  app.mount(host)
  await tick()
}

beforeEach(async () => {
  localStorage.clear()
  vi.resetModules()
  const { useConfig } = await import('../composables/useConfig.js')
  ask = await import('../composables/askConfirm.js')
  cfg = useConfig()
  cfg.setEmptyList()
  for (const n of ['トマト', '塩', 'なす', 'ごま']) cfg.addItem(n, 0, '', '個')
  cfg.hideItem('なす')
  cfg.markHideCandidate('塩', '佐藤')
  cfg.markHideCandidate('ごま', '鈴木')
})
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null })

describe('品目整理の非表示', () => {
  it('タブは 候補・非表示中（数つき）。候補には挙げた人が出る', async () => {
    await mountPage()
    expect([...host.querySelectorAll('.hm-tabs button')].map(b => b.textContent)).toEqual(['候補 2', '非表示中 1'])
    expect(rowOf('cand', '塩').textContent).toContain('佐藤')
    expect(rowOf('hidden', 'なす')).toBeTruthy()
  })

  it('候補を複数選んで非表示にすると、候補からも消える', async () => {
    await mountPage()
    await click(btn(pane('cand'), 'すべて選ぶ'))
    await click(btn(pane('cand'), '非表示にする'))
    expect(cfg.config.hiddenItems).toEqual(expect.arrayContaining(['塩', 'ごま', 'なす']))
    expect(cfg.config.hideCandidates).toEqual({})
    expect(pane('cand').textContent).toContain('非表示の候補はありません')
  })

  it('候補から外すと隠さない', async () => {
    await mountPage()
    await check(rowOf('cand', '塩').querySelector('input'))
    await click(btn(pane('cand'), '候補から外す'))
    expect(cfg.config.hiddenItems).not.toContain('塩')
    expect(cfg.config.hideCandidates['塩']).toBeUndefined()
    expect(cfg.config.hideCandidates['ごま']).toBeTruthy()
  })

  it('非表示中を選んで戻す', async () => {
    await mountPage()
    await check(rowOf('hidden', 'なす').querySelector('input'))
    await click(btn(pane('hidden'), '表示に戻す'))
    expect(cfg.config.hiddenItems).not.toContain('なす')
  })

  it('在庫が残っている品目を隠すときは確かめる。やめれば隠さない', async () => {
    localStorage.setItem((await import('../utils/storageKeys.js')).STORAGE_KEYS.history, JSON.stringify({
      s1: { sessionId: 's1', date: '2026-12-01', savedAt: '2026-12-01T01:00:00Z', items: [{ item: '塩', qty: 3, unit: '個' }] },
    }))
    vi.resetModules()
    const { useConfig } = await import('../composables/useConfig.js')
    cfg = useConfig()
    ask = await import('../composables/askConfirm.js')
    const spy = vi.spyOn(ask, 'askConfirm').mockResolvedValue(false)
    await mountPage()
    expect(rowOf('cand', '塩').querySelector('.hm-stock')?.textContent).toBe('今 3個')
    await check(rowOf('cand', '塩').querySelector('input'))
    await click(btn(pane('cand'), '非表示にする'))
    expect(spy).toHaveBeenCalled()
    expect(cfg.config.hiddenItems).not.toContain('塩')
  })
})
