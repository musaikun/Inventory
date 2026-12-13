// ルームとアカウントの終わりの受け口（composables/useRoomLifecycle.js）。同期・セッション・認証の口は差し替え、
// どの通知でどこまで片付け、古いルーム・別のセッションの通知では片付けないことを見る。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ref, reactive, computed, createApp, h } from 'vue'

const m = vi.hoisted(() => ({ cb: {} }))
vi.mock('./useSession.js', () => ({
  useSession: () => ({
    pendingSession: m.pendingSession, isCompleting: ref(false), completionBusy: ref(false),
    complete: async () => { m.calls.push('completeD1'); return { ok: true } },
    captureLifecycle: () => m.gen, isLifecycleStale: (g) => g !== m.gen, clear: () => m.calls.push('clearSession'),
  }),
}))
vi.mock('./useInventory.js', () => ({ useInventory: () => ({ inventory: {}, isCompleted: m.isCompleted, reset: () => m.calls.push('reset') }) }))
vi.mock('./useConfig.js', () => ({ useConfig: () => ({ clearConfig: () => m.calls.push('clearConfig') }) }))
vi.mock('./useSync.js', async () => {
  const { computed } = await import('vue')
  const on = (k) => (f) => { m.cb[k] = f }
  return {
    useSync: () => ({ isActive: computed(() => m.sync.active), isHost: computed(() => m.sync.host), leaveRoom: () => m.calls.push('leaveRoom') }),
    setDissolvedCallback: on('dissolved'), setGuestLeaveCallback: on('guestLeave'),
    setSessionEndedCallback: on('ended'), setNewSessionStartedCallback: on('newSession'),
    clearAuditLog: () => m.calls.push('clearAudit'),
    captureSyncConnection: () => m.conn, isSyncConnectionStale: (c) => c !== m.conn,
  }
})
vi.mock('./useAuth.js', async () => {
  const { ref } = await import('vue')
  return { isAuthenticated: ref(true), clearAuthLocal: () => m.calls.push('clearAuth'), setAccountResetHandler: (f) => { m.cb.accountReset = f } }
})
vi.mock('./accountData.js', () => ({ clearLocalAccountData: () => m.calls.push('clearAccountData') }))
vi.mock('../utils/api.js', () => ({ setAuthInvalidatedHandler: (f) => { m.cb.authInvalidated = f } }))
vi.mock('./useAuditSync.js', () => ({ clearAuditQueue: () => m.calls.push('clearAuditQueue') }))
vi.mock('./useStore.js', async () => { const { ref } = await import('vue'); return { shopCode: ref('ABC'), noteAuthInvalidated: (c) => c } })
vi.mock('./useDeviceId.js', async () => { const { ref } = await import('vue'); return { deviceName: ref('鈴木') } })
const st = await import('./sessionScreenState.js')
const { useRoomLifecycle } = await import('./useRoomLifecycle.js')

let d, api, app
function setup({ active = false, host = true } = {}) {
  vi.useFakeTimers()
  st.resetSessionScreenState()
  Object.assign(m, { pendingSession: ref({ id: 's1' }), isCompleted: ref(false), calls: [], gen: 1, conn: 1, sync: reactive({ active, host }) })
  d = {
    currentView: ref('session'), showChat: ref(true), showSync: ref(true), guestReported: ref(true), practiceMode: ref(false),
    actNoun: computed(() => '棚卸'), continuousMode: ref(false), onForceStop: vi.fn(),
    _goHomeMain: vi.fn(), _buildCompletionRequest: () => ({ ok: true }), _flushDebouncedSavesToQueue: vi.fn(), _saveDraft: vi.fn(), showToast: vi.fn(),
  }
  app = createApp({ setup() { api = useRoomLifecycle(d); return () => h('div') } })
  app.mount(document.createElement('div'))
}
afterEach(() => { app?.unmount(); vi.useRealTimers() })

describe('useRoomLifecycle: 解散', () => {
  beforeEach(() => setup())

  it('ほかの人の解散は 3.5 秒後に片付ける', () => {
    m.cb.dissolved()
    expect(d.showChat.value).toBe(false)
    expect(m.calls).toEqual([])
    vi.advanceTimersByTime(3500)
    expect(m.calls).toEqual(['clearSession', 'reset', 'clearAudit'])
    expect(d.currentView.value).toBe('landing')
  })

  it('待つ間にセッションか接続が変わったら片付けない', () => {
    m.cb.dissolved()
    m.conn = 2
    vi.advanceTimersByTime(3500)
    expect(m.calls).toEqual([])
  })

  it('同じ接続で自分が解散したなら片付けず、印は1回で消える', () => {
    api._markSelfDissolve()
    m.cb.dissolved()
    expect(d.showToast).toHaveBeenCalledWith('招待が終わりました', 2500)
    m.cb.dissolved()
    expect(d.showToast).toHaveBeenLastCalledWith('セッションが破棄されました', 4000, 'error')
  })

  it('接続が張り替わったら、前の自分の解散の印は効かない', () => {
    api._markSelfDissolve()
    m.conn = 2
    m.cb.dissolved()
    expect(d.showToast).toHaveBeenCalledWith('セッションが破棄されました', 4000, 'error')
  })
})

describe('useRoomLifecycle: 退出・セッションの終わり', () => {
  it('ゲストの退出は全部片付けて最初の画面へ', () => {
    setup()
    m.cb.guestLeave('guests_closed')
    expect(m.calls).toEqual(['clearSession', 'reset', 'clearConfig', 'clearAudit'])
    expect(d.guestReported.value).toBe(false)
    expect(d.currentView.value).toBe('landing')
  })

  it('別のセッションの完了の知らせでは何もしない', async () => {
    setup({ active: true, host: true })
    await m.cb.ended('completed', 'ほか', 1)
    expect(m.calls).toEqual([])
  })

  it('ゲストはホストの完了でまとめを出して退出する', async () => {
    setup({ active: true, host: false })
    m.pendingSession.value = null
    await m.cb.ended('completed', 's1', 1)
    expect(api.guestDone.value).toEqual({ noun: '棚卸', name: '鈴木', count: 0 })
    expect(m.calls).toEqual(['leaveRoom'])
  })
})

describe('useRoomLifecycle: アカウント', () => {
  beforeEach(() => setup({ active: true }))

  it('別のアカウントになったら手元のデータと記録の未送信を捨てる', () => {
    m.cb.accountReset()
    expect(m.calls).toEqual(['clearAccountData', 'clearSession', 'reset', 'clearAudit', 'clearAuditQueue'])
  })

  it('失効したら、捨てる前に未送信と下書きを残してから認証を捨てる', () => {
    m.cb.authInvalidated()
    expect(d._flushDebouncedSavesToQueue).toHaveBeenCalledWith('ABC')
    expect(d._saveDraft).toHaveBeenCalledWith('s1')
    expect(m.calls).toEqual(['leaveRoom', 'clearAuth'])
    expect(d.currentView.value).toBe('landing')
  })
})
