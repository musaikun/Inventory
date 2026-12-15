// 数量の確認と候補の選択（composables/useQuantityConfirm.js）。
// 品目と在庫・同期の送信は差し替え、確定したら何を記録・配信し、次にどこへ進むかを見る。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { ref, reactive, computed, nextTick, effectScope } from 'vue'

const m = vi.hoisted(() => ({}))
vi.mock('./useConfig.js', () => ({ useConfig: () => ({ config: m.config, addItem: m.addItem, setItemCategory: m.setItemCategory, registerAlias: m.registerAlias }) }))
vi.mock('./useInventory.js', () => ({ useInventory: () => ({ inventory: m.inventory, setItem: m.setItem, removeItem: m.removeItem }) }))
vi.mock('./useSync.js', () => ({
  broadcastTyping: (...a) => m.sent.push(['typing', ...a]),
  broadcastUpdate: (...a) => m.sent.push(['update', ...a]),
  broadcastRemove: (...a) => m.sent.push(['remove', ...a]),
  broadcastOrderUpdate: (...a) => m.sent.push(['order', ...a]),
  broadcastOrderRemove: (...a) => m.sent.push(['orderRemove', ...a]),
  get typingMap() { return m.typingMap },
  get lockedIngredients() { return m.locked },
}))
vi.mock('./useDeviceId.js', async () => { const { ref } = await import('vue'); return { deviceName: ref('厨房') } })
vi.mock('../utils/analytics.js', () => ({ track: vi.fn() }))
vi.mock('../utils/planLimits.js', () => ({ canAddItem: () => m.canAdd, FREE_ITEM_LIMIT: 30 }))
const st = await import('./sessionScreenState.js')
const { useQuantityConfirm } = await import('./useQuantityConfirm.js')

let scope, d, api
function setup({ sync = false, order = ['トマト', 'なす', 'きゅうり'] } = {}) {
  st.resetSessionScreenState()
  Object.assign(m, {
    config: reactive({ order, units: { トマト: '個' }, categories: {}, lotSizes: {} }),
    inventory: reactive({}), sent: [], typingMap: {}, locked: new Set(), canAdd: true,
    addItem: vi.fn((n) => m.config.order.push(n)), setItemCategory: vi.fn(), registerAlias: vi.fn(),
    setItem: vi.fn((n, q, u) => { m.inventory[n] = { qty: q, unit: u } }), removeItem: vi.fn((n) => { delete m.inventory[n] }),
  })
  const table = { getNextVisibleItem: (i) => order[order.indexOf(i) + 1] ?? null, getPrevVisibleItem: (i) => order[order.indexOf(i) - 1] ?? null, revealItem: vi.fn() }
  d = {
    syncActive: ref(sync), inventoryTableRef: ref(table), searchInputRef: ref({ focus: vi.fn() }),
    confirmExisting: computed(() => st.confirmState.value ? (m.inventory[st.confirmState.value.ingredient] ?? null) : null),
    inputLocked: ref(false), tapContinuous: true,
    isListening: ref(false), stopVoice: vi.fn(), _restartIfContinuous: vi.fn(), showToast: vi.fn(), openUpgrade: vi.fn(), markActivity: vi.fn(),
    _localAudit: vi.fn(), _replenishFor: vi.fn(() => null), _setOrderNone: vi.fn(), _persistOrderDraft: vi.fn(),
  }
  scope = effectScope()
  api = scope.run(() => useQuantityConfirm(d))
}
const confirm = (over = {}) => api.onConfirm({ ingredient: st.confirmState.value.ingredient, qty: 3, unit: '個', category: '', isAdd: false, isNew: false, ...over })

beforeEach(() => vi.useFakeTimers())
afterEach(() => { scope?.stop(); vi.useRealTimers() })

describe('useQuantityConfirm: 開く', () => {
  it('品目の単位を固定して開き、声を止める', () => {
    setup()
    d.isListening.value = true
    api.openConfirm('トマト', null, '', 'search')
    expect(st.confirmState.value).toMatchObject({ ingredient: 'トマト', unit: '個', unitLocked: true, source: 'search', orderMode: false })
    expect(d.stopVoice).toHaveBeenCalled()
  })

  it('同期中に他の人が入力中・競合中の品目は開かない', () => {
    setup({ sync: true })
    m.typingMap = { なす: { name: '佐藤' } }
    api.openConfirm('なす', null, '')
    expect(st.confirmState.value).toBeNull()
    m.locked.add('きゅうり')
    api.openConfirm('きゅうり', null, '')
    expect(st.confirmState.value).toBeNull()
    expect(d.showToast).toHaveBeenCalledTimes(2)
  })

  it('同期中は入力中を知らせ、開いている間 7 秒ごとに知らせ直す', () => {
    setup({ sync: true })
    api.openConfirm('トマト', null, '')
    expect(m.sent).toEqual([['typing', 'トマト', true]])
    vi.advanceTimersByTime(7000)
    expect(m.sent.length).toBe(2)
  })
})

describe('useQuantityConfirm: 確定', () => {
  it('ひとりなら在庫に入れて手元の記録に付け、検索欄へ戻る', async () => {
    setup()
    st.searchText.value = 'トマ'
    api.openConfirm('トマト', null, '個', 'search')
    confirm()
    expect(m.setItem).toHaveBeenCalledWith('トマト', 3, '個', false, '厨房')
    expect(d._localAudit).toHaveBeenCalledWith('トマト', 'new', 3, 3, '個')
    expect(st.confirmState.value).toBeNull()
    expect(st.searchText.value).toBe('')
    await nextTick()
    expect(d.searchInputRef.value.focus).toHaveBeenCalled()
  })

  it('同期中は送って、手元の記録には付けない。足すときは今の数に足した数を送る', () => {
    setup({ sync: true })
    m.inventory['トマト'] = { qty: 2, unit: '個' }
    api.openConfirm('トマト', null, '個', 'search')
    confirm({ qty: 3, isAdd: true })
    expect(d._localAudit).not.toHaveBeenCalled()
    expect(m.sent).toContainEqual(['update', 'トマト', 5, '個', '厨房', true])
  })

  it('表から開いたら、確定の後に次の品目を開く', async () => {
    setup()
    api.onTableTap('トマト')
    confirm()
    await nextTick()
    expect(st.confirmState.value?.ingredient).toBe('なす')
  })

  it('新しい品目が上限なら記録せずに閉じる', () => {
    setup()
    m.canAdd = false
    api.openConfirm('ピーマン', null, '', 'search', { isNew: true })
    confirm({ isNew: true })
    expect(d.openUpgrade).toHaveBeenCalled()
    expect(m.setItem).not.toHaveBeenCalled()
    expect(st.confirmState.value).toBeNull()
  })

  it('数を入れずに確定した新しい品目は、名前だけ登録する', () => {
    setup()
    api.openConfirm('ピーマン', null, '', 'search', { isNew: true })
    confirm({ qty: null, isNew: true })
    expect(m.addItem).toHaveBeenCalled()
    expect(m.setItem).not.toHaveBeenCalled()
  })

  it('発注: 発注数があれば下書きに入れて保存し、0 なら下書きから外す', () => {
    setup()
    st.sessionMode.value = 'order'
    api.openConfirm('トマト', null, '個', 'table')
    api.onConfirm({ ingredient: 'トマト', stock: null, orderQty: 4, unit: '個', lot: 1, orderMode: true })
    expect(st.orderDraft.value['トマト']).toMatchObject({ orderQty: 4, by: '厨房' })
    expect(d._setOrderNone).toHaveBeenCalledWith('トマト', false)
    api._applyOrderConfirm({ ingredient: 'トマト', stock: null, orderQty: 0, unit: '個', lot: 1 })
    expect(st.orderDraft.value['トマト']).toBeUndefined()
    expect(d._setOrderNone).toHaveBeenLastCalledWith('トマト', true)
    expect(d._persistOrderDraft).toHaveBeenCalledTimes(2)
  })
})

describe('useQuantityConfirm: 閉じる・未入力に戻す・候補', () => {
  it('バーコードから開いたものは、やめてもカメラに戻る', () => {
    setup()
    api.openConfirm('トマト', null, '', 'barcode')
    api.onCancelConfirm()
    expect(st.confirmState.value).toBeNull()
    expect(st.showBarcode.value).toBe(true)
  })

  it('未入力に戻すと在庫から消し、手元の記録に付ける', () => {
    setup()
    m.inventory['トマト'] = { qty: 2, unit: '個' }
    api.openConfirm('トマト', null, '')
    api.onConfirmRevert()
    expect(m.removeItem).toHaveBeenCalledWith('トマト')
    expect(d._localAudit).toHaveBeenCalledWith('トマト', 'remove', -2, 0, '個')
    expect(st.confirmState.value).toBeNull()
  })

  it('候補を選ぶと言い方を覚えて開き、確定の後に残りの候補へ戻る', () => {
    setup()
    st.candidateState.value = { searchTerm: 'とま', matched: ['トマト', 'ミニトマト'], qty: 2, unit: '' }
    api.onCandidateSelect('トマト')
    expect(m.registerAlias).toHaveBeenCalledWith('とま', 'トマト')
    expect(st.confirmState.value?.ingredient).toBe('トマト')
    confirm()
    expect(st.candidateState.value).toMatchObject({ matched: ['ミニトマト'] })
  })

  it('左右の送りは今の値を保存して隣の品目へ。端では動かない', () => {
    setup()
    api.onTableTap('なす')
    expect(api.confirmCanPrev.value).toBe(true)
    api.onConfirmNavigate({ dir: 'prev', ingredient: 'なす', qty: 1, unit: '', isAdd: false, isNew: false })
    expect(m.setItem).toHaveBeenCalledWith('なす', 1, '', false, '厨房')
    expect(st.confirmState.value?.ingredient).toBe('トマト')
    expect(api.confirmSlide.value).toBe('prev')
    api.onConfirmNavigate({ dir: 'prev', ingredient: 'トマト', qty: 1, unit: '', skip: true })
    expect(st.confirmState.value?.ingredient).toBe('トマト')
  })
})
