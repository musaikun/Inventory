// 起動（composables/useBoot.js）。開いたときの行き先の順と、店のデータの読み込み・送り直しを見る。
// 店・同期・認証などの口は差し替え、部品に載せて onMounted を走らせる。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ref, reactive, createApp, h } from 'vue'

const flushPromises = () => new Promise(r => setTimeout(r, 0))

const m = vi.hoisted(() => ({}))
vi.mock('./useConfig.js', () => ({ useConfig: () => ({ config: m.config }) }))
vi.mock('./useInventory.js', () => ({ useInventory: () => ({ isCompleted: m.isCompleted }) }))
vi.mock('./useSync.js', () => ({
  useSync: () => ({ state: m.syncState, joinRoom: m.joinRoom }),
  restoreSession: () => m.calls.push('restoreSession'),
  getSavedGuestSession: () => m.guestSession,
  resumeGuest: (...a) => m.resumeGuest(...a),
  discardSavedSession: () => m.calls.push('discardGuest'),
}))
vi.mock('./useStore.js', async () => {
  const { ref } = await import('vue')
  return {
    shopCode: m.shopCode = ref(''),
    loadStore: async () => m.calls.push('loadStore'),
    loadConfigFromD1: async () => ({ order: ['トマト'] }),
    loadHistoryFromD1: async () => [],
    resumePendingSaves: () => m.calls.push('resumePendingSaves'),
  }
})
vi.mock('./useAuth.js', async () => {
  const { ref } = await import('vue')
  return { isAuthenticated: m.isAuthenticated = ref(false), refreshMe: () => {}, isAdmin: ref(false), pendingJoin: () => false }
})
vi.mock('./useAuditSync.js', () => ({ flushAuditQueue: () => m.calls.push('flushAudit'), restoreAuditQueue: () => m.calls.push('restoreAudit') }))
vi.mock('./useDeviceId.js', async () => { const { ref } = await import('vue'); return { deviceName: ref('厨房'), staffIdentity: ref(null) } })
vi.mock('./useConnectivity.js', () => ({ initConnectivity: () => {} }))
vi.mock('./useLedgerCheck.js', () => ({ checkLedgerOnOpen: () => {} }))
vi.mock('./usePresence.js', () => ({ startPresence: () => {} }))
vi.mock('./useStoreFeed.js', () => ({ startStoreFeed: () => {}, onFeed: () => {} }))
vi.mock('./usePush.js', () => ({ syncPushOwner: () => {} }))
vi.mock('./nav.js', () => ({ restoreLayers: () => m.calls.push('restoreLayers') }))
const st = await import('./sessionScreenState.js')
const { useBoot } = await import('./useBoot.js')

let d, api, app
async function boot(search = '') {
  app?.unmount()
  window.history.replaceState(null, '', '/' + search)
  app = createApp({ setup() { api = useBoot(d); return () => h('div') } })
  app.mount(document.createElement('div'))
  await flushPromises()
}
afterEach(() => { app?.unmount(); app = null })
beforeEach(() => {
  st.resetSessionScreenState()
  Object.assign(m, {
    config: reactive({ isCustom: false }), isCompleted: ref(false), syncState: reactive({ error: '' }), joinRoom: vi.fn(async () => {}), resumeGuest: vi.fn(async () => {}),
    guestSession: null, calls: [],
  })
  m.shopCode.value = ''
  m.isAuthenticated.value = false
  d = {
    currentView: ref('landing'), pendingSession: ref(null), restorePendingSession: vi.fn(), _bootKeys: null, setStaffJoinToken: vi.fn(), showToast: vi.fn(),
    _askNameAndJoin: vi.fn(), _enterStoreLink: vi.fn(), _adoptConfigFromD1: vi.fn(), _syncHistoryFromD1: vi.fn(async () => 0),
    _pullMovements: vi.fn(), _loadOrderData: vi.fn(async () => {}),
    _restoreDraftAudit: vi.fn(), _restoreAuditFromD1: vi.fn(async () => {}), _restoreInventoryFromD1: vi.fn(async () => {}), _restoreOrderDraft: vi.fn(),
  }
})

describe('useBoot: 行き先', () => {
  it('削除の申請のページは何より先に出す', async () => {
    await boot('?delete-account&store=ABC')
    expect(d.currentView.value).toBe('delete-account')
    expect(d._enterStoreLink).not.toHaveBeenCalled()
    expect(d._askNameAndJoin).not.toHaveBeenCalled()
  })

  it('スタッフの招待は鍵を受け取って URL から消し、招待の画面へ', async () => {
    await boot('?join=tok123&x=1')
    expect(d.setStaffJoinToken).toHaveBeenCalledWith('tok123')
    expect(d.currentView.value).toBe('staff-join')
    expect(window.location.search).toBe('?x=1')
    expect(api.bootReady.value).toBe(true)
  })

  it('セッション付きの招待リンクはライブか結果かを確かめる入口へ、無ければ名前を訊く', async () => {
    await boot('?store=ABC&s=s1&type=order')
    expect(d._enterStoreLink).toHaveBeenCalledWith('ABC', 's1', 'order')
    await boot('?room=XYZ')
    expect(d._askNameAndJoin).toHaveBeenCalledWith('XYZ', null, 'stock')
  })

  it('ゲストで入っていたルームへ入り直す', async () => {
    m.guestSession = { roomCode: 'ABC', sessionId: 's1', roomType: 'order' }
    await boot()
    expect(m.resumeGuest).toHaveBeenCalledWith(m.guestSession)
    expect(st.sessionMode.value).toBe('order')
    expect(d.currentView.value).toBe('session')
    expect(m.calls).not.toContain('discardGuest')
  })

  it('ゲストが圏外で開き直しても外さない。断られたときだけ外す', async () => {
    m.guestSession = { roomCode: 'ABC', sessionId: 's1', roomType: 'stock' }
    m.resumeGuest.mockImplementation(async () => { m.syncState.mode = 'joining'; throw new Error('offline') })
    await boot()
    expect(d.currentView.value).toBe('session')
    expect(m.calls).not.toContain('discardGuest')
    m.resumeGuest.mockImplementation(async () => { m.syncState.mode = 'idle'; throw new Error('refused') })
    await boot()
    expect(d.currentView.value).toBe('landing')
    expect(m.calls).toContain('discardGuest')
  })

  it('ログイン済みで進行中の棚卸があれば棚卸へ戻し、D1 から在庫と記録を戻す', async () => {
    m.isAuthenticated.value = true
    d.restorePendingSession.mockImplementation(() => { d.pendingSession.value = { id: 's1', type: 'stock' } })
    await boot()
    expect(d.currentView.value).toBe('session')
    expect(d._restoreDraftAudit).toHaveBeenCalledWith('s1')
    expect(d._restoreInventoryFromD1).toHaveBeenCalled()
    expect(m.calls.slice(0, 3)).toEqual(['restoreSession', 'restoreAudit', 'flushAudit'])
  })

  it('再読み込みで棚卸の外にいたなら、進行中でもホームへ', async () => {
    m.isAuthenticated.value = true
    d._bootKeys = ['view:history']
    d.restorePendingSession.mockImplementation(() => { d.pendingSession.value = { id: 's1', type: 'stock' } })
    await boot()
    expect(d.currentView.value).toBe('sessions')
  })
})

describe('useBoot: 店のデータ', () => {
  it('店があれば読み込み、設定を当て、終わったら起動の画面を閉じて送り直す', async () => {
    m.shopCode.value = 'ABC'
    await boot()
    expect(d._adoptConfigFromD1).toHaveBeenCalledWith({ order: ['トマト'] })
    expect(d._syncHistoryFromD1).toHaveBeenCalled()
    expect(d._pullMovements).toHaveBeenCalled()
    expect(api.bootProgress.value).toBe(1)
    expect(api.bootReady.value).toBe(true)
    expect(m.calls.at(-1)).toBe('resumePendingSaves')
  })
})
