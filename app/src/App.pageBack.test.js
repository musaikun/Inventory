// 戻るは常に「ひとつ前の画面」＝その画面へ来る前に居た画面へ返す。
//
// データ管理の戻り先（開いた元の画面へ返す）。
// 仕入れ → データ管理 → 戻る で仕入れではなくホームへ飛び、入り直しになっていた。
// 端末の戻るとページ内の戻るは、同じ「戻る」なので必ず同じ行き先にする。
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { createApp, nextTick } from 'vue'
import { realBack } from './test-stubs/realBack.js'

const { apiFetchMock } = vi.hoisted(() => ({ apiFetchMock: vi.fn() }))

vi.mock('./utils/api.js', () => ({
  HTTP_BASE: 'https://worker.test',
  WS_BASE: 'wss://worker.test',
  apiFetch: apiFetchMock,
  setAuthInvalidatedHandler: vi.fn(),
}))
vi.mock('./utils/analytics.js', async (orig) => ({
  ...(await orig()),
  initAnalytics: vi.fn(), track: vi.fn(), resetAnalytics: vi.fn(),
}))

let app = null
let host = null

// 設定・振り分けなどは開いたときに読む（defineAsyncComponent・PERF-01）。読み込みが済むまで待つ
async function flush(n = 6) {
  for (let i = 0; i < n; i++) { await vi.dynamicImportSettled(); await nextTick() }
}

async function mountApp() {
  window.history.replaceState({}, '', '/')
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
  await flush()
  return host
}

const view   = () => document.body.dataset.view
const button = label => [...host.querySelectorAll('button')].find(b => b.textContent.includes(label))

async function click(el) {
  el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  await flush()
}
// 端末（PWA / ブラウザ）の戻る
async function deviceBack() {
  await realBack()
  await flush()
}
// 履歴を足した回数（nav.js は層を開くとき・ホームのタップで1つ足す）
let pushSpy = null
const sentinelCount = () => pushSpy.mock.calls.length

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

// データ管理は設定に統合（2026-10-01）。設定はタブをやめ、ホームのショートカットから重ねて開く（2026-11-27）
async function openFromManage(label) {
  const sc = [...host.querySelectorAll('.ht-sc')].find(b => b.querySelector('b')?.textContent === '設定')
  if (sc) await click(sc)
  if (label === 'データ管理') return
  await click([...host.querySelectorAll('.m-card, .sl-it')].find(b => b.textContent.includes(label)))
}
const _visibleSub = () => [...host.querySelectorAll('section.sub')].find(x => x.style.display !== 'none')
// 下のタブはやめた（User決定 2026-11-28）。今見ている画面: 重なっている業務・在庫、無ければホーム
const viewName = () => _visibleSub()?.getAttribute('aria-label') ?? 'ホーム'
const activeTab = () => viewName()
describe('アプリを閉じる前に確認する', () => {
  const exitTitle = () => [...host.querySelectorAll('.name-modal-title')]
    .find(e => e.textContent.includes('アプリを終了しますか'))
  // 受け皿はタップの中で足す（操作なしで足すと Android の Chrome が読み飛ばす）。実機ではまず画面に触れている
  const tapBody = () => document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))

  it('閉じるものが無いところまで戻ると、確認を出して留まる', async () => {
    await mountApp()
    await seedItems()
    expect(view()).toBe('sessions')
    tapBody()

    // ホームが行き着く先（User決定 2026-12-04）。ランディングへは戻らない
    await deviceBack()
    expect(exitTitle()).toBeTruthy()         // いきなり離れず確認を出す
    expect(view()).toBe('sessions')          // 画面は残る
    expect(window.history.state?.root).toBeFalsy()   // 受け皿を足し直している
  }, 20000)

  it('キャンセルすると留まり、もう一度戻るとまた確認', async () => {
    await mountApp()
    await seedItems()
    tapBody()
    await deviceBack()
    expect(exitTitle()).toBeTruthy()

    await click(host.querySelector('.btn-secondary'))
    expect(exitTitle()).toBeFalsy()

    await deviceBack()
    expect(exitTitle()).toBeTruthy()
  }, 20000)

  it('確認が開いているあいだの戻るはキャンセル扱い', async () => {
    await mountApp()
    await seedItems()
    tapBody()
    await deviceBack()
    expect(exitTitle()).toBeTruthy()

    await deviceBack()
    expect(exitTitle()).toBeFalsy()          // 閉じるだけでアプリは離れない
  }, 20000)

  it('「終了する」を選ぶと履歴を戻ってアプリを離れる', async () => {
    await mountApp()
    await seedItems()
    tapBody()
    await deviceBack()

    const backSpy = vi.spyOn(window.history, 'back').mockImplementation(() => {})
    await click(host.querySelector('.exit-modal-ok'))
    expect(exitTitle()).toBeFalsy()
    await new Promise(r => setTimeout(r, 120))
    expect(backSpy.mock.calls.length).toBe(2)        // 受け皿と、その手前へ（離脱）
    backSpy.mockRestore()
  }, 20000)

  it('終了確認をやめたあとのデータ管理でも、戻るはホームへ返る', async () => {
    await mountApp()
    await seedItems()
    tapBody()
    await deviceBack()                       // 終了確認
    await click(host.querySelector('.btn-secondary'))
    await openFromManage('データ管理')
    expect(host.querySelector('.mp')).toBeTruthy()

    await deviceBack()
    expect(view()).toBe('sessions')
    expect(activeTab()).toContain('ホーム')
    expect(exitTitle()).toBeFalsy()
  }, 20000)
})

describe('振り分け画面の中でも受け皿を切らさない', () => {
  // User報告: 振り分けの中で開いて閉じてを繰り返すとアプリが閉じる。
  // 分類先ホイール・振り分け済みシートはどれも同じ view の中の出し入れなので、
  // view を見ているだけでは受け皿を積み直す機会が無い。操作（pointerdown）でも積み直す。
  async function openAssign() {
    const { useConfig } = await import('./composables/useConfig.js')
    const cfg = useConfig()
    cfg.setEmptyList()
    cfg.addItem('トマト', 120, '野菜', '個')
    cfg.setAxisName(0, '場所')
    cfg.addAxisGroup(0, '冷蔵庫')
    await flush()
    const { showAxisAssign } = await import('./composables/appMenuState.js')
    showAxisAssign.value = true
    await flush()
  }
  // 中央カードのカウント＝振り分け済みシートを開くボタン（画面内の一段深い層）
  const sheet     = () => host.querySelector('.af-sheet')
  const countBtn  = () => host.querySelector('.af-gcard.on .af-gcount')

  // 実機のタップは pointerdown → click の順に来る
  async function tap(el) {
    el.dispatchEvent(new Event('pointerdown', { bubbles: true }))
    el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await flush()
  }

  it('画面の中を開け閉めしても、戻るは毎回その一段だけを閉じる', async () => {
    await mountApp()
    await openAssign()

    for (let i = 0; i < 3; i++) {
      await tap(countBtn())
      expect(sheet()).toBeTruthy()                // 振り分け済みシートへ
      await deviceBack()
      expect(sheet()).toBeNull()                  // シートだけ閉じる
      expect(host.querySelector('.af')).toBeTruthy()   // 振り分け画面は残る
    }
  }, 20000)

  it('受け皿が失われていても、画面を触った時点で積み直す', async () => {
    await mountApp()
    await openAssign()

    // ブラウザが受け皿を読み飛ばした状況を作る（履歴の現在地に印が無い）
    window.history.replaceState({}, '', '/')
    pushSpy = vi.spyOn(window.history, 'pushState')

    await tap(countBtn())
    expect(sentinelCount()).toBeGreaterThan(0)    // 操作の時点で積み直している
    expect(sheet()).toBeTruthy()

    await deviceBack()
    expect(sheet()).toBeNull()
    expect(host.querySelector('.af')).toBeTruthy()
  }, 20000)
})

describe('戻るはひとつ前の画面へ返す', () => {
  it('設定（データ管理）→ 戻る は 設定が閉じてトップ（ホーム）', async () => {
    await mountApp()
    await seedItems()
    await openFromManage('データ管理')
    expect(host.querySelector('.stp .mp')).toBeTruthy()

    await deviceBack()
    expect(view()).toBe('sessions')
    expect(host.querySelector('.stp')).toBeNull()
    expect(activeTab()).toContain('ホーム')
  }, 20000)

})

// モーダルが出ているときの戻るは、まずモーダルを閉じる（共通・User報告 2026-10-01）。
// 以前はホームの設定タブで1項目を開いて戻ると、設定は開いたまま裏のタブが在庫へ戻った。
describe('モーダルが出ているときの戻るは、まずモーダルを閉じる', () => {
  it('設定で1項目を開いて戻る → その項目だけが閉じ、設定のまま', async () => {
    await mountApp()
    await seedItems()
    await openFromManage('表示の不具合をリセット')
    expect(host.querySelector('.modal-overlay')).toBeTruthy()

    await deviceBack()
    expect(host.querySelector('.modal-overlay')).toBeNull()
    expect(host.querySelector('.stp .manage')).toBeTruthy()
  }, 20000)

  it('設定 → 中の画面 の順に重なっても、戻るは上から1枚ずつ', async () => {
    await mountApp()
    await seedItems()
    await openFromManage('発注点')
    expect(document.body.querySelector('.ob-sheet')).toBeTruthy()
    await deviceBack()
    expect(document.body.querySelector('.ob-sheet')).toBeNull()
    expect(host.querySelector('.stp')).toBeTruthy()
    await deviceBack()
    expect(host.querySelector('.stp')).toBeNull()
  }, 20000)
})

// User報告 2026-12-05「一回分しか戻らない」: Android の Chrome は操作なしで積んだ履歴の手前を戻るで読み飛ばす。
// 履歴は層を開くとき（タップの中）に1つだけ足す。戻るの中では足さない
describe('履歴は開いた順に積み、戻るは1つ前の画面へ', () => {
  it('ホームでタップを重ねても受け皿は1つだけ', async () => {
    await mountApp()
    await seedItems()
    pushSpy = vi.spyOn(window.history, 'pushState')
    for (let i = 0; i < 3; i++) document.body.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(sentinelCount()).toBe(1)
  }, 20000)

  it('設定 → 中の画面 → 戻る → 戻る で、戻るの中では履歴を足さない', async () => {
    await mountApp()
    await seedItems()
    await openFromManage('発注点')
    pushSpy = vi.spyOn(window.history, 'pushState')
    await deviceBack()
    await deviceBack()
    expect(host.querySelector('.stp')).toBeNull()
    expect(sentinelCount()).toBe(0)
  }, 20000)
})
