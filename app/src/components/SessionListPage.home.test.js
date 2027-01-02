// ホーム（画面の再設計「表がホーム」・proposals.md 2026-09-30）。
// 起動したら品目・在庫の表。上の段は 中断中の帯 → 今日の帯 → 操作ボタン（棚卸・発注・入出庫）。
// 下部ナビは 在庫／履歴／管理。確認はブラウザの confirm ではなく下から出るシートで訊く。
import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest'
import { createApp, nextTick } from 'vue'

vi.mock('../utils/api.js', () => ({
  HTTP_BASE: 'https://worker.test',
  apiFetch: vi.fn(async () => ({})),
  setAuthInvalidatedHandler: vi.fn(),
}))
let sessionList = []
let discardedList = []
let restoreImpl = async () => ({ ok: false })
const createSession = vi.fn(async (type) => ({ id: type === 'order' ? 'ord-new' : 'stk-new', type: type ?? 'stock', status: 'active', startedAt: new Date().toISOString() }))
const deleteSession = vi.fn(async () => ({}))
vi.mock('../composables/useAuth.js', () => ({
  pinUpgrade: { value: null }, pinUpgradeOverdue: { value: false }, pinProblem: () => '', changeOwnerPin: vi.fn(),
  can: () => true, canSeeMoney: { value: true }, canSeeReport: { value: true }, canSeeStock: { value: true }, denyMessage: p => p, staffNames: { value: [] }, loadStaffNames: async () => [],
  getSessions:     vi.fn(async () => sessionList),
  createSession:   (...a) => createSession(...a),
  deleteSession:   (...a) => deleteSession(...a),
  updateSession:   vi.fn(),
  getDiscardedSessions: vi.fn(async () => discardedList),
  restoreSession:  (...a) => restoreImpl(...a),
  logout:          vi.fn(),
  isAuthenticated: { value: true },
  isAdmin:         { value: true },
  currentStaff:    { value: null }, ownerName: { value: '無才' }, storeName: { value: '本店' }, updateStoreName: vi.fn(), updateOwnerName: vi.fn(),
  ROLE_LABELS:     { owner: 'オーナー', admin: '管理者', shain: '社員', arbeit: 'アルバイト' },
  listStaff: vi.fn(async () => ({ staff: [], invites: [] })), createStaffInvite: vi.fn(), revokeStaffInvite: vi.fn(), staffAction: vi.fn(),
  storeName:       { value: 'テスト店' },
}))
vi.mock('../composables/useSync.js', () => ({ fetchRoomStatus: vi.fn(async () => null) }))

const now = new Date()
const iso = d => d.toISOString()
const DONE_TODAY = { id: 'today', type: 'stock', status: 'completed', startedAt: iso(new Date(now - 3600_000)), endedAt: iso(now) }
const ACTIVE_STOCK = { id: 's1', type: 'stock', status: 'active', startedAt: iso(new Date(now - 600_000)), itemCount: 12 }
const ACTIVE_ORDER = { id: 'o1', type: 'order', status: 'active', startedAt: iso(new Date(now - 600_000)), itemCount: 3 }

let app = null, host = null, events
async function mountPage({ items = true, props = {} } = {}) {
  const { useConfig } = await import('../composables/useConfig.js')
  const cfg = useConfig()
  cfg.setEmptyList()
  if (items) { cfg.addItem('トマト', 100, '野菜', '個'); cfg.addItem('豚バラ', 800, '肉', 'kg') }
  const { default: Page } = await import('./SessionListPage.vue')
  host = document.createElement('div')
  document.body.appendChild(host)
  events = []
  const on = name => (...a) => events.push([name, ...a])
  app = createApp(Page, {
    onStartSession: on('startSession'), onResumeSession: on('resumeSession'), onCalendarShown: on('calendarShown'),
    onDeleteSession: on('deleteSession'), onNoOpenStock: on('noOpenStock'), onOpenMaster: on('openMaster'), onOpenMovement: on('openMovement'),
    onStartPractice: on('startPractice'), onOpenFeedback: on('openFeedback'), onViewSession: on('viewSession'),
    ...props,
  })
  app.mount(host)
  for (let i = 0; i < 6; i++) await nextTick()
  return host
}
// レポート・スタッフは開いたときに読む（defineAsyncComponent・PERF-01）。読み込みが済むまで待つ
const tick = async (n = 4) => { for (let i = 0; i < n; i++) { await vi.dynamicImportSettled(); await nextTick() } }
async function click(el) { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); await tick() }
const btn = (root, label) => [...root.querySelectorAll('button')].find(b => b.textContent.includes(label))
const sheet = () => host.querySelector('.sh')
// 棚卸・発注の開始はホームのショートカットだけ（在庫タブには置かない・User決定 2026-10-10）
const shortcut = label => [...host.querySelectorAll('.ht-grid .ht-sc')].find(b => b.querySelector('b')?.textContent === label)
// 下のタブはやめた（User決定 2026-11-28）。業務・在庫はメニューから重ねて開き、「‹ ホーム」で戻る
const sub = name => [...host.querySelectorAll('section.sub')].find(x => x.getAttribute('aria-label') === name && x.style.display !== 'none') ?? null
const openSub = name => click(name === '業務' ? host.querySelector('.ht-fab.cal[aria-label="カレンダーを開く"]') : shortcut(name))
const backHome = () => click([...host.querySelectorAll('section.sub')].find(x => x.style.display !== 'none').querySelector('.sub-back, .wd-back'))
async function backHomeDone() { await backHome(); await new Promise(r => setTimeout(r, 260)); for (let i = 0; i < 4; i++) await nextTick() }

// 初回の読み込み（変換）だけで5秒を超えることがあるので、先頭のテストの時間に入れない
beforeAll(async () => { await import('./SessionListPage.vue') }, 30_000)
beforeEach(() => {
  localStorage.clear(); localStorage.setItem('_journal_view_v1', 'list'); sessionStorage.clear()
  vi.resetModules()
  sessionList = []
  createSession.mockClear(); deleteSession.mockClear()
})
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null; vi.restoreAllMocks() })

describe('ホームの骨組み', () => {
  it('今日✓を付けたあとで消した繰り返しは、ホームに残さない（User 2026-12-24）', async () => {
    const C = await import('../composables/useChecklists.js')
    const { localDateKey } = await import('../utils/localDate.js')
    const { shopCode } = await import('../composables/useStore.js')
    shopCode.value = 'T1'
    const cl = await C.saveChecklist({ name: '床の掃除', items: [], repeat: 'daily', repeatDays: null, dueTimes: [] })
    await C.markChecklistItem(cl, { date: localDateKey(), slot: '' }, '_', 'done')
    await mountPage()
    expect(host.querySelector('.ht-box.rt').textContent).toContain('床の掃除')
    await C.removeChecklist(cl.id)
    await tick()
    expect(host.querySelector('.ht-box.rt')?.textContent ?? '').not.toContain('床の掃除')
    shopCode.value = ''
  })
  it('繰り返しの欄は今日の回だけ。その場で開いて✓を付け、済んだら「完了済み」へ畳む。1回だけの表は今日のタスクに（User 2026-12-24）', async () => {
    const { localDateKey } = await import('../utils/localDate.js')
    const today = localDateKey()
    localStorage.setItem('inventory_checklists_v1', JSON.stringify({
      lists: [
        { id: 'c1', name: '開店チェック', items: [{ id: 'a', text: '照明' }, { id: 'b', text: 'レジ' }], repeat: 'daily', startDate: '2026-01-01', dueTimes: [] },
        { id: 'c2', name: '一度だけ', items: [], repeat: 'none', startDate: today, dueTimes: [] },
        { id: 'c3', name: '元栓', items: [], repeat: 'daily', startDate: '2026-01-01', dueTimes: [] },
      ],
      runs: {},
    }))
    const { shopCode } = await import('../composables/useStore.js')
    shopCode.value = 'T1'
    await mountPage()
    const box = host.querySelector('.ht-box.rt')
    const head = () => box.querySelector('.hp-h small').textContent
    expect(box.querySelector('.ht-hm'), '実施の表は業務管理の履歴へ').toBeNull()
    expect(box.textContent).not.toContain('一度だけ')
    expect(host.querySelector('.ht-box.td').textContent).toContain('一度だけ')
    expect(host.querySelector('.ht-box.td').textContent).not.toContain('開店チェック')
    expect(head()).toBe('0 / 2 済み')
    expect(box.querySelectorAll('.it').length, 'サブタスクは初めから開いておく').toBe(2)
    expect(box.querySelectorAll('.left button.ht-ck').length, 'サブタスクのある親には○を置かない（元栓の1つだけ）').toBe(1)
    await click(box.querySelector('.kids'))
    expect(box.querySelector('.kids').getAttribute('aria-expanded')).toBe('false')
    await click(box.querySelector('.kids'))
    expect(box.querySelector('.kids').getAttribute('aria-expanded')).toBe('true')
    await click(btn(box, '照明'))
    expect(head()).toBe('0 / 2 済み')
    expect(btn(box, '照明').getAttribute('aria-pressed')).toBe('true')
    await click(box.querySelector('[aria-label="元栓を済みにする"]'))
    expect(head()).toBe('1 / 2 済み')
    const left = () => box.querySelector('.left').textContent
    expect(left(), '✓が付いたのを少し見せる').toContain('元栓')
    await vi.waitFor(() => expect(left()).not.toContain('元栓'), { timeout: 3000 })
    const fin = box.querySelector('.fins')
    expect([fin.querySelector('.hs-h i').textContent, fin.querySelector('details').open, fin.textContent.includes('元栓')]).toEqual(['1', false, true])
    await click(fin.querySelector('[aria-label="元栓を済みにする"]'))   // 付け間違いは、完了済みから外す
    expect(head()).toBe('0 / 2 済み')
    expect(left()).toContain('元栓')
    await click(btn(box, 'すべての繰り返しの実施記録'))
    await vi.waitFor(() => expect(document.querySelector('.wp [data-k=table]')?.getAttribute('aria-pressed')).toBe('true'))
    shopCode.value = ''
  }, 15000)

  it('在庫は表だけ（並び替えはホームの「品目整理」・棚卸・発注の開始はホームだけ）・下のタブは無い', async () => {
    await mountPage()
    expect(host.querySelector('.sp .inventory-table, .sp table')).not.toBeNull()
    expect(host.querySelector('.sp .act')).toBeNull()
    expect(host.querySelector('.home-top .sc')).toBeNull()
    expect(shortcut('品目整理')).toBeTruthy()
    expect(shortcut('棚卸')).toBeTruthy()
    expect(shortcut('発注')).toBeTruthy()
    expect(host.querySelector('.bnav')).toBeNull()   // 下のタブはやめた。業務・在庫はメニューから（User決定 2026-11-28）
    expect(host.querySelector('.dk-bar [data-k=routine]').disabled, '繰り返しが無ければ押せない').toBe(true)
    expect(shortcut('業務'), '業務はメニューに置かない（ホームのカレンダーのボタンから・2026-12-06）').toBeUndefined()
    expect(host.querySelector('.ht-fab.cal[aria-label="カレンダーを開く"]')).toBeTruthy()
    expect(shortcut('品目・在庫')).toBeTruthy()
  }, 20_000)   // ファイルの最初のテストで、全件を並べて走らせると読み込みに5秒を超えることがある

  it('品目が無ければ（サンプルのままでも）表と操作ボタンの代わりに登録の入口', async () => {
    const { useConfig } = await import('../composables/useConfig.js')
    useConfig().resetToDefault?.()
    await mountPage({ items: false })
    expect(host.textContent).toContain('最初の品目を追加')
    expect(host.querySelector('.home-top .sc')).toBeNull()
  })

  it('アプリに戻ってきたときの一覧の読み直しでは、タブを作り直さない（入力途中のシートが消えない・User報告 2026-11-28）', async () => {
    await mountPage()
    await openSub('業務')
    const jp = host.querySelector('.jp')
    expect(jp).not.toBeNull()
    const A = await import('../composables/useAuth.js')
    let resolve
    A.getSessions.mockImplementationOnce(() => new Promise(r => { resolve = r }))
    Object.defineProperty(document, 'visibilityState', { value: 'visible', configurable: true })
    document.dispatchEvent(new Event('visibilitychange'))
    for (let i = 0; i < 4; i++) await nextTick()
    expect(host.querySelector('.jp')).toBe(jp)          // 読んでいる間も同じ画面のまま（読み込み中にしない）
    resolve([]); for (let i = 0; i < 4; i++) await nextTick()
    expect(host.querySelector('.jp')).toBe(jp)
  })

  it('業務はホームのタブ（お店のカレンダー）。レポート・設定はショートカットから重ねて開く（User決定 2026-11-27）', async () => {
    await mountPage()
    // 日誌＝お店のカレンダー（2026-10-25）。開いたら記録を取り込み直す
    await openSub('業務')
    expect(host.querySelector('.jp')).not.toBeNull()
    expect(host.querySelector('.jp .jm')).not.toBeNull()
    expect(events).toContainEqual(['calendarShown'])
    // レポート＝在庫分析。ホームのショートカットから重ねて開き、戻るで閉じる。履歴カレンダーの入口はもう無い
    await backHomeDone()
    await click(shortcut('レポート'))
    expect(host.querySelector('.rt-hist')).toBeNull()
    expect(host.querySelector('.dash-overlay')).not.toBeNull()
    expect(host.querySelector('.dash-title').textContent).toContain('レポート')
    expect(host.querySelector('.dash-overlay').textContent).not.toContain('直近の棚卸')   // 詳細で見られる情報は出さない
    await click(btn(host.querySelector('.dash-header'), '戻る'))
    expect(host.querySelector('.dash-overlay')).toBeNull()
    // 設定＝データ管理を統合（発注の設定・各種設定など）。ホームのショートカットから重ねて開く
    await click(shortcut('設定'))
    expect(host.querySelector('.stp .mp.embedded')).not.toBeNull()
    expect(host.querySelector('.stp-t').textContent).toBe('設定')
    expect(host.querySelector('.mp-header')).toBeNull()
    // 「各種設定」の中身を直接並べる（2026-10-16）
    for (const label of ['発注日・締切', '発注点', '通知', 'カレンダーの天気', '表示の不具合をリセット', 'フィードバック', 'アプリ情報']) {
      expect(host.querySelector('.mp').textContent).toContain(label)
    }
    expect(host.querySelector('.mp').textContent).not.toContain('各種設定')
    expect([...host.querySelectorAll('.mp .sl-it')].some(b => /定期|チェック表/.test(b.textContent)), '定期とチェック表はメニューへ移した').toBe(false)
    // 入出庫の記録・記録の確認は置かない（User 2026-10-04。入出庫は品目シートでその場で）。練習モードも置かない
    expect(host.querySelector('.manage').textContent).not.toContain('入出庫の記録')
    expect(host.querySelector('.manage').textContent).not.toContain('記録の確認')
    expect(host.querySelector('.manage').textContent).not.toContain('仕入れ')
    expect(host.querySelector('.manage').textContent).not.toContain('練習')
  })

  it('設定から発注基準・発注日の設定を開ける', async () => {
    await mountPage()
    await click(shortcut('設定'))
    await click(btn(host.querySelector('.manage'), '発注点'))
    expect(document.body.querySelector('.ob-sheet')).not.toBeNull()
  })
})

describe('棚卸を始める', () => {
  it('開始シートで「ひとりで／みんなで」を選ぶ。みんなでは招待する印を付けて開始する', async () => {
    await mountPage()
    await click(shortcut('棚卸'))
    expect(sheet().textContent).toContain('棚卸を始める')
    await click(btn(sheet(), '招待して始める'))
    expect(events).toContainEqual(['startSession', expect.objectContaining({ id: 'stk-new' }), 'stock', { room: true }])
  })

  it('同じ日の2回目は、ブラウザの確認ではなくシートで「続きから／新しく」を訊く', async () => {
    sessionList = [DONE_TODAY]
    await mountPage()
    const spy = vi.spyOn(window, 'confirm')
    await click(shortcut('棚卸'))
    await click(btn(sheet(), 'ひとりで始める'))
    expect(spy).not.toHaveBeenCalled()
    expect(createSession).not.toHaveBeenCalled()
    expect(sheet().textContent).toContain('今日はもう棚卸をしています')
    await click(btn(sheet(), '続きから開く'))
    expect(events).toContainEqual(['resumeSession', DONE_TODAY])
  })

  it('同じ日でも「別の棚卸として新しく始める」を選べば新しく作る', async () => {
    sessionList = [DONE_TODAY]
    await mountPage()
    await click(shortcut('棚卸'))
    await click(btn(sheet(), 'ひとりで始める'))
    await click(btn(sheet(), '別の棚卸として新しく始める'))
    expect(events).toContainEqual(['startSession', expect.objectContaining({ id: 'stk-new' }), 'stock', { room: false }])
  })

  it('開始シートに「練習してみる」は出さない', async () => {
    await mountPage()
    await click(shortcut('棚卸'))
    expect(btn(sheet(), '練習')).toBeUndefined()
  })
})

describe('発注を始める', () => {
  it('開始シートで「記録のみ（仕入先へ送信しない）」を一度はっきり言う', async () => {
    await mountPage()
    await click(shortcut('発注'))
    expect(sheet().textContent).toContain('仕入先へは送信されません')
    await click(btn(sheet(), 'ひとりで始める'))
    expect(createSession).toHaveBeenCalledWith('order')
    expect(events).toContainEqual(['startSession', expect.objectContaining({ id: 'ord-new' }), 'order', { room: false }])
  })
})

describe('中断中のセッションと破棄', () => {
  it('中断中は帯を出さず、ホームの棚卸・発注が「中断中」になり、押すと再開する', async () => {
    sessionList = [ACTIVE_STOCK, ACTIVE_ORDER]
    await mountPage()
    expect(host.querySelector('.strip')).toBeNull()
    const stock = shortcut('棚卸')
    expect(stock.querySelector('.ht-al')).not.toBeNull(); expect(stock.getAttribute('aria-label')).toContain('中断中')   // だれもルームにいない
    expect(stock.querySelector('.ht-spin')).toBeNull()
    expect(shortcut('発注').getAttribute('aria-label')).toContain('中断中')
    expect(host.querySelector('.lc')).toBeNull()   // 進行中の大きなカードは出さない（User決定 2026-10-27）
    await click(stock)
    expect(events).toContainEqual(['resumeSession', ACTIVE_STOCK])
  })

  it('棚卸の画面の ☰ から破棄してホームへ戻ると、件数を見せて確認する（ブラウザの確認は出さない）', async () => {
    sessionList = [ACTIVE_STOCK]
    const { pendingDiscardId } = await import('../composables/appMenuState.js')
    pendingDiscardId.value = 's1'
    const spy = vi.spyOn(window, 'confirm')
    await mountPage()
    expect(sheet().textContent).toContain('この棚卸を破棄しますか？')
    expect(sheet().textContent).toContain('12品目')
    expect(sheet().textContent).toContain('「棚卸」のボタンから元に戻して始められます')
    await click(btn(sheet(), '破棄する'))
    expect(spy).not.toHaveBeenCalled()
    expect(deleteSession).toHaveBeenCalledWith('s1', expect.anything())
    expect(events).toContainEqual(['deleteSession', 's1'])
  })

  it('破棄すると、その棚卸の最中に手で足した品目も消える。元に戻すと戻る（User決定 2026-10-27）', async () => {
    const { useConfig, setItemAddSession } = await import('../composables/useConfig.js')
    const { config, addItem } = useConfig()
    sessionList = [ACTIVE_STOCK]
    const { pendingDiscardId } = await import('../composables/appMenuState.js')
    pendingDiscardId.value = 's1'
    await mountPage()
    setItemAddSession('s1'); addItem('破棄テストの品目'); setItemAddSession(null)
    addItem('前からの品目')
    await click(btn(sheet(), '破棄する'))
    expect(config.order).toContain('前からの品目')
    expect(config.order).not.toContain('破棄テストの品目')
    app.unmount(); host.remove(); app = null
    sessionList = []
    discardedList = [{ id: 's1', type: 'stock', itemCount: 3, startedAt: new Date().toISOString(), restorableUntil: new Date(Date.now() + 3600_000).toISOString() }]
    restoreImpl = async (id) => ({ ok: true, session: { id, type: 'stock', status: 'active', startedAt: new Date().toISOString() }, payload: {} })
    await mountPage(); for (let i = 0; i < 8; i++) await nextTick()
    await click(shortcut('棚卸'))
    discardedList = []
    await click(btn(sheet(), '元に戻して')); for (let i = 0; i < 8; i++) await nextTick()
    expect(config.order).toContain('破棄テストの品目')
    restoreImpl = async () => ({ ok: false })
  })

  it('破棄の確認で「やめる」なら何もしない', async () => {
    sessionList = [ACTIVE_ORDER]
    const { pendingDiscardId } = await import('../composables/appMenuState.js')
    pendingDiscardId.value = 'o1'
    await mountPage()
    expect(sheet().textContent).toContain('この発注を破棄しますか？')
    await click(btn(sheet(), 'やめる'))
    expect(deleteSession).not.toHaveBeenCalled()
    expect(sheet()).toBeNull()
  })
})

describe('破棄したセッション（24時間は元に戻せる）', () => {
  const later = new Date(Date.now() + 3600_000 * 16 + 60_000).toISOString()
  const d = (id, type = 'stock') => ({ id, type, itemCount: 3, startedAt: new Date().toISOString(), restorableUntil: later })
  const flushAll = async () => { for (let i = 0; i < 8; i++) await nextTick() }

  it('ホームの上には出さず、棚卸のボタンの開始シートから元に戻して始める（残り時間つき）', async () => {
    discardedList = [d('a'), d('b', 'order')]
    restoreImpl = async (id) => ({ ok: true, session: { id, type: 'stock', status: 'active', startedAt: new Date().toISOString() }, payload: {} })
    await mountPage(); await flushAll()
    expect(host.querySelector('.strip')).toBeNull()
    await click(shortcut('棚卸'))
    const b = btn(sheet(), '元に戻して')
    expect(b.textContent).toContain('破棄した棚卸を元に戻して始める（あと16時間）')
    expect(sheet().textContent).not.toContain('破棄した発注')
    discardedList = []
    await click(b); await flushAll()
    expect(events).toContainEqual(['resumeSession', expect.objectContaining({ id: 'a' })])
    restoreImpl = async () => ({ ok: false })
  })

  it('品目0件の店でも、破棄した棚卸を開始シートから元に戻して始める（User 2027-01-01）', async () => {
    discardedList = [d('a')]
    restoreImpl = async (id) => ({ ok: true, session: { id, type: 'stock', status: 'active', startedAt: new Date().toISOString() }, payload: {} })
    await mountPage({ items: false }); await flushAll()
    await click(shortcut('棚卸'))
    expect(sheet().textContent).toContain('品目がまだありません')
    const b = btn(sheet(), '破棄した棚卸を元に戻して始める')
    discardedList = []
    await click(b); await flushAll()
    expect(events).toContainEqual(['resumeSession', expect.objectContaining({ id: 'a' })])
    restoreImpl = async () => ({ ok: false })
  })

  it('続きのある棚卸がサーバーに無ければ、手元に残った途中の数を捨てさせる（User報告 2026-10-27）', async () => {
    sessionList = []
    await mountPage(); await flushAll()
    expect(events).toContainEqual(['noOpenStock'])
    app.unmount(); host.remove(); app = null
    sessionList = [ACTIVE_STOCK]
    await mountPage(); await flushAll()
    expect(events).not.toContainEqual(['noOpenStock'])
  })

  it('破棄した発注は発注の開始シートに出る', async () => {
    discardedList = [d('b', 'order')]
    await mountPage(); await flushAll()
    await click(shortcut('発注'))
    expect(sheet().textContent).toContain('破棄した発注を元に戻して始める')
    discardedList = []
  })
})

describe('レポート（整理後）', () => {
  it('金額なしの黄色い注意は出さず、分析の月の棚卸から詳細へ行ける', async () => {
    const { STORAGE_KEYS } = await import('../utils/storageKeys.js')
    localStorage.setItem(STORAGE_KEYS.history, JSON.stringify({
      s1: { sessionId: 's1', date: '2026-09-30', savedAt: '2026-09-30T10:00:00Z', items: [{ item: 'トマト', qty: 3, unit: '個' }] },
    }))
    sessionList = [{ id: 's1', type: 'stock', status: 'completed', startedAt: '2026-09-30T05:00:00Z', endedAt: '2026-09-30T10:00:00Z' }]
    await mountPage()
    await click(shortcut('レポート'))
    expect(host.querySelector('.dash-warn')).toBeNull()
    await click(host.querySelector('.dash-open'))
    expect(events.find(e => e[0] === 'viewSession')?.[1]?.id).toBe('s1')
    sessionList = []
  })
})

describe('トップ（ホーム）とやること（User決定 2026-10-07）', () => {
  it('本日の状況: カードを押すとホームの上に詳細の画面。一覧へのリンクは無く、＋とカレンダーのボタン（User 2026-12-06）', async () => {
    const T = await import('../composables/useTasks.js')
    const { localDateKey } = await import('../utils/localDate.js')
    const t = T.addTask(localDateKey(), '揚げ油の交換', null, '23:58')
    await mountPage()
    expect(host.querySelector('.hn'), '店の今のカードは無い').toBeNull()
    expect(host.querySelector('.ht-bh-go, .ht-bh-all'), '一覧・カレンダーのリンクは無い').toBeNull()
    expect(host.querySelector('.ht-fab.add[aria-label="業務を追加"]')).not.toBeNull()
    await click(host.querySelector(`.ht-card[data-key="${t.id}"] .ht-nm`))
    expect(sub('カレンダー'), '業務の一覧は通らない').toBeNull()
    const td = document.body.querySelector('.wp')
    expect(td, 'その業務の詳細').not.toBeNull()
    expect(td.textContent).toContain('揚げ油の交換')
    await click(td.querySelector('.wd-back'))
    expect(document.body.querySelector('.wp')).toBeNull()
    await click(host.querySelector('.ht-fab.add'))
    const menu = document.body.querySelector('.wf:has(.wk-g)')
    await click(menu.querySelector('footer button'))
    expect(document.body.querySelector('.wf:has(.wk-g)')).toBeNull()
    await click(host.querySelector('.ht-fab.add'))
    await click(btn(document.body.querySelector('.wf:has(.wk-g)'), 'タスク'))
    expect(document.body.querySelector('.wf')?.getAttribute('aria-label')).toBe('タスクを追加')
  })
  it('要確認は今日の一番上に1回だけ。ほかの種類の行の！からも、その行まで送って強調する',async()=>{
    const T=await import('../composables/useTasks.js')
    const { localDateKey }=await import('../utils/localDate.js')
    const { shopCode }=await import('../composables/useStore.js')
    shopCode.value='T1'
    try {
      await mountPage()
      T.applyRemoteTasks([{id:'today',date:localDateKey(),text:'検品'},{id:'receive',date:'2000-01-02',text:'請求書'}].map(x=>({...x,
        updatedAt:'2026-01-01T00:00:00Z',assign:'person',assigneeId:'a',claimed:false,handoff:'received'})))
      await nextTick()
      const td=host.querySelector('.ht-box.td')
      expect([...td.querySelectorAll('[data-handoff]')].map(e=>e.dataset.handoff)).toEqual(['today','receive'])
      expect(td.querySelector('[data-key="today"]'),'今日の一覧と件数には出さない').toBeNull()
      expect(host.querySelector('.dk-bar [data-k=today]').textContent).toBe('0今日!')
      await click(host.querySelector('.dk-bar [data-k=past]'))
      expect(td.style.display).toBe('none')
      const scroll=vi.fn(),shake=vi.fn()
      Object.assign(Element.prototype,{scrollIntoView:scroll,animate:shake})
      vi.stubGlobal('matchMedia',()=>({matches:false}))
      await click(host.querySelector('.attention'))
      await vi.waitFor(()=>expect(scroll).toHaveBeenCalledOnce())
      expect(td.style.display).toBe('')
      expect(scroll.mock.contexts[0].dataset.handoff).toBe('receive')
      expect(scroll).toHaveBeenCalledWith(expect.objectContaining({block:'nearest'}))
      await vi.waitFor(()=>expect(shake.mock.contexts.some(e=>e.dataset.handoff==='receive')).toBe(true))
    } finally { delete Element.prototype.scrollIntoView; delete Element.prototype.animate; shopCode.value='';vi.unstubAllGlobals() }
  })
  it('1件1行: ○でその場で済み・元に戻せる。上の「残り n件」の見出しは無い（User 2026-12-06）', async () => {
    const T = await import('../composables/useTasks.js')
    const { localDateKey } = await import('../utils/localDate.js')
    const a = T.addTask(localDateKey(), '野菜の検品', null, '23:50')
    T.addTask(localDateKey(), 'ランチの仕込み', null, '23:55')
    await mountPage()
    const today = host.querySelector('.ht-today')
    expect(today.querySelector('.ht-sw'), '見せ方の切り替えは無い').toBeNull()
    expect(today.querySelector('.ht-bh, .ht-pr'), '残りの数・輪の見出しは無い').toBeNull()
    expect(today.querySelector('.ht-now')).not.toBeNull()                                // 今の時刻の線
    await click(today.querySelector(`.ht-card[data-key="${a.id}"] .ht-ck`))
    expect(T.aliveTasks.value.find(x => x.id === a.id).doneAt).toBeTruthy()
    expect(host.querySelector(`.own .ht-card[data-key="${a.id}"]`)).toBeNull()
    await click(btn(host.querySelector('.ht-undo'), '元に戻す'))
    expect(T.aliveTasks.value.find(x => x.id === a.id).doneAt).toBeNull()
  })
  it('サーバーの一覧を取り込めたら、はじめにやること（導線を決める）を管理者向けに自動で登録する（User決定 2026-11-29）', async () => {
    const api = await import('../utils/api.js')
    api.apiFetch.mockImplementation(async path => (String(path).endsWith('/tasks') ? [] : {}))
    const { shopCode } = await import('../composables/useStore.js')
    shopCode.value = 'T1'
    const T = await import('../composables/useTasks.js')
    await mountPage()
    await tick(6)
    const t = T.aliveTasks.value.find(x => x.id === 'auto_T1_route')
    expect(t?.text).toBe('棚卸の導線を決める')
    expect(t.visibility).toBe('admins')
    expect(T.aliveTasks.value.some(x => x.id === 'auto_T1_items'), '品目はあるので出さない').toBe(false)
    const bell = host.querySelector('.ht-bell')
    expect(bell.getAttribute('aria-label')).toMatch(/新しいもの/)
    await click(bell)
    expect(bell.getAttribute('aria-label'), '開いたら数は消える。中身は片づくまで残る').toBe('お知らせ')
    expect(host.querySelector('.nw').textContent, '「アプリから」の欄に出す（User 2026-12-07）').toContain('棚卸の導線を決める')
    const app = host.querySelector('.nw .app')
    expect(app.querySelector('h3').textContent, '店の人のお知らせと見出しで分ける（User 2026-12-29）').toContain('アプリから')
    expect(app.textContent, '押した先の言葉').toContain('品目整理を開く')
    await click([...app.querySelectorAll('button')].find(b => b.textContent.includes('棚卸の導線を決める')))
    expect(document.body.querySelector('.ht-sh')?.getAttribute('aria-label'), '詳細ではなく直す画面へ').toBe('品目整理')
    expect(host.querySelector('.nw'), 'お知らせは閉じる').toBeNull()
    await click(document.body.querySelector('.ht-sh [aria-label="閉じる"]'))
    expect(host.querySelector('.ht-box.td').textContent, '今日のやることには混ぜない').not.toContain('棚卸の導線を決める')
    expect(api.apiFetch.mock.calls.some(([path, o]) => /\/tasks/.test(path) && o?.method && String(o.body).includes('auto_T1_route'))).toBe(true)
    shopCode.value = ''
    api.apiFetch.mockImplementation(async () => ({}))
  })
  it('メニューの「在庫の履歴」は棚卸・発注／入出庫／店の変更。業務の履歴と削除済みは「業務管理」（User 2026-12-24）', async () => {
    const M = await import('../composables/useMovements.js')
    const T = await import('../composables/useTasks.js')
    const { localDateKey } = await import('../utils/localDate.js')
    M.useMovements().saveMovement({ type: 'in', date: localDateKey(), lines: [{ item: 'トマト', qty: 5, unit: '個' }] })
    const t = T.addTask(localDateKey(), 'ゴミ出し')
    T.removeTask(t.id)
    await mountPage()
    await click(shortcut('在庫の履歴'))
    const hh = host.querySelector('.hh')
    expect(hh).not.toBeNull()
    expect([...hh.querySelectorAll('.hh-seg button')].map(b => b.textContent)).toEqual(['棚卸', '入出庫', '店の変更'])
    expect([...hh.querySelectorAll('.hh-seg button')].map(b => b.getAttribute('aria-label') || b.textContent)).toEqual(['棚卸・発注', '入出庫', '店の変更'])
    expect(hh.querySelector('.hcp')).toBeNull()                        // カレンダーはやめた
    expect(events).toContainEqual(['calendarShown'])                  // 開いたら記録を取り込み直す
    await click(btn(hh.querySelector('.hh-seg'), '入出庫'))
    const moves = hh.querySelector('.hh-pane[data-k="moves"]')
    expect(moves.hasAttribute('inert')).toBe(false)
    expect(moves.querySelector('.hh-day h3').textContent).toContain('今日')
    expect(moves.querySelector('.hh-list').textContent).toContain('トマト')
    expect(moves.querySelector('.hh-list .ktag.in').textContent).toBe('入庫')   // 種類の色のタグ
    await click(btn(hh.querySelector('.hh-h'), '戻る'))
    expect(host.querySelector('.hh')).toBeNull()
    await click(shortcut('業務管理'))
    const wh = document.body.querySelector('.wp')
    await click(btn(wh, '完了履歴'))
    expect(wh.querySelector('.dh')).not.toBeNull()
    await click(btn(wh, '削除済み'))
    const row = wh.querySelector(`.wi[data-id="${t.id}"]`)
    expect(row.textContent).toContain('ゴミ出し')
    expect(row.textContent).toContain('タスク')
    await click(btn(row, '元に戻す'))
    expect(T.aliveTasks.value.some(x => x.id === t.id)).toBe(true)
    await click(wh.querySelector('.wd-back'))
    expect(document.body.querySelector('.wp')).toBeNull()
  })
  it('履歴は横に払っても種類が変わる（面が横につながる・D-066）', async () => {
    await mountPage()
    await click(shortcut('在庫の履歴'))
    const hh = host.querySelector('.hh')
    const track = hh.querySelector('.hh-body')
    expect([...track.querySelectorAll('.hh-pane')].map(p => p.dataset.k)).toEqual(['stock', 'moves', 'changes'])
    Object.defineProperty(track, 'clientWidth', { configurable: true, value: 360 })
    track.scrollLeft = 360 * 2
    track.dispatchEvent(new Event('scroll'))
    await new Promise(r => setTimeout(r, 120))
    await nextTick()
    expect(hh.querySelector('.hh-seg button.on').textContent).toBe('店の変更')
    expect(hh.querySelector('.hh-pane[data-k="changes"]').hasAttribute('inert')).toBe(false)
    expect(hh.querySelector('.hh-pane[data-k="stock"]').hasAttribute('inert')).toBe(true)
  })
  it('種類は5つ。下のボタンに残りの数を出し、選んだ種類だけを見せる（User 2026-12-31）', async () => {
    const T = await import('../composables/useTasks.js')
    const { localDateKey } = await import('../utils/localDate.js')
    const a = T.addTask(localDateKey(), '野菜の検品', null, '23:50')
    T.addTask(localDateKey(), '製氷機の修理', null, null, { progress: 'doing' })
    await mountPage()
    const today = host.querySelector('.ht-today')
    const tiles = () => [...host.querySelectorAll('.dk-bar button')].map(x => x.textContent)
    expect(tiles()).toEqual(['0期限超過', '1今日', '0繰り返し', '0これから', '0いつか'])
    const shown = () => [...today.querySelectorAll('[data-kind]')].filter(e => e.style.display !== 'none').map(e => e.dataset.kind)
    expect(shown()).toEqual(['today'])
    expect(today.querySelector('.hw').textContent, '何日も続く業務は、今日の一番上の「進行中」').toContain('製氷機の修理')
    expect(today.querySelector(`.ht-card[data-key="${a.id}"] .ht-nm`).textContent).toContain('野菜の検品')
  })
  it('進行中の業務も ○ で済みにできる。サブタスクが残っていれば確かめる（User 2026-12-07）', async () => {
    const T = await import('../composables/useTasks.js')
    const C = await import('../composables/askConfirm.js')
    const { localDateKey } = await import('../utils/localDate.js')
    const p = T.addTask(localDateKey(), '製氷機の修理', null, null, { progress: 'doing', steps: [{ id: 's1', text: '業者に電話', done: false }] })
    await mountPage()
    const ck = () => host.querySelector(`.hw .ht-card[data-key="${p.id}"] .ht-ck`)
    expect(ck().getAttribute('aria-label')).toBe('製氷機の修理を済みにする')
    await click(ck())
    expect(C.confirmState.value?.title).toBe('サブタスクが終わっていません')
    C.answerConfirm(false); await tick()
    expect(T.taskById(p.id).doneAt).toBeFalsy()
    await click(ck())
    C.answerConfirm(true); await tick(6)
    expect(T.taskById(p.id).doneAt).toBeTruthy()
    expect(host.querySelector('.hw')).toBeNull()
    await click(btn(host, '元に戻す'))
    expect(T.taskById(p.id).doneAt, '元に戻すで進行中へ').toBeFalsy()
  })
  it('終わる日のある業務は始める日から「進行中」。人のいる店では、引き受けるまで「引き受けられる」だけに出す（User 2027-01-02）', async () => {
    const T = await import('../composables/useTasks.js'), { staffNames } = await import('../composables/useAuth.js')
    const { localDateKey } = await import('../utils/localDate.js')
    const k = n => localDateKey(new Date(Date.now() + n * 86400_000)), t = T.addTask(k(-1), '床の張り替え', null, null, { deadline: k(2) })
    const at = () => [...host.querySelectorAll(`.ht-card[data-key="${t.id}"]`)].map(x => !!x.closest('.hw')), num = () => host.querySelector('.dk-bar [data-k=today] b').textContent
    staffNames.value = [{ id: 'a', name: '田中' }, { id: 'b', name: '佐藤' }]
    try { await mountPage(); expect(at()).toEqual([false]) } finally { staffNames.value = []; app.unmount(); app = null; host.remove() }
    await mountPage(); expect([at(), num(), host.querySelector('.hw .hb').textContent]).toEqual([[true], '0', '期限あと2日'])
  })
  it('始めた業務は、先の日の分も今日の「進行中」へ移り、これからには残らない（User 2027-01-01）', async () => {
    const T = await import('../composables/useTasks.js')
    const { localDateKey } = await import('../utils/localDate.js')
    const d = new Date(); d.setDate(d.getDate() + 3)
    const t = T.addTask(localDateKey(d), '冷蔵ケースの点検', null, '00:01')
    await mountPage()
    const num = k => host.querySelector(`.dk-bar [data-k=${k}] b`).textContent
    expect([host.querySelector('.hw'), num('today'), num('future')]).toEqual([null, '0', '1'])
    T.taskById(t.id).startedAt = new Date().toISOString(); await tick()
    expect(host.querySelector('.hw').textContent).toMatch(/^進行中 1冷蔵ケースの点検.*たった今から予定/)
    expect([num('today'), num('future'), host.querySelectorAll(`.ht-card[data-key="${t.id}"]`).length]).toEqual(['1', '0', 1])
  })
  it('今日のタスクも、サブタスクが残っていれば ○ で確かめる（UX-001）', async () => {
    const T = await import('../composables/useTasks.js'), C = await import('../composables/askConfirm.js')
    const { localDateKey } = await import('../utils/localDate.js')
    const a = T.addTask(localDateKey(), '閉店作業', null, null, { steps: [{ text: '施錠' }] })
    await mountPage()
    const card = host.querySelector(`.ht-card[data-key="${a.id}"]`)
    expect(card.querySelector('.hb').textContent).toBe('サブタスク0/1')
    await click(card.querySelector('.ht-ck'))
    expect([C.confirmState.value?.title, T.taskById(a.id).doneAt]).toEqual(['サブタスクが終わっていません', null])
    C.answerConfirm(true); await tick(6)
    expect(T.taskById(a.id).doneAt).toBeTruthy()
  })
  it('開くとトップ。期限切れは過ぎたタスクに。カレンダーのボタンで業務へ。ショートカットで各タブへ', async () => {
    const T = await import('../composables/useTasks.js')
    const { localDateKey } = await import('../utils/localDate.js')
    T.addTask('2000-01-02', '製氷機のフィルター交換')
    T.addTask(localDateKey(), '野菜の検品', null, '11:00')
    await mountPage()
    expect(host.querySelector('.ht')).not.toBeNull()
    expect(host.querySelector('.home-head')).toBeNull()          // トップは自前の見出し
    const today = host.querySelector('.ht-today')
    expect(today.textContent).toContain('日遅れ')        // 期限切れは「◯日遅れ」の札（2026-11-12）
    expect(today.textContent).toContain('野菜の検品')
    // 期限切れは「過ぎたタスク」の欄に（User 2026-12-06）。カレンダーのボタンで業務のカレンダー
    expect(today.querySelector('.ht-box.past').textContent).toContain('製氷機のフィルター交換')
    expect(today.querySelector('.ht-box.td').textContent).not.toContain('製氷機のフィルター交換')
    await click(host.querySelector('.ht-fab.cal'))
    expect(sub('カレンダー')).not.toBeNull()
    await backHomeDone()
    // メニュー: 業務・在庫（以前の下のタブ）を先頭に。レポート・設定もここから（User決定 2026-11-27・11-28）
    const sc = [...host.querySelectorAll('.ht-sc')]
    // 管理者（ここではオーナー）には「スタッフ」も（管理から移した・2026-10-14）
    expect(sc.map(b => b.querySelector('b').textContent)).toEqual(['品目・在庫', '棚卸', '発注', '品目整理', '帳票', 'データ管理', '業務管理', 'チェック表', 'スタッフ', 'レポート', '在庫の履歴', '設定', 'AI とつなぐ', 'LINE bot', 'HACCP'])
    expect([...host.querySelectorAll('.ht-menu h2')].map(h => h.textContent)).toEqual(['在庫', '業務', '記録・設定', '準備中'])   // 見出しで分ける（User 2026-12-24）。AI とつなぐは押せるまま「準備中」に（User 2027-01-01）。LINE bot・HACCP は仮（グレー・押せない・2026-11-30）
    expect(sc.slice(-2).every(b => b.disabled && b.classList.contains('soon'))).toBe(true)
    // 見出しは出さない。2画面は横に払って切り替える。右上のボタンでも（D-066）
    expect(host.querySelector('.ht-sec')).toBeNull()
    expect(host.querySelector('.ht-sw-b').textContent).toBe('メニュー')
    expect(host.querySelector('.ht-sc small')).toBeNull()   // 説明文は出さない（User決定 2026-10-26）
    await openSub('品目・在庫')
    expect(sub('品目・在庫')).not.toBeNull()
    expect(host.querySelector('.manage')?.textContent ?? '').not.toContain('招待・承認')   // 管理には置かない
  })
})

describe('UX-001 ホームの操作', () => {
  it('連続で完了すると直前の1件だけを元に戻す', async () => {
    const T = await import('../composables/useTasks.js')
    const { localDateKey } = await import('../utils/localDate.js')
    const a = T.addTask(localDateKey(), 'B 点検', null, '23:40')
    const b = T.addTask(localDateKey(), 'A 準備', null, '23:50')
    await mountPage()
    for (const t of [a,b]) await click(host.querySelector(`[data-key="${t.id}"] .ht-ck`))
    await click(host.querySelector('.ht-undo button'))
    expect(T.taskById(a.id).doneAt).toBeTruthy()
    expect(T.taskById(b.id).doneAt).toBeFalsy()
  })
  it('種類の帯は開閉しない（User 2027-01-01）。遅れは赤い件数', async () => {
    const T = await import('../composables/useTasks.js')
    T.addTask('2000-01-02', '古い請求書')
    await mountPage()
    expect(host.querySelector('.dk [aria-expanded]')).toBeNull()
    expect(host.querySelector('.dk-bar [data-k=past]').classList.contains('late')).toBe(true)
  })
  it('＋から予定を選ぶと予定の登録になっている', async () => {
    await mountPage()
    await click(host.querySelector('.ht-fab.add'))
    await click(btn(document.body.querySelector('.wf:has(.wk-g)'), '予定'))
    expect(document.body.querySelector('.wf').getAttribute('aria-label')).toBe('予定を追加')
  })
})
