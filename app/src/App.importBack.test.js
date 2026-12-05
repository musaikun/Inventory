import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { createApp, nextTick } from 'vue'
import { realBack } from './test-stubs/realBack.js'

// IMPORT-001: 閉じてはいけないモーダル（過去棚卸取込の結果不明・取消必須）が開いている
// あいだ、Android/PWA・ブラウザの「戻る」でも画面を切り替えないことを App 側で固定する。
//
// モーダル内の閉じるボタン・Escape・overlay だけを塞いでも、Back は App の
// `_closeTopLayer()` が直接 view を切り替えるため、子モーダルの requestClose() を
// 通らずに unmount される。そこで importBatchId と計画を失うと、サーバーに残ったかも
// しれない取込を取り消せなくなる（履歴画面に別の取消導線が無い）。
const { apiFetchMock } = vi.hoisted(() => ({ apiFetchMock: vi.fn() }))

vi.mock('./utils/api.js', () => ({
  HTTP_BASE: 'https://worker.test',
  WS_BASE: 'wss://worker.test',
  apiFetch: apiFetchMock,
  setAuthInvalidatedHandler: vi.fn(),
}))
vi.mock('./utils/analytics.js', () => ({
  initAnalytics: vi.fn(),
  track: vi.fn(),
  resetAnalytics: vi.fn(),
}))

let app = null
let host = null

async function flush(n = 4) {
  for (let i = 0; i < n; i++) await nextTick()
}

async function mountApp() {
  window.history.replaceState({}, '', '/')
  const { default: App } = await import('./App.vue')
  apiFetchMock.mockImplementation(path => {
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

function pressBrowserBack() {
  return realBack()
}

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

describe('App の Back 制御は「閉じてはいけないモーダル」を最優先で見る', () => {
  it('guard 登録中は Back で画面が変わらず、戻る操作だけを消費する', async () => {
    const el = await mountApp()
    const { registerModalBackGuard } = await import('./composables/appMenuState.js')
    const unregister = registerModalBackGuard(() => true)

    const before = el.textContent

    await pressBrowserBack()
    await flush()

    // 何も閉じていない（画面が変わらない）
    expect(el.textContent).toBe(before)
    // 戻った分の履歴を足し直している（次の Back でアプリを離れない）
    expect(window.history.state?.pt).toBe(2)

    unregister()
  }, 15000)

  it('guard を解除すれば従来どおり Back で画面が進む', async () => {
    const el = await mountApp()
    const { registerModalBackGuard } = await import('./composables/appMenuState.js')
    const unregister = registerModalBackGuard(() => true)
    unregister()

    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))   // 実機ではまず画面に触れている
    const before = el.textContent
    await pressBrowserBack()
    await flush()

    expect(el.textContent).not.toBe(before)   // 止めずに通す（ホームなので終了の確認が出る）
  }, 15000)

  it('guard が false を返すあいだは Back を止めない', async () => {
    const el = await mountApp()
    const { registerModalBackGuard } = await import('./composables/appMenuState.js')
    const unregister = registerModalBackGuard(() => false)

    document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))   // 実機ではまず画面に触れている
    const before = el.textContent
    await pressBrowserBack()
    await flush()

    expect(el.textContent).not.toBe(before)   // 止めずに通す（ホームなので終了の確認が出る）
    unregister()
  }, 15000)
})

// 画面内の「戻る」の guard は入出庫の記録の画面（MovementPage）で見ていたが、その入口を外した（User 2026-10-04）

describe('DesktopNav（1024px以上）も import中断guard を見る', () => {
  // サイドナビは背景に居る。モーダルに focus trap / inert が無いので、overlay が
  // ポインタを遮っても Tab やスクリーンリーダーから実行できる。そこで view を変えると
  // MasterManagePage / MovementPage ごと unmount され、importBatchId と計画を失う。
  //
  // jsdom は matchMedia を持たないため既定ではモバイル経路になる。desktop 相当へ mock する。
  function mockDesktop() {
    window.matchMedia = (query) => ({
      matches: query === '(min-width: 1024px)',
      media: query,
      addEventListener() {}, removeEventListener() {},
      addListener() {}, removeListener() {},
      onchange: null, dispatchEvent: () => false,
    })
  }

  afterEach(() => { delete window.matchMedia })

  it('デスクトップではサイドナビが出る（前提の確認）', async () => {
    mockDesktop()
    const el = await mountApp()
    expect(el.querySelector('.dt-nav-list')).not.toBeNull()
  }, 15000)

  // 入出庫の記録の画面（MovementPage）は入口を外した（User 2026-10-04）
})
