// ホームの上に重なる画面（業務・品目・在庫）の開け閉めと、途中の棚卸・発注の品目の数（REF-001。分ける前に今の動きを留める）
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { createApp, nextTick } from 'vue'

vi.mock('../utils/api.js', () => ({ HTTP_BASE: 'https://worker.test', apiFetch: vi.fn(async () => ({})), setAuthInvalidatedHandler: vi.fn() }))
const H = vi.hoisted(() => ({ sessionList: [], rooms: {}, confirm: true, asks: [] }))
vi.mock('../composables/useAuth.js', () => ({
  pinUpgrade: { value: null }, pinUpgradeOverdue: { value: false }, pinProblem: () => '', changeOwnerPin: vi.fn(),
  isAuthenticated: { value: true }, isAdmin: { value: true }, currentStaff: { value: null }, ownerName: { value: '無才' },
  can: () => true, canSeeMoney: { value: true }, canSeeReport: { value: true }, canSeeStock: { value: true }, denyMessage: p => p,
  staffNames: { value: [] }, loadStaffNames: async () => [],
  getSessions: vi.fn(async () => H.sessionList), createSession: vi.fn(), deleteSession: vi.fn(async () => ({})), updateSession: vi.fn(),
  getDiscardedSessions: vi.fn(async () => []), restoreSession: vi.fn(async () => ({ ok: false })), logout: vi.fn(),
  ROLE_LABELS: { owner: 'オーナー', admin: '管理者', shain: '社員', arbeit: 'アルバイト' },
  listStaff: vi.fn(async () => ({ staff: [], invites: [] })), createStaffInvite: vi.fn(), revokeStaffInvite: vi.fn(), staffAction: vi.fn(),
  storeName: { value: 'テスト店' }, updateStoreName: vi.fn(), updateOwnerName: vi.fn(),
}))
vi.mock('../composables/useSync.js', () => ({ fetchRoomStatus: vi.fn(async (_shop, kind) => H.rooms[kind] ?? null) }))
vi.mock('../composables/askConfirm.js', async (orig) => ({ ...(await orig()), askConfirm: async o => { H.asks.push(o); return H.confirm } }))

const now = new Date()
const iso = d => d.toISOString()
const STOCK = { id: 's1', type: 'stock', status: 'active', startedAt: iso(new Date(now - 600_000)), itemCount: 12 }
const ORDER = { id: 'o1', type: 'order', status: 'active', startedAt: iso(new Date(now - 600_000)), itemCount: 3 }
let app = null, host = null, events
async function mountPage(props = {}) {
  const { useConfig } = await import('../composables/useConfig.js')
  const cfg = useConfig()
  cfg.setEmptyList()
  cfg.addItem('トマト', 100, '野菜', '個'); cfg.addItem('豚バラ', 800, '肉', 'kg')
  const { shopCode } = await import('../composables/useStore.js')
  shopCode.value = 'SHOP1'
  const { default: Page } = await import('./SessionListPage.vue')
  host = document.createElement('div')
  document.body.appendChild(host)
  events = []
  const on = name => (...a) => events.push([name, ...a])
  app = createApp(Page, { onCalendarShown: on('calendarShown'), onBack: on('back'), ...props })
  app.mount(host)
  await tick(8)
  return host
}
const tick = async (n = 4) => { for (let i = 0; i < n; i++) { await vi.dynamicImportSettled(); await nextTick() } }
async function click(el) { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); await tick() }
const shortcut = label => [...host.querySelectorAll('.ht-grid .ht-sc')].find(b => b.querySelector('b')?.textContent === label)
const shown = () => [...host.querySelectorAll('section.sub')].filter(x => x.style.display !== 'none')
const sub = name => shown().find(x => x.getAttribute('aria-label') === name) ?? null
const openCal = () => click(host.querySelector('.ht-fab.cal[aria-label="カレンダーを開く"]'))
const wait = ms => new Promise(r => setTimeout(r, ms))

// 画面全体の最初の読み込みは数秒かかる。1件目の制限時間（5秒）に含めない
beforeAll(async () => { await import('./SessionListPage.vue') }, 60_000)
beforeEach(() => {
  localStorage.clear(); localStorage.setItem('_journal_view_v1', 'list'); sessionStorage.clear()
  vi.resetModules()
  H.sessionList = []; H.rooms = {}; H.confirm = true; H.asks = []
})
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null; document.body.innerHTML = ''; vi.unstubAllGlobals(); vi.restoreAllMocks() })

describe('業務・品目・在庫の画面を閉じる', () => {
  it('「戻る」で右へ消えてからホームに戻る（消えている間は leaving）', async () => {
    await mountPage()
    await openCal()
    const s = sub('カレンダー')
    expect(s.querySelector('.wp-kind').textContent).toBe('カレンダー')
    expect(s.classList.contains('leaving')).toBe(false)
    await click(s.querySelector('.wd-back'))
    expect(sub('カレンダー')?.classList.contains('leaving')).toBe(true)
    await wait(260); await tick()
    expect(shown()).toEqual([])
    // もう一度開くと、消えるときの印は残っていない
    await openCal()
    expect(sub('カレンダー').classList.contains('leaving')).toBe(false)
  })

  it('消えている間にほかの画面を開いたら、ホームへは戻らない', async () => {
    await mountPage()
    await openCal()
    await click(sub('カレンダー').querySelector('.wd-back'))
    await click(shortcut('品目・在庫'))
    await wait(260); await tick()
    expect(shown().map(x => x.getAttribute('aria-label'))).toEqual(['品目・在庫'])
    expect(sub('品目・在庫').classList.contains('leaving')).toBe(false)
  })

  it('動きを減らす設定なら、待たずにすぐホームへ', async () => {
    vi.stubGlobal('matchMedia', q => ({ matches: q.includes('reduce'), addEventListener() {}, removeEventListener() {} }))
    await mountPage()
    await click(shortcut('品目・在庫'))
    expect(sub('品目・在庫')).not.toBeNull()
    await click(sub('品目・在庫').querySelector('.sub-back'))
    expect(shown()).toEqual([])
  })

  it('品目・在庫に記録していない入出庫があれば確かめる。「戻らない」なら残る', async () => {
    await mountPage()
    await click(shortcut('品目・在庫'))
    await click([...host.querySelectorAll('.sp-modes button')].find(b => b.textContent === '入出庫'))
    await click(host.querySelector('[aria-label="トマトを1入れる"]'))
    H.confirm = false
    await click(sub('品目・在庫').querySelector('.sub-back'))
    expect(H.asks).toHaveLength(1)
    expect(H.asks[0].body).toContain('1品目')
    await wait(260); await tick()
    expect(sub('品目・在庫')?.classList.contains('leaving')).toBe(false)
    H.confirm = true
    await click(sub('品目・在庫').querySelector('.sub-back'))
    expect(sub('品目・在庫')?.classList.contains('leaving')).toBe(true)
    await wait(260); await tick()
    expect(shown()).toEqual([])
  })

  it('入出庫の下書きが無ければ確かめない。業務は下書きを見ない', async () => {
    await mountPage()
    await click(shortcut('品目・在庫'))
    await click(sub('品目・在庫').querySelector('.sub-back'))
    await wait(260); await tick()
    expect(H.asks).toEqual([])
    await openCal()
    await click(sub('カレンダー').querySelector('.wd-back'))
    expect(H.asks).toEqual([])
  })

  it('業務と品目・在庫は一度に1つだけ。業務を開くたびに記録を読み直す', async () => {
    await mountPage()
    expect(events.filter(e => e[0] === 'calendarShown')).toHaveLength(0)
    await openCal()
    expect(shown().map(x => x.getAttribute('aria-label'))).toEqual(['カレンダー'])
    expect(events.filter(e => e[0] === 'calendarShown')).toHaveLength(1)
  })
})

describe('途中の棚卸・発注の品目の数（業務の今日）', () => {
  it('ふつうは一覧の数', async () => {
    H.sessionList = [STOCK, ORDER]
    await mountPage()
    await openCal()
    const t = sub('カレンダー').textContent
    expect(t).toContain('12品目')
    expect(t).toContain('3品目')
  })
  it('いまつないでいる棚卸なら手元の数（0なら一覧の数）', async () => {
    H.sessionList = [STOCK]
    await mountPage({ liveSessionId: 's1', liveItemCount: 40 })
    await openCal()
    expect(sub('カレンダー').textContent).toContain('40品目')
    app.unmount(); host.remove(); app = null
    await mountPage({ liveSessionId: 's1', liveItemCount: 0 })
    await openCal()
    expect(sub('カレンダー').textContent).toContain('12品目')
    app.unmount(); host.remove(); app = null
    await mountPage({ liveSessionId: 'other', liveItemCount: 40 })
    await openCal()
    expect(sub('カレンダー').textContent).toContain('12品目')
  })
  it('ルームが開いていて同じ棚卸なら、ルームの数', async () => {
    H.sessionList = [STOCK]
    H.rooms.stock = { isActive: true, sessionId: 's1', itemCount: 25, participants: [] }
    await mountPage()
    await openCal()
    expect(sub('カレンダー').textContent).toContain('25品目')
  })
  it('ルームが閉じている・別の棚卸・数が0なら、一覧の数', async () => {
    for (const room of [{ isActive: false, sessionId: 's1', itemCount: 25 }, { isActive: true, sessionId: 'x', itemCount: 25 }, { isActive: true, sessionId: 's1', itemCount: 0 }]) {
      H.sessionList = [STOCK]; H.rooms.stock = room
      await mountPage()
      await openCal()
      expect(sub('カレンダー').textContent, JSON.stringify(room)).toContain('12品目')
      app.unmount(); host.remove(); app = null
    }
  })
})

describe('ホームの棚卸・発注のボタン（ルームの状態）', () => {
  const badge = label => shortcut(label).getAttribute('aria-label')
  it('同じセッションのルームに人がいれば「数えています」、ほかは「中断中」', async () => {
    H.sessionList = [STOCK, ORDER]
    H.rooms.stock = { isActive: true, sessionId: 's1', participants: [{ name: 'A' }] }
    H.rooms.order = { isActive: true, sessionId: 'other', participants: [{ name: 'B' }] }
    await mountPage()
    expect(badge('棚卸')).toContain('数えています')
    expect(badge('発注')).toContain('中断中')
  })
  it('ルームが閉じていれば人がいても「中断中」', async () => {
    H.sessionList = [STOCK]
    H.rooms.stock = { isActive: false, sessionId: 's1', participants: [{ name: 'A' }] }
    await mountPage()
    expect(badge('棚卸')).toContain('中断中')
  })
})
