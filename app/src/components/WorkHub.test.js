// 業務管理: 帯の6つの一覧、繰り返しの状態と検索、履歴の種類
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

vi.mock('../utils/api.js', () => ({ HTTP_BASE: '', WS_BASE: '', ApiError: Error, apiFetch: vi.fn(async () => ({})), setAuthInvalidatedHandler: vi.fn() }))
let app, host, ev
const tick = async () => { for (let i = 0; i < 6; i++) await nextTick() }
const btn = t => [...document.querySelectorAll('button')].find(b => b.textContent.includes(t))
async function click(el) { el.click(); await tick() }
const names = () => [...document.querySelectorAll('.wi b')].map(b => b.textContent)
async function mount(props = {}) {
  localStorage.setItem('inventory_checklists_v1', JSON.stringify({ runs: {}, lists: [
    { id: 'c1', name: '開店チェック', items: [{ id: 'a', text: '照明' }], repeat: 'daily', startDate: '2026-01-01', dueTimes: [] },
    { id: 'c2', name: '棚の掃除', items: [], repeat: 'weekly', repeatDays: '1', startDate: '2026-01-01', dueTimes: [] },
    { id: 'c3', name: '夏の準備', items: [], repeat: 'daily', startDate: '2026-01-01', dueTimes: [], paused: true },
    { id: 'c4', name: '大掃除', items: [], repeat: 'none', startDate: '2026-01-05', dueTimes: [] },
  ] }))
  const { default: Hub } = await import('./WorkHub.vue')
  host = document.createElement('div'); document.body.appendChild(host); ev = []
  app = createApp({ render: () => h(Hub, { ...props, onOpen: x => ev.push(x), onClose: () => ev.push(['close']) }) })
  app.mount(host); await tick()
}
beforeEach(() => { localStorage.clear(); vi.resetModules() })
afterEach(() => { app?.unmount(); host?.remove(); document.body.innerHTML = '' })

describe('業務管理', () => {
  it('稼働中・停止中・終了済みに分け、名前で探せる', async () => {
    await mount()
    expect([...document.querySelectorAll('[aria-label="状態"] button')].map(b => b.textContent)).toEqual(['稼働中 2', '停止中 1', '終了済み 0'])
    expect(names()).toEqual(['開店チェック', '棚の掃除'])
    const q = document.querySelector('.wh-q'); q.value = '掃除'; q.dispatchEvent(new Event('input')); await tick()
    expect(names()).toEqual(['棚の掃除'])
    await click(btn('終了済み'))
    expect(names()).toEqual([])
    // 1回だけのチェック表は「チェック表」に並べる
    await click([...document.querySelectorAll('.wd-g button')][2])
    expect(names()).toEqual(['大掃除'])
  })
  it('帯の6つで一覧を切り替える。行を押すと詳細へ、戻るで閉じる', async () => {
    await mount()
    const tiles = [...document.querySelectorAll('.wd-g button')]
    expect(tiles.map(b => b.querySelector('span').textContent)).toEqual(['お気に入り', '繰り返し', 'チェック表', '完了履歴', '自分のみ', '削除済み'])
    expect(tiles.map(b => b.getAttribute('aria-pressed'))).toEqual(['false', 'true', 'false', 'false', 'false', 'false'])
    await click(btn('開店チェック'))
    expect(ev).toEqual([{ type: 'routine', id: 'c1' }])
    const T = await import('../composables/useTemplates.js')
    await T.saveChecklistTemplate(null, '閉店チェック', [{ text: '火の元' }]).catch(() => undefined); await tick()
    await click(tiles[2])
    expect(document.querySelector('h2').textContent).toContain('チェック表')
    await click(btn('戻る'))
    expect(ev.at(-1)).toEqual(['close'])
  })
  it('履歴で「繰り返しの実施」を選ぶと、1か月の表から1つのカレンダーへ', async () => {
    await mount({ initialTab: 'done' })
    await click(document.querySelector('[aria-label="履歴の種類"] [data-k=table]'))
    expect(document.querySelector('.rtr-sq').children).toHaveLength(30)
    await click(document.querySelector('[aria-label="開店チェックの記録"]'))
    expect(ev).toEqual([{ type: 'records', id: 'c1' }])
  })
  it('取得できなければ0件と言わず、再読み込みを出す。つながれば消える', async () => {
    const api = await import('../utils/api.js')
    api.apiFetch.mockRejectedValue(new Error('offline'))
    const S = await import('../composables/useStore.js')
    S.shopCode.value = 'T1'
    await mount()
    await vi.waitFor(() => expect(document.querySelector('.wh-miss')).not.toBeNull())
    await click(btn('停止中')); await click(btn('終了済み'))
    const q = document.querySelector('.wh-q'); q.value = 'どこにも無い'; q.dispatchEvent(new Event('input')); await tick()
    expect(document.querySelector('.wp-sec > p')).toBeNull()
    api.apiFetch.mockImplementation(async p => (String(p).includes('/checklists') ? { ok: true, checklists: [], runs: [] } : String(p).includes('?') && /personal|groups/.test(p) ? {} : []))
    await click(btn('再読み込み'))
    await vi.waitFor(() => expect(document.querySelector('.wh-miss')).toBeNull())
  })
  it('消した繰り返しは削除済みに出て、元に戻すと一覧へ帰る', async () => {
    const api = await import('../utils/api.js')
    const S = await import('../composables/useStore.js')
    S.shopCode.value = 'T1'
    api.apiFetch.mockResolvedValue(null)
    await mount({ initialTab: 'deleted' })
    const C = await import('../composables/useChecklists.js')
    api.apiFetch.mockImplementation(async (p, o) => (o?.method === 'POST' ? { ok: true, checklist: JSON.parse(o.body) } : {}))
    await C.removeChecklist('c1'); await tick()
    expect(document.querySelector('.wi:has(.wi-a)').textContent).toContain('繰り返し')
    expect(C.checklists.value.some(c => c.id === 'c1')).toBe(false)
    await click(btn('元に戻す'))
    await vi.waitFor(() => expect(C.checklists.value.some(c => c.id === 'c1')).toBe(true))
    expect(document.querySelector('.wi:has(.wi-a)')).toBeNull()
  })
})
