<script setup lang="ts">
// 数量シートの単位。インポートでロック済みはバッジ、編集モードや未ロックはドロップダウン
import LineIcon from './LineIcon.vue'
import { CUSTOM } from '../composables/useUnitPick'

defineProps<{ editable: boolean; unit: string; selectValue: string; options: readonly string[] }>()
const emit = defineEmits<{ change: [value: string] }>()

function onSelect(e: Event) {
  if (e.target instanceof HTMLSelectElement) emit('change', e.target.value)
}
</script>

<template>
  <div v-if="!editable" class="unit-locked-badge">
    {{ unit }}<span class="unit-lock-icon"><LineIcon name="lock" tone /></span>
  </div>
  <div v-else class="select-wrap unit-select-wrap">
    <select class="field-select" :value="selectValue" @change="onSelect">
      <option value="">未設定</option>
      <option v-for="u in options" :key="u" :value="u">{{ u }}</option>
      <option :value="CUSTOM">その他（手入力）…</option>
    </select>
    <span class="select-arrow"><LineIcon name="down" /></span>
  </div>
</template>

<style scoped>
/* 単位・ジャンルのドロップダウン（選択できると分かる見た目） */
.select-wrap {
  position: relative;
  flex-shrink: 0;
}
.field-select {
  -webkit-appearance: none;
  appearance: none;
  border: 2px solid var(--primary);
  border-radius: 10px;
  padding: 10px 26px 10px 12px;
  font-size: 15px;
  font-weight: 700;
  color: var(--primary);
  background: var(--primary-weak);
  outline: none;
  cursor: pointer;
  width: 100%;
}
.unit-select-wrap { width: 84px; }
.unit-select-wrap .field-select { text-align: center; text-align-last: center; }
.select-arrow {
  position: absolute;
  right: 9px;
  top: 50%;
  transform: translateY(-50%);
  font-size: 12px;
  color: var(--primary);
  pointer-events: none;
}

/* インポート済みロック表示（単位・ジャンル共通） */
.unit-locked-badge {
  min-width: 64px;
  border: 2px solid #d1fae5;
  border-radius: 10px;
  padding: 10px 8px;
  font-size: 14px;
  font-weight: 700;
  text-align: center;
  background: #f0fdf4;
  color: var(--success);
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 3px;
  flex-shrink: 0;
}

.unit-lock-icon {
  font-size: 10px;
  opacity: 0.7;
}
</style>
