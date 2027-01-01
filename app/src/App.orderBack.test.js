// 発注セッションから「戻る」を押したときの行き先。
//
// 画面の再設計（2026-09-30）で、発注はホームの操作ボタンから始めるようになった。
// 以前は「仕入れ」の発注タブからしか始められず、戻る先も発注タブだった。今は棚卸と同じくホームへ返す。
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

// 棚卸・発注の開始はホームのショートカットだけ（在庫タブには置かない・User決定 2026-10-10）
const shortcut = label => [...host.querySelectorAll('.ht-grid .ht-sc')].find(b => b.querySelector('b')?.textContent === label)
// ホームはいつも下にある（業務・在庫はその上に重なる・2026-11-28）ので、そのまま押せる
async function goShortcut(label) {
  return shortcut(label)
}

async function flush(n = 6) {
  for (let i = 0; i < n; i++) await nextTick()
}

async function mountApp() {
  window.history.replaceState({}, '', '/')
  const { default: App } = await import('./App.vue')
  apiFetchMock.mockImplementation((path, opts = {}) => {
    if (path === '/store/STOREA') return Promise.resolve({ shopCode: 'STOREA', activeRoom: null })
    if (path === '/store/STOREA/sessions' && opts.method === 'POST') {
      return Promise.resolve({
        id: 'ord-1', type: 'order', status: 'active', startedAt: new Date().toISOString(),
      })
    }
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

const button = (label) => [...host.querySelectorAll('button')].find(b => b.textContent.includes(label))
async function click(el) {
  el.dispatchEvent(new MouseEvent('click', { bubbles: true }))
  await flush()
}

const movementPage = () => host.querySelector('.mv')
const activeTab = () => host.querySelector('.mv-tab.on')?.textContent.trim()

// ホームの操作ボタン「発注」→ 開始シート →「ひとりで始める」
async function startOrderSession() {
  await click(await goShortcut('発注'))
  expect(host.querySelector('.sh').textContent).toContain('仕入先へは送信されません')   // 記録のみであることを開始前に言う
  await click(host.querySelector('.sh .bb.order'))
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

describe('発注セッションの戻る', () => {
  async function seed() {
    const { useConfig } = await import('./composables/useConfig.js')
    const cfg = useConfig()
    cfg.setEmptyList()
    cfg.addItem('トマト', 120, '野菜', '個')
    await flush()
  }

  it('発注もホームから始め、離れるとホームへ返る（仕入れの発注タブではない）', async () => {
    await mountApp()
    await seed()
    await startOrderSession()
    expect(movementPage()).toBeNull()

    const leave = host.querySelector('.home-btn')
    expect(leave.querySelector('svg'), 'ホームの線のアイコン').not.toBeNull()
    expect(leave.getAttribute('title')).toBe('ホームに戻る')
    // 🏠 はそのまま中断してホームへ（何も訊かない・User決定 2026-12-08）
    await click(leave)
    await flush(10)

    expect(movementPage()).toBeNull()
    expect(host.querySelector('.ht-grid')).not.toBeNull()   // ホームに戻っている
  }, 20000)

  it('棚卸セッションもホームへ返る', async () => {
    await mountApp()
    await seed()
    await click(await goShortcut('棚卸'))
    await click(host.querySelector('.sh .bb.stock'))

    const leave = host.querySelector('.home-btn')
    expect(leave.getAttribute('title')).toBe('ホームに戻る')
    await click(leave)
    await flush(10)
    expect(host.querySelector('.ht-grid')).not.toBeNull()
  }, 20000)

  it('設定に「入出庫の記録」「仕入れ」は無い（入出庫は品目シートで・2026-10-04）', async () => {
    await mountApp()
    await seed()
    // 設定はホームのショートカットから開く（タブはやめた・2026-11-27）
    await click([...host.querySelectorAll('.ht-sc')].find(b => b.querySelector('b')?.textContent === '設定'))
    expect(host.querySelector('.stp')).toBeTruthy()
    const cards = [...host.querySelectorAll('.m-card')].map(b => b.textContent)
    expect(cards.some(t => t.includes('入出庫の記録') || t.includes('仕入れ'))).toBe(false)
  }, 20000)
})

// 棚卸中・発注中の 🏠 は中断だけ。破棄は別のごみ箱ボタンから、確認を挟んで（User決定 2026-12-08）。
describe('セッションの中断・破棄', () => {
  let created = []
  async function mountWithSessions() {
    window.history.replaceState({}, '', '/')
    const { default: App } = await import('./App.vue')
    created = []
    apiFetchMock.mockImplementation((path, opts = {}) => {
      if (path === '/store/STOREA') return Promise.resolve({ shopCode: 'STOREA', activeRoom: null })
      if (path === '/store/STOREA/sessions' && opts.method === 'POST') {
        const s = { id: '11111111-1111-4111-8111-111111111111', type: 'stock', status: 'active', itemCount: 0, startedAt: new Date().toISOString() }
        created.push(s)
        return Promise.resolve(s)
      }
      if (path === '/store/STOREA/sessions') return Promise.resolve(created)
      if (typeof path === 'string' && path.endsWith('/history')) return Promise.resolve([])
      return Promise.resolve({})
    })
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp(App)
    app.mount(host)
    await flush()
    const { useConfig } = await import('./composables/useConfig.js')
    const cfg = useConfig()
    cfg.setEmptyList()
    cfg.addItem('トマト', 120, '野菜', '個')
    await flush()
  }
  it('ヘッダーに ☰ は無く、🏠 を押すとそのまま中断してホームに戻り、棚卸のボタンが「再開」になる', async () => {
    await mountWithSessions()
    await click(await goShortcut('棚卸'))
    await click(host.querySelector('.sh .bb.stock'))
    expect(host.querySelector('.am-btn')).toBeNull()
    await click(host.querySelector('.home-btn'))
    await flush(10)
    expect(document.querySelector('.leave-btn')).toBeNull()
    expect((await goShortcut('棚卸'))?.getAttribute('aria-label')).toContain('中断中')
  }, 20000)

  it('ひとりの棚卸では大きな「ルームを作成」カードを出さず、見出しの小さな「招待する」から作る', async () => {
    await mountWithSessions()
    await click(await goShortcut('棚卸'))
    await click(host.querySelector('.sh .bb.stock'))
    expect(host.querySelector('.room-cta')).toBeNull()
    expect(host.querySelector('.app-header .room-mini')?.textContent).toContain('招待する')
  }, 20000)

  it('ごみ箱は確認を挟む。やめると消さず、「破棄する」でホームへ戻って消す', async () => {
    const { confirmState, answerConfirm } = await import('./composables/askConfirm.js')
    await mountWithSessions()
    await click(await goShortcut('棚卸'))
    await click(host.querySelector('.sh .bb.stock'))
    const bin = host.querySelector('.discard-btn')
    expect(bin, '始めた人（オーナー）にはごみ箱が出る').not.toBeNull()
    const deletes = () => apiFetchMock.mock.calls.filter(([, o]) => o?.method === 'DELETE')
    // やめる → 何も消さず棚卸のまま
    await click(bin)
    expect(confirmState.value?.title).toContain('この棚卸を破棄しますか')
    answerConfirm(false); await flush(10)
    expect(host.querySelector('.discard-btn')).not.toBeNull()
    expect(deletes()).toHaveLength(0)
    // 破棄する → ホームへ戻り、確認を出し直さずに消す
    await click(host.querySelector('.discard-btn'))
    answerConfirm(true); await flush(20)
    expect(host.querySelector('.ht-grid')).not.toBeNull()
    expect(deletes().length).toBeGreaterThan(0)
  }, 20000)

  // ルームを作らなくても、名前をタップしたときと同じ「担当者ごとの変更履歴」を見られる（User 2026-10-02）
  it('ひとりの棚卸では「N / M 件入力済み」を押すと自分の変更履歴が見られる', async () => {
    await mountWithSessions()
    await click(await goShortcut('棚卸'))
    await click(host.querySelector('.sh .bb.stock'))
    const { deviceId } = await import('./composables/useDeviceId.js')
    const { addLocalAuditEntry } = await import('./composables/useSync.js')
    addLocalAuditEntry({ id: 'local-1', ingredient: 'トマト', action: 'new', delta: 5, totalQty: 5, unit: '個', enteredBy: 'テスト', enteredById: deviceId, timestamp: Date.now() })
    await flush()
    const item = host.querySelector('.progress-tap')
    expect(item).toBeTruthy()
    await click(item)
    await flush()
    expect(document.body.textContent).toContain('トマト')
  }, 20000)
})
