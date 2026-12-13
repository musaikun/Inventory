// 外から数を入れる: バーコードを読んだら品目の数量の確認を開く・棚卸結果の CSV から数量を戻す（App.vue から移した・TS-001 段階A）
import { useConfig } from './useConfig.js'
import { useInventory } from './useInventory.js'
import { useSync, broadcastUpdate } from './useSync.js'
import { deviceName } from './useDeviceId.js'
import { showBarcode, lastBarcode } from './sessionScreenState.js'

export function useExternalInput({ currentView, inputLocked, showToast, markActivity, openConfirm }) {
  const { config, addItem, setItemExtras } = useConfig()
  const { updateQty } = useInventory()
  const { isActive: syncActive } = useSync()

  // バーコードスキャン: 品目コードと照合して確認モーダルを開く
  function onBarcodeScanned(text) {
    showBarcode.value = false
    lastBarcode.value = text            // 連続スキャンでカメラに戻った直後の同一商品を無視するため記録
    const item = Object.entries(config.codes ?? {}).find(([, code]) => code === text)?.[0]
    if (item) {
      showToast(`バーコード認識: ${item}`, 2000, 'success')
      // source='barcode' にすると、数量入力完了後すぐカメラに戻る（連続スキャン）
      openConfirm(item, null, config.units?.[item] || '', 'barcode')
    } else {
      showToast(`バーコード「${text}」は未登録です`, 3200, 'warning')
    }
  }

  // 棚卸結果CSVから入力（数量）を復元する。
  // 同名品目があればその数量を復元、無ければ新規追加して数量を入れる（数量のみ・単価は現リスト優先）。
  function onRestoreInventory(rows) {
    if (!Array.isArray(rows) || rows.length === 0) return
    if (currentView.value !== 'session') {
      showToast('棚卸セッションを開始してから復元してください', 4000, 'warning')
      return
    }
    if (inputLocked.value) { showToast('完了済みのため復元できません', 3000, 'warning'); return }

    let restored = 0, added = 0
    for (const r of rows) {
      if (!r?.name || typeof r.qty !== 'number') continue
      // 単価は parser（共通の数値契約）が数値か null にして渡す。ここで parseFloat し直すと
      // 前方一致で `12abc` → 12 を作り直してしまうので、値をそのまま使う。
      const price = typeof r.price === 'number' && r.price > 0 ? r.price : null
      if (!config.order.includes(r.name)) {
        // CSVの情報（単価・ジャンル・単位・コード）をまとめて復元
        addItem(r.name, price, r.category || null, r.unit || null, r.code || null)
        added++
      }
      // 入数・前月実績も復元
      if (r.lotSize || r.prevMonth) setItemExtras(r.name, { lotSize: r.lotSize, prevMonth: r.prevMonth })
      const unit = r.unit || config.units?.[r.name] || ''
      updateQty(r.name, r.qty, unit, deviceName.value || '名前未設定')
      if (syncActive.value) broadcastUpdate(r.name, r.qty, unit, deviceName.value || '名前未設定')
      restored++
    }
    if (restored) markActivity()
    showToast(`${restored}件の数量を復元しました${added ? `（新規${added}件）` : ''}`, 4500, 'success')
  }

  return { onBarcodeScanned, onRestoreInventory }
}
