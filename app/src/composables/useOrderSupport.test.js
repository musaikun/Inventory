// 発注の支え（composables/useOrderSupport.js）。履歴・設定・セッションの口は差し替え、
// 前回の棚卸の繰り越し（2日以内・訊いてから）・発注なしの印・まだ決めていない品目・下書きの復元を見る。
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ref, reactive } from 'vue'

const m = vi.hoisted(() => ({}))
vi.mock('./useConfig.js', () => ({ useConfig: () => ({ config: m.config }) }))
vi.mock('./useHistory.js', () => ({ useHistory: () => ({ getSnapshots: () => m.snaps }) }))
vi.mock('./useOrders.js', () => ({ useOrders: () => ({ getOrders: () => [], getLearningEvents: () => [] }) }))
vi.mock('./useMovements.js', () => ({ useMovements: () => ({ getMovements: () => [] }) }))
vi.mock('./useSession.js', () => ({ useSession: () => ({ pendingSession: m.pendingSession }) }))
vi.mock('./useStore.js', async () => { const { ref } = await import('vue'); return { shopCode: ref('S1') } })
const st = await import('./sessionScreenState.js')
const { useOrderSupport } = await import('./useOrderSupport.js')

let api, ask
beforeEach(() => {
  localStorage.clear()
  st.resetSessionScreenState()
  m.config = reactive({ order: ['トマト', 'なす', 'しそ'], hiddenItems: ['しそ'] })
  m.snaps = []
  m.pendingSession = ref({ id: 'p1' })
  ask = vi.fn(async () => true)
  api = useOrderSupport({ _ask: ask })
})

describe('useOrderSupport', () => {
  it('発注の ID はセッションごと。無ければ店のコード', () => {
    expect(api._orderId()).toBe('ord_p1')
    m.pendingSession.value = null
    expect(api._orderId()).toBe('ord_S1')
  })

  it('2日以内の棚卸だけ、訊いてから繰り越し、端末に置く', async () => {
    const savedAt = new Date(Date.now() - 60 * 60 * 1000).toISOString()
    m.snaps = [{ savedAt, items: [{ item: 'トマト', qty: 3, unit: '個' }, { item: 'なす', qty: null }] }]
    await api._offerCarryStock()
    expect(ask).toHaveBeenCalledTimes(1)
    expect(api.carriedStock.value.items).toEqual({ トマト: { qty: 3, unit: '個' } })
    expect(JSON.parse(localStorage.getItem('order_carry_ord_p1')).items.トマト.qty).toBe(3)
  })

  it('古い棚卸は訊かない。断れば入れない', async () => {
    m.snaps = [{ savedAt: new Date(Date.now() - 3 * 24 * 60 * 60 * 1000).toISOString(), items: [{ item: 'トマト', qty: 3 }] }]
    await api._offerCarryStock()
    expect(ask).not.toHaveBeenCalled()
    m.snaps = [{ savedAt: new Date().toISOString(), items: [{ item: 'トマト', qty: 3 }] }]
    ask.mockResolvedValue(false)
    await api._offerCarryStock()
    expect(api.carriedStock.value).toBe(null)
  })

  it('発注なしの印と、まだ決めていない品目（非表示は入れない）', () => {
    st.orderDraft.value = { トマト: { orderQty: 2 } }
    expect(api._orderUndecided()).toEqual(['なす'])
    api._setOrderNone('なす', true)
    expect(api._orderUndecided()).toEqual([])
    expect(JSON.parse(localStorage.getItem('order_none_ord_p1'))).toEqual(['なす'])
    api._setOrderNone('なす', false)
    expect(st.orderNone.value).toEqual([])
  })

  it('下書きの復元: 繰り越し・発注数・発注なし（発注数のある品目は発注なしから外す）', () => {
    localStorage.setItem('order_carry_ord_p1', JSON.stringify({ date: 'd', items: { トマト: { qty: 1 } } }))
    localStorage.setItem('order_draft_ord_p1', JSON.stringify({ なす: { orderQty: 4 } }))
    localStorage.setItem('order_none_ord_p1', JSON.stringify(['なす', 'トマト']))
    api._restoreOrderDraft()
    expect(api.carriedStock.value.items.トマト.qty).toBe(1)
    expect(st.orderDraft.value.なす.orderQty).toBe(4)
    expect(st.orderNone.value).toEqual(['トマト'])
  })

  it('壊れた下書きは空に戻す', () => {
    localStorage.setItem('order_draft_ord_p1', '{')
    localStorage.setItem('order_none_ord_p1', '"x"')
    api._restoreOrderDraft()
    expect(st.orderDraft.value).toEqual({})
    expect(st.orderNone.value).toEqual([])
  })
})
