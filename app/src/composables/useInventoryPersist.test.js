// 進行中の在庫の D1 への保存と復旧（composables/useInventoryPersist.js）。
// 在庫と D1 の口は差し替え、いつ送り・失効時にどうし・戻すときに何を採るかを見る。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ref, reactive, nextTick, createApp, h } from 'vue'

const m = vi.hoisted(() => ({}))
vi.mock('./useInventory.js', () => ({
  useInventory: () => ({ inventory: m.inventory, recountFlags: m.flags, itemNotes: {}, isCompleted: m.isCompleted }),
  applyRemoteUpdate: (...a) => m.got.push(['update', ...a]),
  applyRemoteRemove: (...a) => m.got.push(['remove', ...a]),
  applyPersistedInventory: (...a) => m.got.push(['whole', ...a]),
  getRemovedAt: () => ({}),
  mergeNotes: () => {},
  setOpenSession: (fn) => { m.openSession = fn },
  absorbOtherTab: (raw) => m.absorbed.push(raw),
}))
vi.mock('./useSync.js', () => ({ mergeAuditLog: (a) => m.got.push(['audit', a]) }))
vi.mock('./useStore.js', async () => {
  const { ref } = await import('vue')
  return {
    shopCode: m.shopCode = ref('ABC'),
    saveInventoryToD1: (p) => m.saved.push(p),
    loadInventoryFromD1: async () => m.remote,
    queuePendingSave: (...a) => m.queued.push(a),
  }
})
vi.mock('./useAuditSync.js', () => ({ loadAuditFromD1: async () => [{ id: 'a1' }] }))
const { useInventoryPersist } = await import('./useInventoryPersist.js')

let d, api, app
beforeEach(() => {
  vi.useFakeTimers()
  m.shopCode.value = 'ABC'
  Object.assign(m, { inventory: reactive({}), flags: reactive({}), isCompleted: ref(false), got: [], saved: [], queued: [], absorbed: [], remote: null })
  d = { currentView: ref('session'), pendingSession: ref({ id: 's1' }), syncActive: ref(false), syncIsHost: ref(false), queueConfigSave: vi.fn() }
  app = createApp({ setup() { api = useInventoryPersist(d); return () => h('div') } })
  app.mount(document.createElement('div'))
})
afterEach(() => { app.unmount(); vi.useRealTimers() })

describe('useInventoryPersist: 保存', () => {
  it('前の保存から 30 秒過ぎていればすぐ送り、続けて変われば 3 秒待つ。ゲストは送らない', async () => {
    m.inventory.トマト = { qty: 1 }
    await nextTick()
    expect(m.saved[0]).toMatchObject({ inventory: { トマト: { qty: 1 } }, sessionId: 's1' })
    m.inventory.トマト = { qty: 2 }
    await nextTick()
    vi.advanceTimersByTime(2999)
    expect(m.saved).toHaveLength(1)
    vi.advanceTimersByTime(1)
    expect(m.saved).toHaveLength(2)
    d.syncActive.value = true
    m.inventory.トマト = { qty: 3 }
    await nextTick(); vi.advanceTimersByTime(5000)
    expect(m.saved).toHaveLength(2)
  })

  it('失効したら、待っている在庫の保存を送らずにキューへ入れる', async () => {
    m.inventory.トマト = { qty: 1 }
    await nextTick()   // 1回目はすぐ送る
    m.inventory.トマト = { qty: 2 }
    await nextTick()   // 2回目は待つ
    api._flushDebouncedSavesToQueue('ABC')
    vi.advanceTimersByTime(5000)
    expect(d.queueConfigSave).toHaveBeenCalledWith('ABC')
    expect(m.queued[0][0]).toBe('inventory')
    expect(m.queued[0][1].inventory).toEqual({ トマト: { qty: 2 } })
    expect(m.queued[0][2]).toEqual({ shopCode: 'ABC' })
    expect(m.saved).toHaveLength(1)
  })
})

describe('useInventoryPersist: 同じブラウザの別のタブ', () => {
  it('在庫が書かれた知らせだけを取り込む。棚卸の画面を開いていなければ取り込む先を渡さない', () => {
    window.dispatchEvent(new StorageEvent('storage', { key: 'inventory_v1', newValue: '{"data":{}}' }))
    window.dispatchEvent(new StorageEvent('storage', { key: 'inventory_config_v1', newValue: '{}' }))
    expect(m.absorbed).toEqual(['{"data":{}}'])
    expect(m.openSession()).toBe('s1')
    d.currentView.value = 'sessions'
    expect(m.openSession()).toBeNull()
  })
})

describe('useInventoryPersist: 復旧', () => {
  it('別のセッションの在庫は戻さない。手元が空なら丸ごと戻す', async () => {
    m.remote = { sessionId: 's0', inventory: { トマト: { qty: 3 } } }
    await api._restoreInventoryFromD1()
    expect(m.got).toEqual([])
    m.remote = { sessionId: 's1', inventory: { トマト: { qty: 3 } }, recountFlags: {} }
    await api._restoreInventoryFromD1()
    expect(m.got).toEqual([['whole', { トマト: { qty: 3 } }, {}]])
  })

  it('手元に入力があれば品目ごとに新しい方を採り、消された品目は消す', async () => {
    m.inventory.トマト = { qty: 1, updatedAt: 10 }
    m.inventory.なす = { qty: 1, updatedAt: 5 }
    m.inventory.きゅうり = { qty: 1, updatedAt: 1 }
    m.remote = {
      sessionId: 's1',
      inventory: { トマト: { qty: 9, updatedAt: 8 }, なす: { qty: 4, unit: '本', updatedAt: 6 } },
      removedAt: { きゅうり: 3 },
    }
    await api._restoreInventoryFromD1()
    expect(m.got).toEqual([['update', 'なす', 4, '本', '', 6], ['remove', 'きゅうり']])
  })

  it('変更履歴を D1 から取り込む', async () => {
    await api._restoreAuditFromD1('s1')
    expect(m.got).toEqual([['audit', [{ id: 'a1' }]]])
  })
})
