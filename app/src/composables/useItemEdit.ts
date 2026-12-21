/**
 * 品目の編集（棚卸の表の「編集」・名前を変える・消す・一覧から隠す／戻す）と、入力の候補（ジャンル・汎用軸の値）。
 * App.vue から移した（TS-001 段階A）。品目と在庫は useConfig・useInventory（どちらも1つ）から読む。
 * 設定を変えたら、同期中は設定をまるごと配信する（保存は useConfig が自動で行う）。
 */
import { ref, computed } from 'vue'
import { useConfig } from './useConfig.js'
import { useInventory } from './useInventory.js'
import { broadcastUpdate, broadcastRemove, broadcastConfig } from './useSync.js'
import { can, denyMessage } from './useAuth.js'
import { isRecord } from './configShape.js'
import type { Ref } from 'vue'

export function useItemEdit({ syncActive, showToast }: {
  syncActive: Readonly<Ref<boolean>>,
  showToast: (msg: string, duration?: number, type?: string) => void,
}) {
  const { config, removeConfigItem, hideItem, unhideItem, hideItems, unhideItems, serializeConfigData } = useConfig()
  const { inventory, updateQty, removeItem } = useInventory()

  const existingCategories = computed(() =>
    [...new Set(Object.values(config.categories ?? {}).filter(c => c != null && c !== '').map(String))].sort((a, b) => a.localeCompare(b, 'ja'))
  )
  const existingTagsA = computed(() =>
    [...new Set(Object.values(config.tagsA ?? {}).flat())].sort((a, b) => a.localeCompare(b, 'ja'))
  )
  const existingTagsB = computed(() =>
    [...new Set(Object.values(config.tagsB ?? {}).flat())].sort((a, b) => a.localeCompare(b, 'ja'))
  )

  // 棚卸の表の「編集」: 登録した内容（名前・単位・ジャンル・入数・単価など）を直す画面。
  // 数を打つ画面（ConfirmModal）ではない（User 2026-12-06）
  const itemEdit = ref('')
  function startEditItem(name: string): void {
    if (!config.order.includes(name)) return
    itemEdit.value = name
  }
  function onItemEditSaved(target: string | null | undefined): void {
    const oldName = itemEdit.value
    itemEdit.value = ''
    if (!oldName || !target || target === oldName) return
    // 名前を変えたら、この棚卸で打った数も新しい名前へ移す
    const entry: unknown = inventory[oldName]
    if (isRecord(entry)) {
      const qty = entry['qty'], unit = entry['unit'], by = entry['enteredBy']
      const u = typeof unit === 'string' ? unit : '', b = typeof by === 'string' ? by : ''
      updateQty(target, qty, u, b)
      if (syncActive.value && typeof qty === 'number') broadcastUpdate(target, qty, u, b)
    }
    removeItem(oldName)
    if (syncActive.value) broadcastRemove(oldName)
  }
  function onItemEditDeleted(name: string): void {
    itemEdit.value = ''
    removeItem(name)
    if (syncActive.value) broadcastRemove(name)
  }

  function onDeleteConfigItem(name: string): void {
    removeConfigItem(name)
    removeItem(name)
    if (syncActive.value) broadcastRemove(name)
  }

  // 手動非表示（一覧から隠す・進捗の分母から除外）。config 変更で D1 保存＋同期は自動。
  // 戻す道は呼び出し元（振り分け画面の取り消しバー）が出す
  function onHideItem(name: string): void {
    if (!can('item.edit')) { showToast(denyMessage('item.edit'), 3200, 'warning'); return }
    hideItem(name)
    if (syncActive.value) broadcastConfig(serializeConfigData())
  }
  // 何品目もまとめて（振り分けの「残りをまとめる」）。保存と同期は1回
  function onHideItems(names: string[]): void {
    if (!can('item.edit')) { showToast(denyMessage('item.edit'), 3200, 'warning'); return }
    if (hideItems(names) && syncActive.value) broadcastConfig(serializeConfigData())
  }
  function onUnhideItems(names: string[]): void {
    if (unhideItems(names) && syncActive.value) broadcastConfig(serializeConfigData())
  }
  function onUnhideItem(name: string): void {
    unhideItem(name)
    if (syncActive.value) broadcastConfig(serializeConfigData())
  }

  return {
    existingCategories, existingTagsA, existingTagsB, itemEdit, startEditItem, onItemEditSaved, onItemEditDeleted,
    onDeleteConfigItem, onHideItem, onHideItems, onUnhideItems, onUnhideItem,
  }
}
