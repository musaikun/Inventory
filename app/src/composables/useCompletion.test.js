// 棚卸・発注の完了（composables/useCompletion.js）。セッション・在庫・履歴・同期の口は差し替え、
// 完了の入口の止め方と、サーバーが受け付けたときだけ端末を確定することを見る。
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ref, reactive, computed } from 'vue'

const m = vi.hoisted(() => ({}))
vi.mock('./useSession.js', () => ({
  useSession: () => ({
    pendingSession: m.pendingSession, isCompleting: m.completing, completionUnknown: m.unknown,
    complete: (req) => { m.calls.push(['completeD1', req.type]); return m.completeResult },
    verifyCompletion: async () => m.verify, pendingCompletionIntent: () => m.kept,
    ackCompletionFinalized: (id) => m.calls.push(['ack', id]),
    captureLifecycle: () => 1, isLifecycleStale: () => false, clear: () => m.calls.push(['clearSession']),
  }),
}))
vi.mock('./useInventory.js', () => ({
  useInventory: () => ({
    inventory: m.inventory, recountFlags: {}, itemNotes: {}, filledCount: m.filled, completedAt: ref(null), entryLog: [],
    completeSession: () => m.calls.push(['completeLocal']),
  }),
  absorbOtherTab: () => m.calls.push(['absorb']),
}))
vi.mock('./useConfig.js', () => ({ useConfig: () => ({ config: { prices: {}, order: ['トマト'] } }) }))
vi.mock('./useHistory.js', () => ({
  useHistory: () => ({
    buildSnapshot: () => ({ items: [{ item: 'トマト', qty: 3 }] }),
    commitSnapshot: () => m.calls.push(['commit']),
    getSnapshotBySessionId: () => null, getSnapshots: () => [], lockOtherSnapshots: () => [],
  }),
}))
vi.mock('./useOrders.js', () => ({ useOrders: () => ({ getOrders: () => [] }) }))
vi.mock('./useSync.js', () => ({
  useSync: () => ({ auditLog: [], dissolveRoom: async () => ({ ok: true }) }),
  broadcastDone: () => m.calls.push(['done']),
  broadcastSessionEnd: (s) => m.calls.push(['sessionEnd', s]),
  captureSyncConnection: () => 1, isSyncConnectionStale: () => false,
}))
vi.mock('./useAuditSync.js', () => ({ flushAuditQueue: () => {} }))
vi.mock('./useAuth.js', async () => { const { ref } = await import('vue'); return { isAuthenticated: ref(true), can: () => m.allowed, denyMessage: () => '権限がありません' } })
vi.mock('../utils/analytics.js', () => ({ track: () => {} }))
vi.mock('../services/sessionCompletion.js', () => ({
  buildCompletionRequest: ({ sessionType, snapshot }) => ({ ok: true, type: sessionType, snapshot, droppedAuditEntries: 0 }),
  completionErrorMessage: (r) => `組めません: ${r}`,
  COMPLETION_STOCK: 'stock',
}))
vi.mock('../services/snapshotView', () => ({ categoryOrderOf: () => [] }))
vi.mock('../services/stockReopen.js', () => ({ clampItemsAt: (s) => s }))
vi.mock('../services/sessionReport.js', () => ({ findPrevSnapshot: () => null }))
const st = await import('./sessionScreenState.js')
const { useCompletion } = await import('./useCompletion.js')

let d, api
function setup({ sync = false, host = true } = {}) {
  st.resetSessionScreenState()
  Object.assign(m, {
    pendingSession: ref({ id: 's1', type: 'stock' }), completing: ref(false), unknown: ref(false),
    inventory: reactive({ トマト: { qty: 3 } }), filled: ref(1), calls: [], allowed: true, kept: null,
    completeResult: { ok: true, result: { rev: 1 } }, verify: { ok: true },
  })
  d = {
    currentView: ref('session'), practiceMode: ref(false), guestReported: ref(false), activeTimer: { elapsedMs: () => 0 },
    syncActive: ref(sync), syncIsHost: ref(host), continuousMode: ref(false), onForceStop: vi.fn(),
    _exitPractice: vi.fn(), _ask: vi.fn(async () => true), actNoun: computed(() => '棚卸'), _orderUndecided: () => [], _orderId: () => 'ord_s1',
    _ORDER_NONE_PREFIX: 'order_none_', _upsertOrderRecord: () => null, _startDateOf: () => null,
    _pushSnapshot: vi.fn(), _markSelfDissolve: vi.fn(), _clearSelfDissolve: vi.fn(), _setNewSession: vi.fn(), _clearDraft: (id) => m.calls.push(['clearDraft', id]),
    detailSnapshot: ref(null), detailSession: ref(null), detailReturnView: ref('sessions'), showToast: vi.fn(),
  }
  api = useCompletion(d)
}
beforeEach(() => setup())

describe('useCompletion: 入口', () => {
  it('権限が無ければ止める', async () => {
    m.allowed = false
    await api.onComplete()
    expect(d.showToast).toHaveBeenCalledWith('権限がありません', 3600, 'warning')
    expect(m.calls).toEqual([])
  })

  it('1件も入っていなければ止める', async () => {
    m.filled.value = 0
    await api.onComplete()
    expect(d.showToast).toHaveBeenCalledWith('1件以上入力してから完了してください', 2600, 'warning')
    expect(m.calls).toEqual([])
  })

  it('ゲストは完了の報告だけ', async () => {
    setup({ sync: true, host: false })
    await api.onComplete()
    expect(m.calls).toEqual([['done']])
    expect(d.guestReported.value).toBe(true)
  })

  it('訊いて取りやめたら何もしない', async () => {
    d._ask.mockResolvedValue(false)
    await api.onComplete()
    expect(m.calls).toEqual([])
  })
})

describe('useCompletion: 完了', () => {
  it('サーバーが受け付けたら、端末を確定して下書きと要求を片付け、まとめを出す', async () => {
    await api.onComplete()
    expect(m.calls).toEqual([['absorb'], ['completeD1', 'stock'], ['completeLocal'], ['commit'], ['clearDraft', 's1'], ['ack', 's1'], ['clearSession']])
    expect(d.currentView.value).toBe('sessions')
    expect(api.stockDone.value?.snapshot).toEqual({ items: [{ item: 'トマト', qty: 3 }] })
  })

  it('受け付けられなければ端末を変えずに知らせる', async () => {
    m.completeResult = { ok: false, unknown: true }
    await api.onComplete()
    expect(m.calls).toEqual([['absorb'], ['completeD1', 'stock']])
    expect(d.currentView.value).toBe('session')
    expect(d.showToast.mock.calls.at(-1)[0]).toContain('完了結果を確認できませんでした')
  })

  it('ホストはルームに完了を知らせ、解散してから片付ける', async () => {
    setup({ sync: true, host: true })
    await api.onComplete()
    expect(m.calls).toContainEqual(['sessionEnd', 'completed'])
    expect(d._markSelfDissolve).toHaveBeenCalled()
    expect(m.calls.at(-1)).toEqual(['clearSession'])
  })

  it('結果不明のあいだは、保存してある同じ要求を送り直す', () => {
    m.kept = { ok: true, type: 'stock', body: {}, kept: true }   // useSession の pendingCompletionIntent と同じ形（body を必ず持つ）
    expect(api._buildCompletionRequest()).toBe(m.kept)
  })
})

describe('useCompletion: ほかの操作を止める', () => {
  it('完了の処理中・結果不明なら止める。結果不明のそのセッションへ戻るのは通す', () => {
    expect(api._blockedByCompletion()).toBe(false)
    m.completing.value = true
    expect(api._blockedByCompletion()).toBe(true)
    m.completing.value = false
    m.unknown.value = true
    expect(api._blockedByCompletion()).toBe(true)
    expect(api._blockedByCompletion({ resumingSessionId: 's1' })).toBe(false)
  })
})
