// 品目の編集（composables/useItemEdit.js）。品目と在庫・同期の送信・権限は差し替え、何を消し・配信するかを見る。
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ref, reactive } from 'vue'

const m = vi.hoisted(() => ({}))
vi.mock('./useConfig.js', () => ({
  useConfig: () => ({
    config: m.config, removeConfigItem: m.removeConfigItem, hideItem: m.hideItem, unhideItem: m.unhideItem,
    hideItems: m.hideItems, unhideItems: m.unhideItems, serializeConfigData: () => 'CFG',
  }),
}))
vi.mock('./useInventory.js', () => ({ useInventory: () => ({ inventory: m.inventory, updateQty: m.updateQty, removeItem: m.removeItem }) }))
vi.mock('./useSync.js', () => ({
  broadcastUpdate: (...a) => m.sent.push(['update', ...a]),
  broadcastRemove: (...a) => m.sent.push(['remove', ...a]),
  broadcastConfig: (...a) => m.sent.push(['config', ...a]),
}))
vi.mock('./useAuth.js', () => ({ can: () => m.allowed, denyMessage: () => '権限がありません' }))
const { useItemEdit } = await import('./useItemEdit.js')

let d, api
function setup({ sync = false } = {}) {
  Object.assign(m, {
    config: reactive({ order: ['トマト', 'なす'], categories: { トマト: '野菜', なす: '野菜', 牛: '肉' }, tagsA: { トマト: ['冷蔵'] }, tagsB: {} }),
    inventory: reactive({}), sent: [], allowed: true,
    removeConfigItem: vi.fn(), hideItem: vi.fn(), unhideItem: vi.fn(), hideItems: vi.fn(() => true), unhideItems: vi.fn(() => false),
    updateQty: vi.fn((n, q, u) => { m.inventory[n] = { qty: q, unit: u } }),
    removeItem: vi.fn((n) => { delete m.inventory[n] }),
  })
  d = { syncActive: ref(sync), showToast: vi.fn() }
  api = useItemEdit(d)
}
beforeEach(() => setup())

describe('useItemEdit', () => {
  it('入力の候補はジャンル・軸の値を重ねずに並べる', () => {
    expect(api.existingCategories.value).toEqual(['肉', '野菜'].sort((a, b) => a.localeCompare(b, 'ja')))
    expect(api.existingTagsA.value).toEqual(['冷蔵'])
  })

  it('古いデータで分類が数でも候補を出せる（文字にする・空は出さない）', () => {
    m.config.categories = { トマト: 5, なす: '野菜', 牛: null, 豚: '' }
    expect(api.existingCategories.value).toEqual(['5', '野菜'])
  })

  it('一覧に無い品目は編集を開かない', () => {
    api.startEditItem('牛')
    expect(api.itemEdit.value).toBe('')
    api.startEditItem('トマト')
    expect(api.itemEdit.value).toBe('トマト')
  })

  it('名前を変えて保存したら、この棚卸の数を新しい名前へ移して配信する', () => {
    setup({ sync: true })
    m.inventory.トマト = { qty: 3, unit: '個', enteredBy: '佐藤' }
    api.startEditItem('トマト')
    api.onItemEditSaved('ミニトマト')
    expect(api.itemEdit.value).toBe('')
    expect(m.inventory).toEqual({ ミニトマト: { qty: 3, unit: '個' } })
    expect(m.sent).toEqual([['update', 'ミニトマト', 3, '個', '佐藤'], ['remove', 'トマト']])
  })

  it('名前が同じなら閉じるだけ', () => {
    m.inventory.トマト = { qty: 3, unit: '個' }
    api.startEditItem('トマト')
    api.onItemEditSaved('トマト')
    expect(m.removeItem).not.toHaveBeenCalled()
  })

  it('品目を消したら在庫も消して配信する', () => {
    setup({ sync: true })
    api.onDeleteConfigItem('なす')
    expect(m.removeConfigItem).toHaveBeenCalledWith('なす')
    expect(m.sent).toEqual([['remove', 'なす']])
  })

  it('隠すのは権限が要り、同期中は設定を配信する', () => {
    setup({ sync: true })
    m.allowed = false
    api.onHideItem('トマト')
    expect(m.hideItem).not.toHaveBeenCalled()
    expect(d.showToast).toHaveBeenCalledWith('権限がありません', 3200, 'warning')
    m.allowed = true
    api.onHideItem('トマト')
    api.onHideItems(['なす'])
    api.onUnhideItems(['なす'])
    expect(m.sent).toEqual([['config', 'CFG'], ['config', 'CFG']])
  })
})
