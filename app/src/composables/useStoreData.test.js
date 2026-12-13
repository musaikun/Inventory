// 店のデータを D1 から読む（composables/useStoreData.js）。
// D1 の口と履歴・入出庫・発注は差し替え、何を当て・何を送り直すかを見る。
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ref, reactive, nextTick } from 'vue'

const m = vi.hoisted(() => ({}))
vi.mock('./useConfig.js', () => ({ useConfig: () => ({ config: m.config }) }))
vi.mock('./useInventory.js', () => ({ useInventory: () => ({ isCompleted: m.isCompleted }) }))
vi.mock('./useHistory.js', () => ({
  useHistory: () => ({
    applyRemoteHistory: (h) => m.calls.push(['history', h.length]),
    markSnapshotSynced: (...a) => m.calls.push(['synced', ...a]),
    dropLocalEdit: (id) => m.calls.push(['drop', id]),
    getSnapshots: () => m.local,
  }),
}))
vi.mock('./useMovements.js', () => ({ useMovements: () => ({ applyRemoteMovements: (r) => m.calls.push(['movements', r.length]) }) }))
vi.mock('./useOrders.js', () => ({ useOrders: () => ({ applyRemoteOrders: (r) => m.calls.push(['orders', r.length]) }) }))
vi.mock('./useStore.js', async () => {
  const { ref } = await import('vue')
  return {
    shopCode: ref('ABC'),
    saveSnapshotToD1: async (p) => { m.calls.push(['push', p.sessionId]); return m.pushResult },
    loadHistoryFromD1: async () => m.remoteHistory,
    loadConfigFromD1: async () => m.remoteConfig,
    loadOrdersFromD1: async () => [{ id: 'o1' }],
    loadMovementsFromD1: async () => [{ id: 'm1' }, { id: 'm2' }],
  }
})
vi.mock('../services/historyBackfill.js', () => ({
  missingSnapshots: (local, remote, { activeSessionIds }) => local.filter(x => !activeSessionIds.includes(x.sessionId)),
}))
const { useStoreData } = await import('./useStoreData.js')

let d, api
beforeEach(() => {
  Object.assign(m, {
    config: reactive({ isCustom: false }), isCompleted: ref(false), calls: [], pushResult: { ok: true, result: { rev: 2 } },
    local: [{ sessionId: 's1', date: '2026-12-01', localRev: 1, dirty: true }, { sessionId: 's2', date: '2026-12-02' }], remoteHistory: [], remoteConfig: { order: ['トマト'] },
  })
  d = { currentView: ref('sessions'), pendingSession: ref(null), homeTab: ref('home'), _adoptConfigFromD1: vi.fn() }
  api = useStoreData(d)
})

describe('useStoreData', () => {
  it('端末にしか無いスナップショットを送り直す。進行中のセッションは送らない', async () => {
    d.pendingSession.value = { id: 's2' }
    expect(await api._syncHistoryFromD1([{ sessionId: 's0' }])).toBe(1)
    expect(m.calls).toEqual([['history', 1], ['push', 's1'], ['synced', 's1', { rev: 2 }, 1]])
  })

  it('確定済みで断られたら、端末の訂正を捨ててサーバーの版を読み直す', async () => {
    m.pushResult = { ok: false, rejected: { code: 'snapshot_locked' } }
    m.remoteHistory = [{ sessionId: 's1' }]
    expect(await api._pushSnapshot({ sessionId: 's1' })).toBe('locked')
    expect(m.calls).toEqual([['push', 's1'], ['drop', 's1'], ['history', 1]])
  })

  it('セッションを開くと画面を移し、進行中で自分の品目でなければ設定は当てない', async () => {
    d.pendingSession.value = { id: 's9' }
    await api._startSessionView()
    expect(d.currentView.value).toBe('session')
    expect(d._adoptConfigFromD1).not.toHaveBeenCalled()
    m.config.isCustom = true
    await api._startSessionView()
    expect(d._adoptConfigFromD1).toHaveBeenCalledWith({ order: ['トマト'] })
  })

  it('ログインの後は設定・履歴に続けて入出庫と発注も読む', async () => {
    await api._pullAccountConfig()
    expect(d._adoptConfigFromD1).toHaveBeenCalled()
    expect(m.calls.slice(-2)).toEqual([['movements', 2], ['orders', 1]])
  })

  it('在庫タブを開くたびに入出庫を読み直す', async () => {
    d.homeTab.value = 'sessions'
    await nextTick(); await Promise.resolve(); await Promise.resolve()
    expect(m.calls).toEqual([['movements', 2]])
  })
})
