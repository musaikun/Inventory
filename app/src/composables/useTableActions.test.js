// 棚卸の表の操作（composables/useTableActions.js）。
// 品目と在庫・同期の送信・確かめる画面は差し替え、何を記録・配信するかを見る。
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ref, reactive } from 'vue'

const m = vi.hoisted(() => ({}))
vi.mock('./useConfig.js', () => ({ useConfig: () => ({ config: m.config, updateConfigItem: m.updateConfigItem, setItemTag: m.setItemTag, markHideCandidate: m.markHideCandidate }) }))
vi.mock('./useInventory.js', () => ({
  useInventory: () => ({ inventory: m.inventory, recountFlags: m.flags, isCompleted: m.isCompleted, setItem: m.setItem, updateQty: m.updateQty, removeItem: m.removeItem, setRecountFlag: m.setRecountFlag }),
}))
vi.mock('./useSync.js', () => ({
  broadcastUpdate: (...a) => m.sent.push(['update', ...a]),
  broadcastRemove: (...a) => m.sent.push(['remove', ...a]),
  broadcastRecountFlag: (...a) => m.sent.push(['flag', ...a]),
  get lockedIngredients() { return m.locked },
}))
vi.mock('./useDeviceId.js', async () => { const { ref } = await import('vue'); return { deviceName: ref('厨房') } })
vi.mock('./askConfirm.js', () => ({ askConfirm: (...a) => m.askConfirm(...a), askText: (...a) => m.askText(...a) }))
const st = await import('./sessionScreenState.js')
const { useTableActions } = await import('./useTableActions.js')

let d, api
function setup({ sync = false } = {}) {
  st.resetSessionScreenState()
  Object.assign(m, {
    config: reactive({ order: ['トマト', 'なす'], units: { トマト: '個' }, lotSizes: {} }),
    inventory: reactive({}), flags: reactive({}), isCompleted: ref(false), sent: [], locked: new Set(),
    updateConfigItem: vi.fn(() => true), setItemTag: vi.fn(), markHideCandidate: vi.fn(() => true),
    setItem: vi.fn((n, q, u) => { m.inventory[n] = { qty: q, unit: u } }),
    updateQty: vi.fn((n, q, u) => { m.inventory[n] = { qty: q, unit: u } }),
    removeItem: vi.fn((n) => { delete m.inventory[n] }),
    setRecountFlag: vi.fn((n, on) => { m.flags[n] = on }),
    askConfirm: vi.fn(async () => true), askText: vi.fn(async () => '2'),
  })
  d = {
    syncActive: ref(sync), inputLocked: ref(false), showToast: vi.fn(), markActivity: vi.fn(),
    _localAudit: vi.fn(), _applyOrderConfirm: vi.fn(),
  }
  api = useTableActions(d)
}
beforeEach(() => setup())

describe('useTableActions: 品目の編集の保存', () => {
  it('名前を変えたら古い在庫を消し、数を新しい名前で入れ直して配信する', () => {
    setup({ sync: true })
    m.inventory.トマト = { qty: 3, unit: '個' }
    api.onEditSave({ originalName: 'トマト', name: 'ミニトマト', qty: null, unit: '', category: '', price: '120', tagA: 'A', tagB: undefined })
    expect(m.updateConfigItem).toHaveBeenCalledWith('トマト', 'ミニトマト', 120, null, '')
    expect(m.setItemTag).toHaveBeenCalledWith('ミニトマト', 0, 'A')
    expect(m.setItemTag).toHaveBeenCalledTimes(1)
    expect(m.sent).toEqual([['remove', 'トマト'], ['update', 'ミニトマト', 3, '個', '厨房']])
    expect(m.inventory).toEqual({ ミニトマト: { qty: 3, unit: '個' } })
  })

  it('使われている名前なら知らせて何もしない', () => {
    m.updateConfigItem.mockReturnValue(false)
    api.onEditSave({ originalName: 'トマト', name: 'なす', qty: 1 })
    expect(d.showToast).toHaveBeenCalledWith('その品目名は既に使われています', 3000, 'warning')
    expect(m.updateQty).not.toHaveBeenCalled()
  })
})

describe('useTableActions: 払って 0', () => {
  it('数の無い品目は確かめずに 0、ひとりなら記録を付ける', async () => {
    await api.onSwipeZero('なす')
    expect(m.askConfirm).not.toHaveBeenCalled()
    expect(m.setItem).toHaveBeenCalledWith('なす', 0, '', false, '厨房')
    expect(d._localAudit).toHaveBeenCalledWith('なす', 'new', 0, 0, '')
  })

  it('数が入っていれば確かめ、やめたら変えない', async () => {
    m.inventory.トマト = { qty: 4, unit: '個' }
    m.askConfirm.mockResolvedValue(false)
    await api.onSwipeZero('トマト')
    expect(m.askConfirm).toHaveBeenCalled()
    expect(m.setItem).not.toHaveBeenCalled()
  })

  it('競合中の品目は払えない', async () => {
    setup({ sync: true })
    m.locked.add('トマト')
    await api.onSwipeZero('トマト')
    expect(m.setItem).not.toHaveBeenCalled()
    expect(d.showToast).toHaveBeenCalledWith('「トマト」の競合を先に解決してください', 2500, 'warning')
  })

  it('発注では発注数を 0 に決める', async () => {
    st.sessionMode.value = 'order'
    await api.onSwipeZero('トマト')
    expect(d._applyOrderConfirm).toHaveBeenCalledWith({ ingredient: 'トマト', stock: null, orderQty: 0, unit: '個', lot: 1 })
    expect(m.setItem).not.toHaveBeenCalled()
  })
})

describe('useTableActions: 長押しでまとめて', () => {
  it('数を入れる: 入っている品目は1回だけ確かめ、競合中は飛ばす', async () => {
    setup({ sync: true })
    m.inventory.トマト = { qty: 4, unit: '個' }
    m.locked.add('きゅうり')
    await api.onBulk({ action: 'qty', items: ['トマト', 'なす', 'きゅうり'] })
    expect(m.askConfirm).toHaveBeenCalledTimes(1)
    expect(m.sent).toEqual([['update', 'トマト', 2, '個', '厨房', false], ['update', 'なす', 2, '', '厨房', false]])
    expect(d.showToast).toHaveBeenCalledWith('2品目を 2 にしました（競合中の1品目はそのまま）')
  })

  it('あとで数える: 印の無い品目だけに付けて配信する', async () => {
    setup({ sync: true })
    m.flags.トマト = true
    await api.onBulk({ action: 'later', items: ['トマト', 'なす'] })
    expect(m.sent).toEqual([['flag', 'なす', true]])
  })

  it('完了した棚卸では何もしない', async () => {
    m.isCompleted.value = true
    await api.onBulk({ action: 'candidate', items: ['トマト'] })
    expect(m.markHideCandidate).not.toHaveBeenCalled()
  })
})
