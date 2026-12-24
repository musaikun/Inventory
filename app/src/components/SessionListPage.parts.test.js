// ホーム（SessionListPage）の、まだ留めていなかった部分。分ける前に今の動きを留める（REF-001）:
// 暗証番号の6桁化の知らせ・できない操作の知らせ・開始シートの数字・破棄した品目の取り置き・設定の下（古い未完了・ログイン中・ログアウト）
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createApp, nextTick } from 'vue'

vi.mock('../utils/api.js', () => ({ HTTP_BASE: 'https://worker.test', apiFetch: vi.fn(async () => ({})), setAuthInvalidatedHandler: vi.fn() }))
const H = vi.hoisted(() => ({ sessionList: [], deny: new Set(), logout: null, refs: null }))
vi.mock('../composables/useAuth.js', async () => {
  const { ref } = await import('vue')
  H.refs = {
    pinUpgrade: ref(null), pinUpgradeOverdue: ref(false), isAuthenticated: ref(true), isAdmin: ref(true),
    currentStaff: ref(null), ownerName: ref('無才'),
  }
  H.logout = vi.fn(async () => {})
  return {
    ...H.refs,
    pinProblem: () => '', changeOwnerPin: vi.fn(),
    can: p => !H.deny.has(p), canSeeMoney: { value: true }, canSeeReport: { value: true }, denyMessage: p => `できません:${p}`,
    staffNames: { value: [] }, loadStaffNames: async () => [],
    getSessions: vi.fn(async () => H.sessionList), createSession: vi.fn(), deleteSession: vi.fn(async () => ({})), updateSession: vi.fn(),
    getDiscardedSessions: vi.fn(async () => []), restoreSession: vi.fn(async () => ({ ok: false })),
    logout: (...a) => H.logout(...a),
    ROLE_LABELS: { owner: 'オーナー', admin: '管理者', shain: '社員', arbeit: 'アルバイト' },
    listStaff: vi.fn(async () => ({ staff: [], invites: [] })), createStaffInvite: vi.fn(), revokeStaffInvite: vi.fn(), staffAction: vi.fn(),
    storeName: { value: 'テスト店' }, updateStoreName: vi.fn(), updateOwnerName: vi.fn(),
  }
})
vi.mock('../composables/useSync.js', () => ({ fetchRoomStatus: vi.fn(async () => null) }))

const now = new Date()
const iso = d => d.toISOString()
let app = null, host = null, events
async function mountPage({ items = true } = {}) {
  const { useConfig } = await import('../composables/useConfig.js')
  const cfg = useConfig()
  cfg.setEmptyList()
  if (items) { cfg.addItem('トマト', 100, '野菜', '個'); cfg.addItem('豚バラ', 800, '肉', 'kg') }
  const { default: Page } = await import('./SessionListPage.vue')
  host = document.createElement('div')
  document.body.appendChild(host)
  events = []
  const on = name => (...a) => events.push([name, ...a])
  app = createApp(Page, { onStartSession: on('startSession'), onResumeSession: on('resumeSession'), onDeleteSession: on('deleteSession'), onBack: on('back'), onNoOpenStock: on('noOpenStock') })
  app.mount(host)
  await tick(8)
  return host
}
const tick = async (n = 4) => { for (let i = 0; i < n; i++) { await vi.dynamicImportSettled(); await nextTick() } }
async function click(el) { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); await tick() }
const btn = (root, label) => [...root.querySelectorAll('button')].find(b => b.textContent.includes(label))
const sheet = () => host.querySelector('.sh')
const shortcut = label => [...host.querySelectorAll('.ht-grid .ht-sc')].find(b => b.querySelector('b')?.textContent === label)
const pinSheet = () => document.body.querySelector('form.pc[aria-label="暗証番号を6桁に"]')

beforeEach(() => {
  localStorage.clear(); sessionStorage.clear()
  vi.resetModules()
  H.sessionList = []; H.deny = new Set()
  if (H.refs) {
    H.refs.pinUpgrade.value = null; H.refs.pinUpgradeOverdue.value = false; H.refs.isAuthenticated.value = true
    H.refs.isAdmin.value = true; H.refs.currentStaff.value = null; H.refs.ownerName.value = '無才'
  }
})
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null; document.body.innerHTML = ''; vi.useRealTimers(); vi.restoreAllMocks() })

describe('暗証番号を6桁に（D-036）', () => {
  it('4桁の店には知らせる。「あとで」はその日だけ出さない', async () => {
    await mountPage()
    expect(pinSheet()).toBeNull()
    H.refs.pinUpgrade.value = { deadline: '2026-12-31' }; await tick()
    expect(pinSheet()).not.toBeNull()
    await click(btn(pinSheet(), 'あとで'))
    expect(pinSheet()).toBeNull()
    const { STORAGE_KEYS } = await import('../utils/storageKeys.js')
    const { localDateKey } = await import('../utils/localDate.js')
    expect(localStorage.getItem(STORAGE_KEYS.pinPromptSnooze)).toBe(localDateKey())
    app.unmount(); host.remove(); app = null
    await mountPage()
    expect(pinSheet(), '同じ日はもう出さない').toBeNull()
  })
  it('期限を過ぎたら「あとで」の日でも出す', async () => {
    const { STORAGE_KEYS } = await import('../utils/storageKeys.js')
    const { localDateKey } = await import('../utils/localDate.js')
    localStorage.setItem(STORAGE_KEYS.pinPromptSnooze, localDateKey())
    H.refs.pinUpgrade.value = { deadline: '2026-12-01' }
    await mountPage()
    expect(pinSheet()).toBeNull()
    H.refs.pinUpgradeOverdue.value = true; await tick()
    expect(pinSheet()).not.toBeNull()
  })
  it('ログインしていなければ出さない', async () => {
    H.refs.isAuthenticated.value = false
    H.refs.pinUpgrade.value = { deadline: '2026-12-31' }
    await mountPage()
    expect(pinSheet()).toBeNull()
  })
  it('ログアウトしたら閉じる。変え終えて知らせが消えても、開いたままにする', async () => {
    H.refs.pinUpgrade.value = { deadline: '2026-12-31' }
    await mountPage()
    expect(pinSheet()).not.toBeNull()
    H.refs.pinUpgrade.value = null; await tick()
    expect(document.body.querySelector('form.pc'), '「変えました」を見せる間は閉じない').not.toBeNull()
    H.refs.isAuthenticated.value = false; await tick()
    expect(document.body.querySelector('form.pc')).toBeNull()
  })
})

describe('できない操作', () => {
  it('押した時点で止めて、理由を少しの間だけ出す', async () => {
    H.deny = new Set(['stock.start'])
    await mountPage()
    vi.useFakeTimers()
    await click(shortcut('棚卸'))
    expect(sheet()).toBeNull()
    const toast = document.body.querySelector('.toast[data-type="warning"]')
    expect(toast.textContent).toBe('できません:stock.start')
    vi.advanceTimersByTime(3100); await tick()
    const t = document.body.querySelector('.toast')
    expect(t.className).not.toContain('toast-leave')
    vi.advanceTimersByTime(200); await tick()
    expect(t.className, '消えていく').toContain('toast-leave')
  })
  it('発注も止める', async () => {
    H.deny = new Set(['order.start'])
    await mountPage()
    await click(shortcut('発注'))
    expect(sheet()).toBeNull()
    expect(document.body.querySelector('.toast').textContent).toBe('できません:order.start')
  })
})

describe('開始シートの数字', () => {
  it('棚卸: 前回（いちばん新しい完了の日）と数える品目の数', async () => {
    H.sessionList = [
      { id: 'c1', type: 'stock', status: 'completed', startedAt: '2026-11-02T09:00:00', endedAt: '2026-11-02T10:00:00' },
      { id: 'c2', type: 'stock', status: 'completed', startedAt: '2026-11-20T09:00:00', endedAt: '2026-11-20T10:00:00' },
      { id: 'c3', type: 'order', status: 'completed', startedAt: '2026-11-25T09:00:00', endedAt: '2026-11-25T10:00:00' },
    ]
    await mountPage()
    await click(shortcut('棚卸'))
    const info = sheet().querySelector('.info').textContent
    expect(info).toContain('前回11/20（金）')
    expect(info).toContain('数える品目2')
  })
  it('棚卸: 前回が無ければ「まだありません」', async () => {
    await mountPage()
    await click(shortcut('棚卸'))
    expect(sheet().querySelector('.info').textContent).toContain('前回まだありません')
  })
  it('発注: 今日の発注日（名前と締切）を並べる。無ければ「なし」', async () => {
    const { useConfig } = await import('../composables/useConfig.js')
    await mountPage()
    await click(shortcut('発注'))
    expect(sheet().querySelector('.info').textContent).toContain('今日の発注日なし')
    expect(sheet().querySelector('.info').textContent).toContain('要補充0品目')
    await click(host.querySelector('.sh-bg'))
    expect(sheet()).toBeNull()
    const dow = new Date().getDay()
    useConfig().config.orderSchedules = [
      { name: '八百屋', days: [dow], deadline: '15:00' },
      { name: '', days: [dow], deadline: '09:00' },
      { name: '肉屋', days: [(dow + 1) % 7], deadline: '10:00' },
    ]
    await click(shortcut('発注'))
    expect(sheet().querySelector('.info').textContent).toContain('今日の発注日八百屋（15:00締切）・発注2（09:00締切）')
    expect(sheet().querySelector('.info').textContent, '今日でない発注日は出さない').not.toContain('肉屋')
    expect(shortcut('発注').querySelector('.ht-bd').textContent, 'ホームのボタンにいちばん早い締切').toBe('09:00')
  })
})

describe('破棄した品目の取り置き', () => {
  it('26時間を過ぎた取り置きは開いたときに捨てる（それより新しいものと、ほかの鍵は残す）', async () => {
    const { STORAGE_KEYS } = await import('../utils/storageKeys.js')
    const k = id => `${STORAGE_KEYS.discardedItemsPrefix}${id}`
    localStorage.setItem(k('old'), JSON.stringify({ at: Date.now() - 27 * 3600_000, items: [] }))
    localStorage.setItem(k('new'), JSON.stringify({ at: Date.now() - 25 * 3600_000, items: [] }))
    localStorage.setItem(k('noat'), JSON.stringify({ items: [] }))
    localStorage.setItem('other_key', '1')
    await mountPage()
    expect(localStorage.getItem(k('old'))).toBeNull()
    expect(localStorage.getItem(k('noat')), '時刻の無いものは古いとみなす').toBeNull()
    expect(localStorage.getItem(k('new'))).not.toBeNull()
    expect(localStorage.getItem('other_key')).toBe('1')
  })
  it('壊れた取り置きがあっても開ける', async () => {
    const { STORAGE_KEYS } = await import('../utils/storageKeys.js')
    localStorage.setItem(`${STORAGE_KEYS.discardedItemsPrefix}bad`, '{')
    await mountPage()
    expect(shortcut('棚卸')).toBeTruthy()
  })
})

describe('設定の下', () => {
  const openSettings = () => click(shortcut('設定'))
  it('古い未完了の棚卸を並べ、再開・破棄できる（いちばん新しいものは主なので出さない）', async () => {
    H.sessionList = [
      { id: 'new', type: 'stock', status: 'active', startedAt: iso(new Date(now - 60_000)), itemCount: 1 },
      { id: 'old', type: 'stock', status: 'active', startedAt: '2026-11-03T07:04:00', itemCount: 5 },
    ]
    await mountPage()
    await openSettings()
    const rows = host.querySelectorAll('.m-old')
    expect(rows.length).toBe(1)
    expect(host.querySelector('.m-h').textContent).toBe('その他の未完了（古い）')
    expect(rows[0].textContent).toContain('11/3 07:04 開始 ・ 5品目')
    await click(btn(rows[0], '再開'))
    expect(events).toContainEqual(['resumeSession', expect.objectContaining({ id: 'old' })])
  })
  it('古い未完了の破棄は確認を出す', async () => {
    H.sessionList = [
      { id: 'new', type: 'stock', status: 'active', startedAt: iso(new Date(now - 60_000)), itemCount: 1 },
      { id: 'old', type: 'stock', status: 'active', startedAt: '2026-11-03T07:04:00', itemCount: 5 },
    ]
    await mountPage()
    await openSettings()
    await click(btn(host.querySelector('.m-old'), '破棄'))
    expect(sheet().textContent).toContain('この棚卸を破棄しますか？')
    expect(sheet().textContent).toContain('入力済みの 5品目')
  })
  it('未完了が1つだけなら見出しも出さない', async () => {
    H.sessionList = [{ id: 'new', type: 'stock', status: 'active', startedAt: iso(new Date(now - 60_000)), itemCount: 1 }]
    await mountPage()
    await openSettings()
    expect(host.querySelector('.m-old')).toBeNull()
    expect(host.querySelector('.m-h')).toBeNull()
  })
  it('ログイン中の人: オーナーは名前（無ければ「オーナー」）、スタッフは名前と役割のみ', async () => {
    await mountPage()
    await openSettings()
    expect(host.querySelector('.m-who').textContent).toBe('ログイン中：無才（オーナー）')
    expect(host.querySelector('.m-who-note')).toBeNull()
    H.refs.ownerName.value = ''; await tick()
    expect(host.querySelector('.m-who').textContent).toBe('ログイン中：オーナー（オーナー）')
    H.refs.currentStaff.value = { name: '佐藤', role: 'arbeit' }; await tick()
    expect(host.querySelector('.m-who').textContent).toBe('ログイン中：佐藤（アルバイト）')
    expect(host.textContent).not.toContain('アプリを開いている時間は、管理者から見えます')
  })
  it('ログアウトは確かめてから。やめれば何もしない', async () => {
    await mountPage()
    await openSettings()
    await click(host.querySelector('.m-logout'))
    const { confirmState } = await import('../composables/askConfirm.js')
    expect(confirmState.value.title).toBe('ログアウトしますか？')
    confirmState.value.resolve(false); confirmState.value = null; await tick()
    expect(H.logout).not.toHaveBeenCalled()
    await click(host.querySelector('.m-logout'))
    confirmState.value.resolve(true); confirmState.value = null; await tick()
    expect(H.logout).toHaveBeenCalled()
    expect(events).toContainEqual(['back'])
  })
  it('ログインしていなければ、ログイン中・ログアウトを出さない', async () => {
    await mountPage()
    H.refs.isAuthenticated.value = false; await tick()
    await openSettings()
    expect(host.querySelector('.m-who')).toBeNull()
    expect(host.querySelector('.m-logout')).toBeNull()
  })
})

describe('業務の追加からチェック表の編集へ行って戻る（User 2026-11-10）', () => {
  const ta = () => document.body.querySelector('.ta')
  const ct = () => document.body.querySelector('.ct')
  it('打った中身ごと追加へ戻る', async () => {
    await mountPage()
    const b = t => [...document.body.querySelectorAll('button')].find(x => x.textContent.trim().includes(t))
    await click(host.querySelector('.ht-fab.add'))
    await click(b('タスク'))
    const name = ta().querySelector('.ta-name')
    name.value = '開店準備'; name.dispatchEvent(new Event('input')); await tick()
    await click(b('詳細設定'))
    await click(ta().querySelector('[data-row="list"]'))
    await click(ta().querySelector('.ta-manage'))
    expect(ta()).toBeNull()
    expect(ct()).not.toBeNull()
    await click(ct().querySelector('[aria-label="もどる"]'))
    expect(ct()).toBeNull()
    expect(ta().querySelector('.ta-name').value).toBe('開店準備')
  })
  it('設定から開いたチェック表は、閉じても追加を開かない', async () => {
    await mountPage()
    await click(shortcut('設定'))
    await click([...host.querySelectorAll('.mp .sl-it')].find(b => b.textContent.includes('チェック表')))
    expect(ct()).not.toBeNull()
    await click(ct().querySelector('[aria-label="もどる"]'))
    expect(ct()).toBeNull()
    expect(ta()).toBeNull()
  })
})
