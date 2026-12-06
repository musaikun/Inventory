// リロードしても同じページに留まる（データ管理・履歴カレンダー・仕入れ）。
//
// このアプリはURLルーティングを持たない。行き先はブラウザの履歴に持たせた層の並び（nav.js）で決まる。
// 守りたい契約:
//   ・再読み込みは開いていた画面のまま（User 2026-12-05）
//   ・履歴が無い（アプリを開き直した）ときは、進行中セッションへ入る
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { createApp, nextTick } from 'vue'

const { apiFetchMock } = vi.hoisted(() => ({ apiFetchMock: vi.fn() }))

vi.mock('./utils/api.js', () => ({
  HTTP_BASE: 'https://worker.test',
  WS_BASE: 'wss://worker.test',
  apiFetch: apiFetchMock,
  setAuthInvalidatedHandler: vi.fn(),
}))
vi.mock('./utils/analytics.js', () => ({
  initAnalytics: vi.fn(), track: vi.fn(), resetAnalytics: vi.fn(),
}))

let app = null
let host = null

async function flush(n = 6) {
  for (let i = 0; i < n; i++) await nextTick()
}

async function mountApp({ keepHistory = false } = {}) {
  if (!keepHistory) window.history.replaceState({}, '', '/')
  const { default: App } = await import('./App.vue')
  apiFetchMock.mockImplementation((path) => {
    if (path === '/store/STOREA') return Promise.resolve({ shopCode: 'STOREA', activeRoom: null })
    if (typeof path === 'string' && (path.endsWith('/sessions') || path.endsWith('/history'))) {
      return Promise.resolve([])
    }
    return Promise.resolve({})
  })

  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp(App)
  app.mount(host)
  await flush()
  return host
}

// 実際の再読込に相当: 同じ localStorage のまま App を作り直す
async function reload() {
  app.unmount(); host.remove()
  app = null; host = null
  vi.resetModules()
  return mountApp({ keepHistory: true })
}

const button = (label) => [...host.querySelectorAll('button')].find(b => b.textContent.includes(label))
async function click(el) {
  el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  await flush()
}

const view = () => document.body.dataset.view
const _visibleSub = () => [...host.querySelectorAll('section.sub')].find(x => x.style.display !== 'none')
// 下のタブはやめた（User決定 2026-11-28）。今見ている画面: 重なっている業務・在庫、無ければホーム
const viewName = () => _visibleSub()?.getAttribute('aria-label') ?? 'ホーム'

beforeAll(async () => { await import('./App.vue'); vi.resetModules() })

beforeEach(() => {
  vi.resetModules()
  localStorage.clear(); sessionStorage.clear()
  localStorage.setItem('_auth_token', 'tok-1')
  localStorage.setItem('_auth_store_name', 'A店')
  localStorage.setItem('_shop_code', 'STOREA')
})

afterEach(() => {
  if (app) { app.unmount(); app = null }
  if (host) { host.remove(); host = null }
  window.history.replaceState({}, '', '/')
  vi.restoreAllMocks()
  vi.clearAllMocks()
})

async function seedItems() {
  const { useConfig } = await import('./composables/useConfig.js')
  const cfg = useConfig()
  cfg.setEmptyList()
  cfg.addItem('トマト', 120, '野菜', '個')
  await flush()
}

describe('再読込しても同じページに留まる', () => {
  it('入出庫の記録の画面で閉じていても、開き直すとホーム（入口を外した・2026-10-04）', async () => {
    localStorage.setItem('_last_page_v1', JSON.stringify({ view: 'movement', tab: 'out' }))
    await mountApp()
    await seedItems()
    await reload()
    expect(view()).toBe('sessions')
  }, 20000)

  // 履歴はホームの下部ナビのタブになった（2026-09-30）。再読み込みしても履歴タブのまま
  it('日誌タブ（お店のカレンダー）も再読み込みで残る', async () => {
    await mountApp()
    await seedItems()
    await click(host.querySelector('.ht-fab.cal[aria-label="カレンダーを開く"]'))
    expect(host.querySelector('.jp .jm')).not.toBeNull()

    await reload()
    expect(view()).toBe('sessions')
    expect(viewName()).toBe('業務')
    expect(host.querySelector('.jp .jm')).not.toBeNull()
  }, 20000)

  // 再読み込みは開いていた画面のまま（User 2026-12-05・nav.js）
  it('業務の一覧（とその日）・カレンダーのどちらを見ていたかも残る', async () => {
    await mountApp()
    await seedItems()
    await click(host.querySelector('.ht-fab.cal[aria-label="カレンダーを開く"]'))
    await click([...host.querySelectorAll('.jp-modes button')].find(b => b.textContent.includes('一覧')))
    expect(host.querySelector('.jp-main.list')).not.toBeNull()
    expect(window.history.state.keys[0]).toMatch(/^sub:calendar\/list\/\d{4}-\d{2}-\d{2}$/)

    await reload()
    await flush(20)
    expect(viewName()).toBe('業務')
    expect(host.querySelector('.jp-main.list')).not.toBeNull()

    await click(host.querySelector('.jp-modes [aria-label="カレンダーを開く"]') || [...host.querySelectorAll('.jp-modes button')].find(b => b.textContent.includes('カレンダー')))
    expect(host.querySelector('.jp-main.cal')).not.toBeNull()
    expect(window.history.state.keys[0]).toBe('sub:calendar/cal')
    await reload()
    await flush(20)
    expect(host.querySelector('.jp-main.cal')).not.toBeNull()
  }, 20000)

  it('設定（データ管理）も再読み込みで開いたまま', async () => {
    await mountApp()
    await seedItems()
    // 設定はタブをやめ、ホームのショートカットから開く（User決定 2026-11-27）
    expect(host.querySelector('.bnav')).toBeNull()   // 下のタブはやめた（2026-11-28）
    await click([...host.querySelectorAll('.ht-sc')].find(b => b.querySelector('b')?.textContent === '設定'))
    expect(host.querySelector('.stp .mp')).toBeTruthy()

    await reload()
    expect(view()).toBe('sessions')
    expect(host.querySelector('.stp .mp')).toBeTruthy()
  }, 20000)

  // 再読み込みは見ていた画面のまま。進行中の棚卸へは、アプリを開き直したとき（履歴が無いとき）だけ入る
  it('進行中セッションがあっても、再読み込みは見ていた画面のまま', async () => {
    await mountApp()
    await seedItems()
    await click(host.querySelector('.ht-fab.cal[aria-label="カレンダーを開く"]'))

    // 日誌を見ているあいだに、別端末などで進行中の棚卸が残った状態を作る
    localStorage.setItem('_pending_session_v1', JSON.stringify({
      id: 'sess-1', shopCode: 'STOREA', status: 'active',
      startedAt: new Date().toISOString(), itemCount: 0,
    }))

    await reload()
    expect(view()).toBe('sessions')
    expect(host.querySelector('.jp .jm')).not.toBeNull()
  }, 20000)

  it('アプリを開き直したとき（履歴が無い）は進行中セッションへ入る', async () => {
    await mountApp()
    await seedItems()
    localStorage.setItem('_pending_session_v1', JSON.stringify({
      id: 'sess-1', shopCode: 'STOREA', status: 'active',
      startedAt: new Date().toISOString(), itemCount: 0,
    }))
    app.unmount(); host.remove(); app = null; host = null
    vi.resetModules()
    await mountApp()
    expect(view()).toBe('session')
  }, 20000)

  it('ホームで再読込したらホームのまま', async () => {
    await mountApp()
    await seedItems()
    expect(view()).toBe('sessions')

    await reload()
    expect(view()).toBe('sessions')
  }, 20000)
})
