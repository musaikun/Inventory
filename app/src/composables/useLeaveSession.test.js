// 棚卸・発注の画面を離れる（composables/useLeaveSession.js）。セッション・同期の口は差し替え、
// 離れる前にサーバーへ何を書き、書けなければ離れないこと、止める場面と破棄の予約を見る。
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ref, reactive, computed, nextTick } from 'vue'

const m = vi.hoisted(() => ({}))
vi.mock('./useSession.js', () => ({
  useSession: () => ({
    pendingSession: m.pendingSession, isCompleting: m.completing, completionUnknown: m.unknown, completionBusy: ref(false),
    complete: async () => { m.calls.push('completeD1'); return m.completeResult },
    markActive: async (n) => { m.calls.push(['active', n]); return m.markResult },
    ackCompletionFinalized: (id) => m.calls.push(['ack', id]),
    captureLifecycle: () => 1, isLifecycleStale: () => false, clear: () => m.calls.push('clearSession'),
  }),
}))
vi.mock('./useInventory.js', () => ({ useInventory: () => ({ filledCount: m.filled, isCompleted: m.isCompleted, reset: () => m.calls.push('reset') }) }))
vi.mock('./useHistory.js', () => ({ useHistory: () => ({ commitSnapshot: () => m.calls.push('commit') }) }))
vi.mock('./useSync.js', async () => {
  const { computed } = await import('vue')
  return {
    useSync: () => ({
      isActive: computed(() => m.sync.active), isHost: computed(() => m.sync.host),
      leaveRoom: () => m.calls.push('leaveRoom'), dissolveRoom: async () => { m.calls.push('dissolve'); return { ok: true } },
    }),
    broadcastSessionStart: (id) => m.calls.push(['start', id]),
    clearAuditLog: () => m.calls.push('clearAudit'),
    captureSyncConnection: () => 1, isSyncConnectionStale: () => false,
  }
})
vi.mock('./useAuth.js', async () => { const { ref } = await import('vue'); return { isAuthenticated: m.isAuthenticated = ref(true) } })
vi.mock('./sessionRights.js', () => ({ canDiscardSession: () => true }))
vi.mock('../services/sessionCompletion.js', () => ({ completionErrorMessage: (r) => r, COMPLETION_STOCK: 'stock' }))
const st = await import('./sessionScreenState.js')
const menu = await import('./appMenuState.js')
const { useLeaveSession } = await import('./useLeaveSession.js')

let d, api
function setup({ active = false, host = true } = {}) {
  st.resetSessionScreenState()
  m.isAuthenticated.value = true
  Object.assign(m, {
    pendingSession: ref({ id: 's1', type: 'stock' }), completing: ref(false), unknown: ref(false), filled: ref(2), isCompleted: ref(false),
    sync: reactive({ active, host }), calls: [], completeResult: { ok: true, result: {} }, markResult: { ok: true },
  })
  d = {
    currentView: ref('session'), homeTab: ref('dash'), dashboardOpen: ref(true), settingsOpen: ref(false), historyOpen: ref(false), ordersOpen: ref(false),
    practiceMode: ref(false), continuousMode: ref(false), onForceStop: vi.fn(), _exitPractice: vi.fn(), _ask: vi.fn(async () => true),
    actNoun: computed(() => '棚卸'), showSync: ref(true), showChat: ref(true), soloRoom: ref(false),
    _resolveUnknownCompletion: vi.fn(async () => true), _buildCompletionRequest: () => ({ ok: true, type: 'stock', snapshot: {} }),
    _warnCompleteUnsaved: vi.fn(), _showStockDone: vi.fn(), _blockedByCompletion: vi.fn(() => false),
    _saveDraft: (id) => m.calls.push(['draft', id]), _markSelfDissolve: vi.fn(), _clearSelfDissolve: vi.fn(), showToast: vi.fn(),
  }
  api = useLeaveSession(d)
}
beforeEach(() => setup())

describe('useLeaveSession: ホームへ戻る', () => {
  it('途中なら下書きを置いて active を書き、ホームのタブを開く', async () => {
    st.sessionMode.value = 'order'
    await api.onGoHome()
    expect(m.calls).toEqual([['draft', 's1'], ['active', 2], 'clearSession'])
    expect(d.currentView.value).toBe('sessions')
    expect(d.homeTab.value).toBe('home')
    expect(d.dashboardOpen.value).toBe(false)
    expect(st.sessionMode.value).toBe('stock')
  })

  it('ルームにいれば退出だけする（解散しない）', async () => {
    setup({ active: true, host: true })
    await api.onGoHome()
    expect(m.calls[0]).toBe('leaveRoom')
    expect(m.calls).not.toContain('dissolve')
  })

  it('完了済みでサーバーへ書けなければ離れない', async () => {
    m.isCompleted.value = true
    m.completeResult = { ok: false }
    await api.onGoHome()
    expect(d._warnCompleteUnsaved).toHaveBeenCalled()
    expect(d.currentView.value).toBe('session')
    expect(m.calls).not.toContain('clearSession')
  })

  it('完了済みで送り直して確定したら、記録を確定してまとめを出す', async () => {
    m.isCompleted.value = true
    await api.onGoHome()
    expect(m.calls).toEqual(['completeD1', 'commit', ['ack', 's1'], 'clearSession'])
    expect(d._showStockDone).toHaveBeenCalledWith('s1', {})
  })

  it('完了の処理中は離れない。結果不明はまず確かめる', async () => {
    m.completing.value = true
    await api.onGoHome()
    expect(m.calls).toEqual([])
    m.completing.value = false
    m.unknown.value = true
    await api.onGoHome()
    expect(d._resolveUnknownCompletion).toHaveBeenCalled()
    expect(m.calls).toEqual([])
  })

  it('確かめられなければ、active も clear もせずに一覧へ戻せる', async () => {
    m.unknown.value = true
    d._resolveUnknownCompletion.mockResolvedValue(false)
    await api.onGoHome()
    expect(m.calls).toEqual([['draft', 's1']])
    expect(d.currentView.value).toBe('sessions')
  })

  it('ログインしていない端末は最初の画面へ', () => {
    m.isAuthenticated.value = false
    api._goHomeMain()
    expect(d.currentView.value).toBe('landing')
  })
})

describe('useLeaveSession: 破棄・新しい棚卸', () => {
  it('破棄は確かめてから予約してホームへ。戻れなければ予約を取り消す', async () => {
    await api.onDiscardBtn()
    expect(menu.pendingDiscardId.value).toBe('s1')
    expect(menu.pendingDiscardConfirmed.value).toBe(true)
    menu.pendingDiscardId.value = null
    setup()
    m.completing.value = true    // 離れられない
    await api.onDiscardBtn()
    expect(menu.pendingDiscardId.value).toBeNull()
    expect(menu.pendingDiscardConfirmed.value).toBe(false)
  })

  it('ホストの新しい棚卸は解散してから在庫を消す', async () => {
    setup({ active: true, host: true })
    await api.onStartNew()
    expect(d._markSelfDissolve).toHaveBeenCalled()
    expect(m.calls).toEqual(['dissolve', 'reset', 'clearAudit'])
  })
})

it('ログインが切れたら、開いていた画面を閉じ、履歴に残った並びも忘れる', async () => {
  setup()
  d.homeTab.value = 'sessions'; d.settingsOpen.value = true; menu.showOrderSchedule.value = true
  history.replaceState({ pt: 2, keys: ['settings'] }, '')
  m.isAuthenticated.value = false; await nextTick()
  expect([d.homeTab.value, d.settingsOpen.value, menu.showOrderSchedule.value, history.state]).toEqual(['home', false, false, null])
})
