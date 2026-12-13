// 発注数の同期と下書きの保存（composables/useOrderSync.js）。
// 同期・保存の口と発注の記録は差し替え、受けた発注数の当て方と保存先を見る。
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ref } from 'vue'

const m = vi.hoisted(() => ({ cb: {} }))
vi.mock('./useSync.js', () => ({
  setOrderCallbacks: (u, r) => { m.cb.update = u; m.cb.remove = r },
  setOrdersSnapshotCallback: (f) => { m.cb.snapshot = f },
  registerOrdersGetter: (f) => { m.cb.payload = f },
}))
vi.mock('./useStore.js', () => ({ saveOrderToD1: (r) => m.saved.push(r) }))
vi.mock('./useOrders.js', () => ({ useOrders: () => ({ upsertOrder: (r) => { m.records.push(r); return r } }) }))
vi.mock('./useDeviceId.js', async () => { const { ref } = await import('vue'); return { deviceName: ref('厨房') } })
const st = await import('./sessionScreenState.js')
const { useOrderSync, ORDER_DRAFT_PREFIX } = await import('./useOrderSync.js')

let d, api
beforeEach(() => {
  localStorage.clear()
  st.resetSessionScreenState()
  st.sessionMode.value = 'order'
  Object.assign(m, { saved: [], records: [] })
  d = { pendingSession: ref({ id: 's1' }), _orderId: () => 'ord_s1', _todayStr: () => '2026-12-13', _setOrderNone: vi.fn() }
  api = useOrderSync(d)
})
const stored = () => JSON.parse(localStorage.getItem(ORDER_DRAFT_PREFIX + 'ord_s1'))

describe('useOrderSync', () => {
  it('他の端末の発注数を下書きに当て、端末に置いて記録を組み直す（D1 へは書かない）', () => {
    m.cb.update('トマト', 4, '個', 1, '佐藤')
    expect(stored()).toMatchObject({ トマト: { orderQty: 4, unit: '個', by: '佐藤' } })
    expect(d._setOrderNone).toHaveBeenCalledWith('トマト', false)
    expect(m.records.at(-1)).toMatchObject({ id: 'ord_s1', date: '2026-12-13', sessionId: 's1', lines: [{ item: 'トマト', qty: 4, unit: '個' }] })
    expect(m.saved).toEqual([])
  })

  it('他の端末で発注なしにしたら印を付け、発注数を 0 にする', () => {
    m.cb.update('トマト', 4, '個', 1, '佐藤')
    m.cb.remove('トマト')
    expect(d._setOrderNone).toHaveBeenLastCalledWith('トマト', true)
    expect(m.records.at(-1).lines).toEqual([])
  })

  it('参加時の一括を当て、送る中身に入れた人を添える', () => {
    m.cb.snapshot({ なす: { orderQty: 2, unit: '本' } })
    expect(st.orderDraft.value.なす).toMatchObject({ orderQty: 2 })
    expect(m.cb.payload()).toBeTruthy()
  })

  it('自分で決めた下書きは D1 へも保存する。棚卸では記録を組まない', () => {
    st.orderDraft.value = { トマト: { orderQty: 3, unit: '個' } }
    api._persistOrderDraft()
    expect(m.saved).toHaveLength(1)
    st.sessionMode.value = 'stock'
    expect(api._upsertOrderRecord()).toBeNull()
  })
})
