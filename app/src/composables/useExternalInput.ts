// 外から数を入れる: バーコードを読んだら品目の数量の確認を開く・棚卸結果の CSV から数量を戻す（App.vue から移した・TS-001 段階A）
import { useConfig } from './useConfig.js'
import { useInventory } from './useInventory.js'
import { useSync, broadcastUpdate } from './useSync.js'
import { deviceName } from './useDeviceId.js'
import { showBarcode, lastBarcode } from './sessionScreenState.js'
import { isRecord } from './configShape.js'
import type { Ref } from 'vue'

type Toast = (msg: string, duration?: number, type?: string) => void
const _str = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)
// 入数・前月実績は「無い」（undefined）と「空」（''＝消す）を分けて渡す（setItemExtras が見分ける）
const _opt = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)

export function useExternalInput({ currentView, inputLocked, showToast, markActivity, openConfirm }: {
  currentView: Ref<string>,
  inputLocked: Readonly<Ref<boolean>>,
  showToast: Toast,
  markActivity: () => void,
  openConfirm: (ingredient: string, qty: null, unit: unknown, source: string) => void,
}) {
  const { config, addItem, setItemExtras } = useConfig()
  const { updateQty } = useInventory()
  const { isActive: syncActive } = useSync()

  // バーコードスキャン: 品目コードと照合して確認モーダルを開く
  function onBarcodeScanned(text: string): void {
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
  // 行は SettingsModal から unknown で届く（作るのは utils/resultCsvParser の ResultRow）。名前・単位などは文字だけを使う
  /** 品目リストに無ければ CSV の情報（単価・ジャンル・単位・コード）で足し、入数・前月実績も戻す。足したら true */
  function _restoreItem(name: string, r: Record<string, unknown>): boolean {
    const p = r['price']
    const price = typeof p === 'number' && p > 0 ? p : null
    const isNew = !config.order.includes(name)
    if (isNew) addItem(name, price, _str(r['category']), _str(r['unit']), _str(r['code']))
    const lotSize = _opt(r['lotSize']), prevMonth = _opt(r['prevMonth'])
    if (lotSize || prevMonth) setItemExtras(name, { lotSize, prevMonth })
    return isNew
  }

  function onRestoreInventory(rows: unknown): void {
    if (!Array.isArray(rows) || rows.length === 0) return
    if (currentView.value !== 'session') {
      showToast('棚卸セッションを開始してから復元してください', 4000, 'warning')
      return
    }
    if (inputLocked.value) { showToast('完了済みのため復元できません', 3000, 'warning'); return }

    let restored = 0, added = 0
    for (const r of rows) {
      if (!isRecord(r)) continue
      const name = _str(r['name']), qty = r['qty']
      if (!name || typeof qty !== 'number') continue
      // 単価は parser（共通の数値契約）が数値か null にして渡す。ここで parseFloat し直すと
      // 前方一致で `12abc` → 12 を作り直してしまうので、値をそのまま使う。
      if (_restoreItem(name, r)) added++
      const known = config.units?.[name]
      const unit = _str(r['unit']) || (typeof known === 'string' ? known : '')
      updateQty(name, qty, unit, deviceName.value || '名前未設定')
      if (syncActive.value) broadcastUpdate(name, qty, unit, deviceName.value || '名前未設定')
      restored++
    }
    if (restored) markActivity()
    showToast(`${restored}件の数量を復元しました${added ? `（新規${added}件）` : ''}`, 4500, 'success')
  }

  return { onBarcodeScanned, onRestoreInventory }
}
