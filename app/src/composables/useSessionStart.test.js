// 始める・再開する（composables/useSessionStart.js）。セッション・同期・認証の口は差し替え、
// 始める前に古いルームを片づけ、待つ間に別のセッションへ移ったら進まないこと、再開はライブなルームのときだけ戻ることを見る。
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ref, reactive } from 'vue'

const m = vi.hoisted(() => ({}))
vi.mock('./useSession.js', () => ({
  useSession: () => ({
    pendingSession: m.pendingSession,
    begin: (s) => { m.calls.push(['begin', s.id]); m.pendingSession.value = s },
    resume: (s) => { m.calls.push(['resume', s.id]); m.pendingSession.value = s },
    ackCompletionFinalized: (id) => m.calls.push(['ack', id]),
    captureLifecycle: () => m.epoch, isLifecycleStale: (o) => o !== m.epoch, clear: () => m.calls.push('clearSession'),
  }),
}))
vi.mock('./useInventory.js', () => ({ useInventory: () => ({ isCompleted: m.isCompleted, reset: () => m.calls.push('reset') }) }))
vi.mock('./useConfig.js', () => ({
  useConfig: () => ({
    config: m.config, loadSampleData: () => m.calls.push('sample'),
    snapshotConfig: () => 'cfg', restoreConfigSnapshot: (c) => m.calls.push(['restoreCfg', c]),
  }),
}))
vi.mock('./useHistory.js', () => ({ useHistory: () => ({ getSnapshotBySessionId: (id) => m.snaps[id] ?? null }) }))
vi.mock('./useMovements.js', () => ({ useMovements: () => ({ getMovements: () => [] }) }))
vi.mock('./useSync.js', async () => {
  const { computed } = await import('vue')
  return {
    useSync: () => ({
      state: m.syncState, isActive: computed(() => m.syncActive),
      createRoom: async (t) => { m.calls.push(['createRoom', t]); if (m.roomFails) throw new Error('offline'); Object.assign(m.syncState, m.roomJoins) },
      leaveRoom: () => m.calls.push('leaveRoom'),
    }),
    setExpectedSessionId: (id) => m.calls.push(['expect', id]),
    broadcastSessionStart: (id) => m.calls.push(['broadcast', id]),
    clearAuditLog: () => m.calls.push('clearAudit'),
    hasHostToken: () => m.hostToken,
    dissolveRoomRemote: async () => { m.calls.push('dissolveRemote'); if (m.switchWhileDissolving) m.epoch++ },
    fetchRoomStatus: async () => m.status,
  }
})
vi.mock('./useStore.js', async () => { const { ref } = await import('vue'); return { shopCode: m.shopCode = ref('S1') } })
vi.mock('./useAuth.js', async () => {
  const { ref } = await import('vue')
  return {
    isAuthenticated: m.isAuthenticated = ref(true), isAdmin: ref(true), can: () => true,
    getSessionLines: async (id) => { m.calls.push(['lines', id]); if (m.linesError) throw m.linesError; return m.lines },
    reopenSession: async () => {}, getSessions: async () => [],
  }
})
vi.mock('../services/snapshotFromLines.js', () => ({ buildSnapshotFromLines: (l) => (l ? { items: l } : null) }))
vi.mock('../utils/snapshotSync.js', () => ({ isSnapshotComplete: (s) => !!s.complete }))
vi.mock('./askConfirm.js', () => ({ askConfirm: async () => true }))
vi.mock('../utils/analytics.js', () => ({ track: () => {} }))
const st = await import('./sessionScreenState.js')
const { useSessionStart } = await import('./useSessionStart.js')

let d, api
function setup() {
  st.resetSessionScreenState()
  Object.assign(m, {
    pendingSession: ref(null), isCompleted: ref(false), config: reactive({ order: ['a'] }), snaps: {},
    syncState: reactive({ isSessionActive: false, sessionId: null }), syncActive: false, roomJoins: {}, roomFails: false,
    hostToken: false, switchWhileDissolving: false, epoch: 1, status: null, calls: [], lines: null, linesError: null,
  })
  m.shopCode.value = 'S1'
  m.isAuthenticated.value = true
  d = {
    currentView: ref('sessions'), practiceMode: ref(false), activeTimer: { start: () => m.calls.push('timer') },
    carriedStock: ref(null), _offerCarryStock: vi.fn(), onCreateRoomFromMain: vi.fn(),
    _blockedByCompletion: vi.fn(() => false), _startSessionView: vi.fn(async () => { d.currentView.value = 'session' }),
    _loadOrderData: vi.fn(async () => {}), _restoreOrderDraft: vi.fn(), _persistConfigToD1: vi.fn(),
    _restoreAuditFromD1: vi.fn(async () => {}), _restoreDraft: (id) => m.calls.push(['draft', id]), _restoreInventoryFromD1: vi.fn(async () => {}),
    detailSnapshot: ref(null), detailSession: ref(null), detailReturnView: ref('sessions'), showToast: vi.fn(),
  }
  api = useSessionStart(d)
}
beforeEach(setup)

describe('useSessionStart: 始める', () => {
  it('棚卸: 古いルームを解散してから始め、ルームに載せる', async () => {
    m.hostToken = true
    m.roomJoins = { isSessionActive: true, sessionId: 'x' }
    await api.onSessionStart({ id: 's1', type: 'stock' })
    expect(m.calls.slice(0, 2)).toEqual(['dissolveRemote', ['begin', 's1']])
    expect(m.calls).toContainEqual(['createRoom', 'stock'])
    expect(m.calls).toContainEqual(['broadcast', 's1'])
    expect(d.currentView.value).toBe('session')
  })

  it('解散を待つ間にアカウントが替わったら始めない', async () => {
    m.hostToken = true
    m.switchWhileDissolving = true
    await api.onSessionStart({ id: 's1' })
    expect(m.calls).toEqual(['dissolveRemote'])
  })

  it('発注: 棚卸のルームは壊さず退出だけし、発注の下書きと繰り越しを出す', async () => {
    m.hostToken = true
    m.syncActive = true
    await api.onSessionStart({ id: 'o1', type: 'order' }, 'order')
    expect(m.calls).not.toContain('dissolveRemote')
    expect(m.calls[0]).toBe('leaveRoom')
    expect(st.sessionMode.value).toBe('order')
    expect(d._restoreOrderDraft).toHaveBeenCalled()
    expect(d._offerCarryStock).toHaveBeenCalled()
  })

  it('完了処理の最中は始めない', async () => {
    d._blockedByCompletion.mockReturnValue(true)
    await api.onSessionStart({ id: 's1' })
    expect(m.calls).toEqual([])
  })

  it('ルームに届かなくても手元で続ける（期待する ID を外す）', async () => {
    m.roomFails = true
    await api.onSessionStart({ id: 's1' })
    expect(m.calls.slice(-1)).toEqual([['expect', null]])
    expect(d.currentView.value).toBe('session')
  })
})

describe('useSessionStart: 練習', () => {
  it('品目リストを退避してサンプルで始め、抜けたら戻す', async () => {
    await api.onStartPractice()
    expect(d.practiceMode.value).toBe(true)
    expect(m.calls).toContain('clearSession')
    expect(m.calls).toContain('sample')
    expect(d.currentView.value).toBe('session')
    m.calls = []
    api._exitPractice()
    expect(d.practiceMode.value).toBe(false)
    expect(m.calls).toEqual([['restoreCfg', 'cfg'], 'reset', 'clearAudit'])
  })
})

describe('useSessionStart: 再開', () => {
  it('ライブなルームが同じセッションなら戻る', async () => {
    m.status = { isActive: true, sessionId: 's1' }
    m.roomJoins = { isSessionActive: true, sessionId: 's1' }
    await api.onSessionResume({ id: 's1', type: 'stock' })
    expect(m.calls).toContainEqual(['createRoom', 'stock'])
    expect(m.calls).not.toContain('leaveRoom')
    expect(d.showToast).toHaveBeenCalledWith('復帰しました', 2500, 'join')
  })

  it('ルームが別のセッションなら乗っ取らず退出して下書きで続ける', async () => {
    m.status = { isActive: true, sessionId: 's1' }
    m.roomJoins = { isSessionActive: true, sessionId: 'other' }
    await api.onSessionResume({ id: 's1' })
    expect(m.calls.slice(-3)).toEqual([['expect', null], 'leaveRoom', ['draft', 's1']])
  })

  it('ライブなルームが無ければ下書きを戻してからこのセッションでルームを始める', async () => {
    m.status = { isActive: false }
    await api.onSessionResume({ id: 's1' })
    const i = m.calls.findIndex(c => c[0] === 'draft')
    expect(i).toBeGreaterThan(-1)
    expect(m.calls.findIndex(c => c[0] === 'createRoom')).toBeGreaterThan(i)
  })

  it('店舗コードが無ければ下書きだけ戻す', async () => {
    m.shopCode.value = ''
    await api.onSessionResume({ id: 's1' })
    expect(m.calls).toContainEqual(['draft', 's1'])
    expect(m.calls.some(c => c[0] === 'createRoom')).toBe(false)
  })
})

describe('useSessionStart: 完了した棚卸を見る', () => {
  it('端末の記録が書きかけならサーバーの明細から組む', async () => {
    m.snaps.s1 = { complete: false }
    m.lines = [{ id: 'a' }]
    await api.onViewSession({ id: 's1' })
    expect(m.calls).toContainEqual(['lines', 's1'])
    expect(d.detailSnapshot.value).toEqual({ items: [{ id: 'a' }] })
    expect(d.currentView.value).toBe('session-detail')
  })

  it('通信の失敗は画面を変えずに伝える', async () => {
    m.linesError = Object.assign(new Error('x'), { status: 500 })
    vi.spyOn(console, 'error').mockImplementation(() => {})
    await api.onViewSession({ id: 's1' })
    expect(d.currentView.value).toBe('sessions')
    expect(d.showToast).toHaveBeenCalledWith('棚卸データを取得できませんでした。通信状況を確認してください', 3500, 'warning')
  })
})
