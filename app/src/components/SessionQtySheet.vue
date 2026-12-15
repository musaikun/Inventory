<script setup>
// 棚卸・発注の画面の数量の確認: 発注は OrderSheet、棚卸は ConfirmModal（App.vue から移した・TS-001 段階A）。
// 開いている品目（confirmState）は sessionScreenState.js、決める処理は App（composables/useQuantityConfirm.js）
import OrderSheet from './OrderSheet.vue'
import ConfirmModal from './ConfirmModal.vue'
import { useConfig } from '../composables/useConfig.js'
import { useInventory } from '../composables/useInventory.js'
import { useOrders } from '../composables/useOrders.js'
import { useSync, typingMap } from '../composables/useSync.js'
import { confirmState, orderNone } from '../composables/sessionScreenState.js'

defineProps({
  slide: { type: String, default: '' },
  canPrev: { type: Boolean, default: false },
  canNext: { type: Boolean, default: false },
  existing: { type: [Object, null], default: null },
  carriedStock: { type: [Object, null], default: null },
  today: { type: String, default: '' },
  existingCategories: { type: Array, default: () => [] },
  existingTagsA: { type: Array, default: () => [] },
  existingTagsB: { type: Array, default: () => [] },
})
const emit = defineEmits(['note', 'confirm', 'navigate', 'cancel', 'revert', 'edit-save', 'toggle-flag'])
const { config } = useConfig()
const { inventory, itemNotes, recountFlags } = useInventory()
const { getOrders } = useOrders()
const { isActive: syncActive, auditLog } = useSync()
</script>

<template>
  <!-- 発注の1品目は「先に打って、何の数かは後で選ぶ」（User決定 2026-10-17） -->
  <OrderSheet
      v-if="confirmState && confirmState.orderMode"
      :key="'o_' + confirmState.ingredient"
      :ingredient="confirmState.ingredient"
      :unit="confirmState.unit"
      :order-lot="confirmState.orderLot ?? 1"
      :orders="getOrders()"
      :today="today"
      :target="confirmState.replenish"
      :note="itemNotes[confirmState.ingredient]?.text ?? ''"
      @note="t => emit('note', confirmState.ingredient, t)"
      :existing-stock="inventory[confirmState.ingredient]?.qty ?? null"
      :carried-stock="carriedStock?.items?.[confirmState.ingredient] ? { ...carriedStock.items[confirmState.ingredient], date: carriedStock.date } : null"
      :initial-order-qty="confirmState.initialOrderQty"
      :initial-typed="confirmState.qty"
      :decided-none="orderNone.includes(confirmState.ingredient)"
      :can-prev="canPrev"
      :can-next="canNext"
      :typing-user="syncActive ? (typingMap[confirmState.ingredient]?.name ?? null) : null"
      @confirm="(...a) => emit('confirm', ...a)"
      @navigate="(...a) => emit('navigate', ...a)"
      @cancel="(...a) => emit('cancel', ...a)"
    />
  <ConfirmModal
      v-else-if="confirmState"
      :key="confirmState.ingredient"
      :slide="slide"
      :ingredient="confirmState.ingredient"
      :initial-qty="confirmState.qty"
      :initial-unit="confirmState.unit"
      :unit-locked="confirmState.unitLocked"
      :initial-category="confirmState.category"
      :category-locked="confirmState.categoryLocked"
      :is-new="!!confirmState.isNew"
      :is-edit="!!confirmState.isEdit"
      :initial-price="confirmState.price ?? ''"
      :existing-categories="existingCategories"
      :axis-names="config.axisNames"
      :initial-tag-a="confirmState.tagA ?? ''"
      :initial-tag-b="confirmState.tagB ?? ''"
      :existing-tags-a="existingTagsA"
      :existing-tags-b="existingTagsB"
      :existing="existing"
      :note="itemNotes[confirmState.ingredient]?.text ?? ''"
      @note="t => emit('note', confirmState.ingredient, t)"
      :prev-month="config.prevMonths?.[confirmState.ingredient] ?? ''"
      :lot-size="confirmState.lotSize"
      :audit-log="auditLog"
      :is-flagged="!!recountFlags[confirmState.ingredient]"
      :typing-user="syncActive ? (typingMap[confirmState.ingredient]?.name ?? null) : null"
      :can-prev="canPrev"
      :can-next="canNext"
      @confirm="(...a) => emit('confirm', ...a)"
      @navigate="(...a) => emit('navigate', ...a)"
      @cancel="(...a) => emit('cancel', ...a)"
      @revert="(...a) => emit('revert', ...a)"
      @edit-save="(...a) => emit('edit-save', ...a)"
      @toggle-flag="on => emit('toggle-flag', confirmState.ingredient, on)"
    />
</template>
