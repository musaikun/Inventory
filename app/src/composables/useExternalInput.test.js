// 外から数を入れる（composables/useExternalInput.js）。設定・在庫・同期の口は差し替え、
// バーコードは登録した品目だけ数量の確認を開くこと、CSV の復元は棚卸の画面で・入力できるときだけ行い、無い品目は足すことを見る。
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ref, reactive } from 'vue'

const m = vi.hoisted(() => ({}))
vi.mock('./useConfig.js', () => ({
  useConfig: () => ({
    config: m.config,
    addItem: (...a) => { m.calls.push(['add', ...a]); m.config.order.push(a[0]) },
    setItemExtras: (...a) => m.calls.push(['extras', ...a]),
  }),
}))
vi.mock('./useInventory.js', () => ({ useInventory: () => ({ updateQty: (...a) => m.calls.push(['qty', ...a]) }) }))
vi.mock('./useSync.js', async () => {
  const { computed } = await import('vue')
  return { useSync: () => ({ isActive: computed(() => m.active) }), broadcastUpdate: (...a) => m.calls.push(['broadcast', ...a]) }
})
vi.mock('./useDeviceId.js', async () => { const { ref } = await import('vue'); return { deviceName: ref('自分') } })
const st = await import('./sessionScreenState.js')
const { useExternalInput } = await import('./useExternalInput.js')

let d, api
beforeEach(() => {
  st.resetSessionScreenState()
  Object.assign(m, { config: reactive({ order: ['トマト'], units: { トマト: '個' }, codes: { トマト: '4901' } }), calls: [], active: false })
  d = { currentView: ref('session'), inputLocked: ref(false), showToast: vi.fn(), markActivity: vi.fn(), openConfirm: vi.fn() }
  api = useExternalInput(d)
})

describe('useExternalInput', () => {
  it('バーコード: 登録した品目なら数量の確認を開き、カメラを閉じて読んだ値を覚える', () => {
    st.showBarcode.value = true
    api.onBarcodeScanned('4901')
    expect(st.showBarcode.value).toBe(false)
    expect(st.lastBarcode.value).toBe('4901')
    expect(d.openConfirm).toHaveBeenCalledWith('トマト', null, '個', 'barcode')
    api.onBarcodeScanned('0000')
    expect(d.openConfirm).toHaveBeenCalledTimes(1)
    expect(d.showToast).toHaveBeenLastCalledWith('バーコード「0000」は未登録です', 3200, 'warning')
  })

  it('CSV の復元: ある品目は数を入れ、無い品目は足す。同期中は配る', () => {
    m.active = true
    api.onRestoreInventory([
      { name: 'トマト', qty: 3 },
      { name: 'なす', qty: 2, price: 50, unit: '本', lotSize: '5' },
      { name: '', qty: 1 }, { name: 'x', qty: '1' },
    ])
    expect(m.calls).toEqual([
      ['qty', 'トマト', 3, '個', '自分'], ['broadcast', 'トマト', 3, '個', '自分'],
      ['add', 'なす', 50, null, '本', null], ['extras', 'なす', { lotSize: '5', prevMonth: undefined }],
      ['qty', 'なす', 2, '本', '自分'], ['broadcast', 'なす', 2, '本', '自分'],
    ])
    expect(d.markActivity).toHaveBeenCalled()
    expect(d.showToast).toHaveBeenCalledWith('2件の数量を復元しました（新規1件）', 4500, 'success')
  })

  it('CSV の復元: 棚卸の画面でない・完了済みなら何もしない', () => {
    d.currentView.value = 'sessions'
    api.onRestoreInventory([{ name: 'トマト', qty: 3 }])
    d.currentView.value = 'session'; d.inputLocked.value = true
    api.onRestoreInventory([{ name: 'トマト', qty: 3 }])
    expect(m.calls).toEqual([])
    expect(d.showToast).toHaveBeenCalledTimes(2)
  })
})
