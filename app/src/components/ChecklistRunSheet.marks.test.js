// 定期の1回分: 印（済み・今日はなし）を項目ごとに出し、押すと付ける・外す（外せないときは理由を出す）
import { describe, it, expect, afterEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { seen } from '../test-stubs/seen.js'

const H = vi.hoisted(() => ({ run: null, calls: [], unmark: true, fail: null }))
vi.mock('../composables/useChecklists.js', () => ({
  runOf: () => H.run,
  markChecklistItem: vi.fn(async (...a) => { H.calls.push(a.slice(2)); if (H.fail) throw H.fail }),
  canMarkChecklist: () => true,
  canUnmark: () => H.unmark,
  canEditChecklist: () => false,
  canReviseChecklist: () => false,
  canSkipRun: () => false,
  EVERY: '*',
  CL_ITEM_MAX: 30,
}))
vi.mock('../composables/useEscapeKey.js', () => ({ useEscapeKey: () => {}, useLayerWhile: () => {} }))

let app = null, host = null
const tick = async () => { for (let i = 0; i < 4; i++) await nextTick(); await new Promise(r => setTimeout(r, 0)) }
const today = (() => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` })()
async function mount(cl) {
  const { default: Sheet } = await import('./ChecklistRunSheet.vue')
  host = document.createElement('div'); document.body.appendChild(host)
  app = createApp({ render: () => h(Sheet, { cl, date: today }) }); app.mount(host); await tick()
}
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null; document.body.innerHTML = ''; H.run = null; H.calls = []; H.unmark = true; H.fail = null })

const at = new Date(2026, 11, 21, 8, 4).toISOString()
describe('印', () => {
  it('済み・今日はなし（理由）・だれがいつを出す', async () => {
    H.run = { items: [{ id: 'a', text: '床' }, { id: 'b', text: '窓' }, { id: 'c', text: '棚' }],
      marks: { a: { s: 'done', by: '田中', at }, b: { s: 'skip', by: '鈴木', at, reason: '雨' } } }
    await mount({ id: 'cl1', name: '掃除', items: [] })
    const li = document.querySelectorAll('.cr-li')
    expect(li).toHaveLength(3)
    expect(li[0].className).toContain('done')
    expect(seen(li[0].querySelector('.cr-ck'))).toBe('[check]')
    expect(li[0].querySelector('.cr-who').textContent).toContain('田中 8:04')
    expect(seen(li[1].querySelector('.cr-ck'))).toBe('[minus]')
    expect(li[1].querySelector('.cr-who').textContent).toContain('今日はなし（雨）')
    expect(li[2].className).toContain('next')
    expect(li[2].querySelector('.cr-who')).toBeNull()
    expect(document.querySelector('.cr').getAttribute('aria-label')).toBe('掃除')
  })
  it('回の記録が無い日は表の項目を出し、押すと済みにする', async () => {
    await mount({ id: 'cl1', name: '掃除', items: [{ id: 'x', text: '床' }] })
    document.querySelector('.cr-box').click(); await tick()
    expect(H.calls).toEqual([['x', 'done', '']])
  })
  it('付いた印は外す。外せないときは理由を出し、保存に失敗したら文面を出す', async () => {
    H.run = { items: [{ id: 'a', text: '床' }], marks: { a: { s: 'done', by: '田中', at } } }
    await mount({ id: 'cl1', name: '掃除' })
    document.querySelector('.cr-box').click(); await tick()
    expect(H.calls).toEqual([['a', null, '']])
    H.unmark = false
    document.querySelector('.cr-box').click(); await tick()
    expect(document.body.textContent).toContain('外せるのは、付けた人がその日のうちだけです')
    H.unmark = true; H.fail = new Error('つながりません')
    document.querySelector('.cr-box').click(); await tick()
    expect(document.body.textContent).toContain('つながりません')
  })
})
