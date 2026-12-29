<script setup lang="ts">
// 表の上の並べ替えと絞り込みのボタン（InventoryTable から分けた → REF-001）。
// 並べ替えの切替はゲストもできる。作る・直す（✎・＋）は並び替えを直せる人だけ。
// 絞り込みは画面ごとに意味が違う（棚卸=入力済み/未入力、在庫=在庫あり/要補充）ので、親が filters で差し替えられる。
import LineIcon from './LineIcon.vue'
import type { SegOpt } from '../composables/useTableSort.js'

defineProps<{
  sortOpts: SegOpt[]
  sortMode: string
  /** 並び替えを直せる（✎ を出す） */
  canEdit: boolean
  /** 並び替えを足せる（＋ を出す） */
  canAdd: boolean
  filterOpts: SegOpt[]
  filterMode: string
  showFilters: boolean
}>()
const emit = defineEmits<{
  'select-sort': [value: string]
  'edit-axis': [value: string]
  'add-axis': []
  'update:filterMode': [value: string]
}>()
defineSlots<{ filters?: () => unknown }>()
</script>

<template>
  <div class="toolbar">
    <div class="seg-group">
      <button
        v-for="opt in sortOpts"
        :key="opt.value"
        :class="['seg-btn', { active: sortMode === opt.value }]"
        @click="emit('select-sort', opt.value)"
      >{{ opt.label }}<span
          v-if="sortMode === opt.value && (opt.value === 'route' || opt.value === 'axisA' || opt.value === 'axisB') && canEdit"
          class="seg-edit"
          title="この並び替えのグループを編集"
          @click.stop="emit('edit-axis', opt.value)"
        ><LineIcon name="pencil" tone /></span></button>
      <button
        v-if="canAdd"
        class="seg-btn seg-add"
        title="場所・仕入先など、並び替えを追加"
        @click="emit('add-axis')"
      ><LineIcon name="plus" /></button>
    </div>
    <slot name="filters">
      <div v-if="showFilters" class="seg-group">
        <button
          v-for="opt in filterOpts"
          :key="opt.value"
          :class="['seg-btn', { active: filterMode === opt.value }]"
          @click="emit('update:filterMode', opt.value)"
        >{{ opt.label }}</button>
      </div>
    </slot>
  </div>
</template>

<style scoped>
/* ── ツールバー ── */
.toolbar {
  display: flex;
  gap: 8px;
  margin-bottom: 6px;
  flex-wrap: wrap;
}

.seg-group {
  display: flex;
  flex: 1;
  background: #edf5f7;
  border-radius: 10px;
  padding: 3px;
  gap: 2px;
}

.seg-btn {
  flex: 1;
  padding: 6px 2px;
  font-size: 11px;
  font-weight: 600;
  border: none;
  background: transparent;
  border-radius: 8px;
  cursor: pointer;
  color: var(--text-muted);
  transition: background 0.15s, color 0.15s;
  white-space: nowrap;
  line-height: 1.3;
}

.seg-btn.active {
  background: white;
  color: var(--primary);
  box-shadow: 0 1px 3px rgba(0,0,0,0.12);
}

.seg-add {
  flex: 0 0 auto;
  color: var(--primary);
  font-weight: 800;
}

.seg-edit {
  display: inline-block;
  margin-left: 5px;
  padding: 0 4px;
  font-size: 12px;
  border-radius: 5px;
  background: rgba(47,49,48, 0.12);
}
</style>
