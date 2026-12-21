<script setup lang="ts">
// 棚卸・発注の画面の数量の確認: 発注は OrderSheet、棚卸は ConfirmModal（App.vue から移した・TS-001 段階A）。
// 開いている品目（confirmState）は sessionScreenState.js、決める処理は App（composables/useQuantityConfirm.js）
import OrderSheet from './OrderSheet.vue'
import ConfirmModal from './ConfirmModal.vue'
import { useConfig } from '../composables/useConfig.js'
import { useInventory } from '../composables/useInventory.js'
import { useOrders } from '../composables/useOrders.js'
import { useSync, typingMap } from '../composables/useSync.js'
import { confirmState, orderNone } from '../composables/sessionScreenState.js'
import { isRecord } from '../composables/configShape.js'
import { computed } from 'vue'
import type { CarriedStock } from '../composables/useOrderSupport.js'
import type { HistoryEntry, QtyPayload, NavigatePayload, EditSavePayload } from '../utils/qtySheetTypes.js'

const props = withDefaults(defineProps<{
  slide?: string
  canPrev?: boolean
  canNext?: boolean
  existing?: Record<string, unknown> | null
  carriedStock?: CarriedStock | null
  today?: string
  existingCategories?: readonly string[]
  existingTagsA?: readonly string[]
  existingTagsB?: readonly string[]
}>(), {
  slide: '', canPrev: false, canNext: false, existing: null, carriedStock: null, today: '',
  existingCategories: () => [], existingTagsA: () => [], existingTagsB: () => [],
})
const emit = defineEmits<{
  note: [item: string, text: string]
  confirm: [payload: Record<string, unknown>]
  navigate: [payload: { dir: string, [k: string]: unknown }]
  cancel: []
  revert: [value: null]
  'edit-save': [payload: EditSavePayload]
  'toggle-flag': [item: string, on: boolean]
}>()
const { config } = useConfig()
const { inventory, itemNotes, recountFlags } = useInventory()
const { getOrders } = useOrders()
const { isActive: syncActive, auditLog } = useSync()

// 確認の状態のうち、数と文字は形を確かめて渡す（作るのは useQuantityConfirm の _confirmStateFor）
const _num = (v: unknown): number | null => (typeof v === 'number' ? v : null)
const lotSize = computed(() => { const v = confirmState.value?.lotSize; return v == null ? '' : String(v) })
const target = computed(() => { const r = confirmState.value?.replenish; return isRecord(r) && typeof r.source === 'string' ? { value: r.value, source: r.source } : null })
// 参考に持ち込んだ前回の棚卸（その品目の数と日付）
const carried = computed(() => {
  const c = props.carriedStock, ing = confirmState.value?.ingredient
  const it = ing && c && isRecord(c.items) ? c.items[ing] : null
  if (!isRecord(it) || typeof it.qty !== 'number') return null
  return { ...it, qty: it.qty, unit: typeof it.unit === 'string' ? it.unit : undefined, date: typeof c?.date === 'string' ? c.date : undefined }
})
const _str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)
const _numStr = (v: unknown): number | string | undefined => (typeof v === 'number' || typeof v === 'string' ? v : undefined)
const ing = computed(() => confirmState.value?.ingredient ?? '')
const note = computed(() => _str(itemNotes[ing.value]?.text) ?? '')
const typingUser = computed(() => (syncActive.value ? _str(typingMap[ing.value]?.name) ?? null : null))
const prevMonth = computed(() => { const v = config.prevMonths?.[ing.value]; return v == null ? '' : String(v) })
const existingStock = computed(() => _num(inventory[ing.value]?.qty))
// 入力済みの数（数が数でなければ無いものとして扱う）
const existingEntry = computed(() => {
  const e = props.existing
  return e && typeof e.qty === 'number' ? { qty: e.qty, unit: _str(e.unit) ?? '', enteredBy: _str(e.enteredBy) } : null
})
// この品目の操作ログ（同期ルーム）。1件の形でないものは出さない
const history = computed(() => auditLog.filter(e => e.ingredient === ing.value).flatMap((e): HistoryEntry[] => {
  const id = e.id, action = e.action, timestamp = e.timestamp
  if (!(typeof id === 'string' || typeof id === 'number') || typeof action !== 'string' || !(typeof timestamp === 'number' || typeof timestamp === 'string')) return []
  return [{ id, action, timestamp, ingredient: _str(e.ingredient), enteredBy: _str(e.enteredBy), delta: _numStr(e.delta), unit: _str(e.unit), totalQty: _numStr(e.totalQty) }]
}))
const onNote = (t: string) => { if (confirmState.value) emit('note', confirmState.value.ingredient, t) }
const onFlag = (on: boolean) => { if (confirmState.value) emit('toggle-flag', confirmState.value.ingredient, on) }
const onConfirm = (p: QtyPayload | Record<string, unknown>) => emit('confirm', { ...p })
const onNavigate = (p: NavigatePayload | { dir: string }) => emit('navigate', { ...p })
</script>

<template>
  <!-- 発注の1品目は「先に打って、何の数かは後で選ぶ」（User決定 2026-10-17） -->
  <OrderSheet
      v-if="confirmState && confirmState.orderMode"
      :key="'o_' + confirmState.ingredient"
      :ingredient="confirmState.ingredient"
      :unit="confirmState.unit"
      :order-lot="_num(confirmState.orderLot) ?? 1"
      :orders="getOrders()"
      :today="today"
      :target="target"
      :note="note"
      @note="onNote"
      :existing-stock="existingStock"
      :carried-stock="carried"
      :initial-order-qty="_num(confirmState.initialOrderQty)"
      :initial-typed="_num(confirmState.qty)"
      :decided-none="orderNone.includes(confirmState.ingredient)"
      :can-prev="canPrev"
      :can-next="canNext"
      :typing-user="typingUser"
      @confirm="onConfirm"
      @navigate="onNavigate"
      @cancel="emit('cancel')"
    />
  <ConfirmModal
      v-else-if="confirmState"
      :key="confirmState.ingredient"
      :slide="slide"
      :ingredient="confirmState.ingredient"
      :initial-qty="_num(confirmState.qty)"
      :initial-unit="confirmState.unit"
      :unit-locked="confirmState.unitLocked"
      :initial-category="confirmState.category"
      :category-locked="confirmState.categoryLocked"
      :is-new="!!confirmState.isNew"
      :existing-categories="existingCategories"
      :axis-names="config.axisNames"
      :existing-tags-a="existingTagsA"
      :existing-tags-b="existingTagsB"
      :existing="existingEntry"
      :note="note"
      @note="onNote"
      :prev-month="prevMonth"
      :lot-size="lotSize"
      :audit-log="history"
      :is-flagged="!!recountFlags[confirmState.ingredient]"
      :typing-user="typingUser"
      :can-prev="canPrev"
      :can-next="canNext"
      @confirm="onConfirm"
      @navigate="onNavigate"
      @cancel="emit('cancel')"
      @revert="emit('revert', null)"
      @edit-save="p => emit('edit-save', p)"
      @toggle-flag="onFlag"
    />
</template>
