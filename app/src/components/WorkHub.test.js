// 業務管理: 定期の一覧（稼働中・停止中・終了済み・検索）と1件の画面、履歴の種類、スタッフの入口
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

vi.mock('../utils/api.js', () => ({ HTTP_BASE: '', WS_BASE: '', ApiError: Error, apiFetch: vi.fn(async () => ({})), setAuthInvalidatedHandler: vi.fn() }))
let app, host, ev
const tick = async () => { for (let i = 0; i < 6; i++) await nextTick() }
const btn = t => [...host.querySelectorAll('button')].find(b => b.textContent.includes(t))
async function click(el) { el.click(); await tick() }
const names = () => [...host.querySelectorAll('.wh-card b')].map(b => b.textContent)
async function mount(props = {}) {
  localStorage.setItem('inventory_checklists_v1', JSON.stringify({ runs: {}, lists: [
    { id: 'c1', name: '開店チェック', items: [{ id: 'a', text: '照明' }], repeat: 'daily', startDate: '2026-01-01', dueTimes: [] },
    { id: 'c2', name: '棚の掃除', items: [], repeat: 'weekly', repeatDays: '1', startDate: '2026-01-01', dueTimes: [] },
    { id: 'c3', name: '夏の準備', items: [], repeat: 'daily', startDate: '2026-01-01', dueTimes: [], paused: true },
    { id: 'c4', name: '大掃除', items: [], repeat: 'none', startDate: '2026-01-05', dueTimes: [] },
  ] }))
  const { default: Hub } = await import('./WorkHub.vue')
  host = document.createElement('div'); document.body.appendChild(host); ev = []
  app = createApp({ render: () => h(Hub, { ...props, onEdit: c => ev.push(['edit', c.id]), onRecords: c => ev.push(['records', c.id]), onDays: c => ev.push(['days', c.id]), onClose: () => ev.push(['close']) }) })
  app.mount(host); await tick()
}
beforeEach(() => { localStorage.clear(); vi.resetModules() })
afterEach(() => { app?.unmount(); host?.remove(); document.body.innerHTML = '' })

describe('業務管理', () => {
  it('稼働中・停止中・終了済みに分け、名前で探せる', async () => {
    await mount()
    expect([...host.querySelectorAll('.wh-seg button')].map(b => b.textContent)).toEqual(['稼働中 2', '停止中 1', '終了済み 1'])
    expect(names()).toEqual(['開店チェック', '棚の掃除'])
    const q = host.querySelector('.wh-q'); q.value = '掃除'; q.dispatchEvent(new Event('input')); await tick()
    expect(names()).toEqual(['棚の掃除'])
    await click(btn('終了済み'))
    expect(names()).toEqual(['大掃除'])
  })
  it('押すと1件の画面。編集・実施の表・日ごとの記録へ。戻るは一覧、もう一度で閉じる', async () => {
    await mount()
    await click(btn('開店チェック'))
    await click(btn('タスク編集')); await click(btn('実施の表')); await click(btn('日ごとの記録'))
    expect(ev).toEqual([['edit', 'c1'], ['records', 'c1'], ['days', 'c1']])
    await click(btn('戻る'))
    expect(names()).toContain('開店チェック')
    await click(btn('戻る'))
    expect(ev.at(-1)).toEqual(['close'])
  })
  it('履歴で「ルーティンの実施」を選ぶと、4週間の表から1つのカレンダーへ', async () => {
    await mount({ initialTab: 'history' })
    const s = host.querySelector('[aria-label="履歴の種類"]')
    s.value = 'table'; s.dispatchEvent(new Event('change')); await tick()
    expect(host.querySelector('.rtr-sq').children).toHaveLength(28)
    await click(host.querySelector('[aria-label="開店チェックの記録"]'))
    expect(ev).toEqual([['records', 'c1']])
  })
  it('取得できなければ0件と言わず、再読み込みを出す。つながれば消える', async () => {
    const api = await import('../utils/api.js')
    api.apiFetch.mockRejectedValue(new Error('offline'))
    const S = await import('../composables/useStore.js')
    S.shopCode.value = 'T1'
    await mount()
    await vi.waitFor(() => expect(host.querySelector('.wh-miss')).not.toBeNull())
    await click(btn('停止中')); await click(btn('終了済み'))
    const q = host.querySelector('.wh-q'); q.value = 'どこにも無い'; q.dispatchEvent(new Event('input')); await tick()
    expect(host.querySelector('.wh-none')).toBeNull()
    api.apiFetch.mockImplementation(async p => (String(p).includes('/checklists') ? { ok: true, checklists: [], runs: [] } : String(p).includes('?') && /personal|groups/.test(p) ? {} : []))
    await click(btn('再読み込み'))
    await vi.waitFor(() => expect(host.querySelector('.wh-miss')).toBeNull())
  })
  it('消したルーティンは削除済みに出て、元に戻すと一覧へ帰る', async () => {
    const api = await import('../utils/api.js')
    const S = await import('../composables/useStore.js')
    S.shopCode.value = 'T1'
    api.apiFetch.mockResolvedValue(null)
    await mount({ initialTab: 'deleted' })
    const C = await import('../composables/useChecklists.js')
    api.apiFetch.mockImplementation(async (p, o) => (o?.method === 'POST' ? { ok: true, checklist: JSON.parse(o.body) } : {}))
    await C.removeChecklist('c1'); await tick()
    expect(host.querySelector('.hh-gone').textContent).toContain('ルーティン')
    expect(C.checklists.value.some(c => c.id === 'c1')).toBe(false)
    await click(btn('元に戻す'))
    await vi.waitFor(() => expect(C.checklists.value.some(c => c.id === 'c1')).toBe(true))
    expect(host.querySelector('.hh-gone')).toBeNull()
  })
})
