<script setup lang="ts">
import LineIcon from './LineIcon.vue'
// グループの帯の中身（InventoryTable から分けた → REF-001）。グループの行と、上に固定する帯で同じものを出す。
// ▶/▼・名前・入った数／件数・進み具合。全部入ったら進み具合の色を変える。
defineProps<{
  label: string
  count: number
  filled: number
  expanded: boolean
  /** 件数だけ出す（入った数と進み具合を出さない画面） */
  countOnly: boolean
  showTrack: boolean
}>()
</script>

<template>
  <div class="cat-info-row">
    <span class="cat-arrow"><LineIcon :name="expanded ? 'down' : 'right'" /></span>
    <span class="cat-label">{{ label }}</span>
    <span class="cat-badge">
      <template v-if="countOnly">{{ count }}</template>
      <template v-else>{{ filled }}<span class="cat-badge-sep">/</span>{{ count }}</template>
    </span>
  </div>
  <div v-if="showTrack" class="cat-progress-track">
    <div
      class="cat-progress-fill"
      :style="{ width: (count > 0 ? filled / count * 100 : 0) + '%' }"
      :class="{ complete: filled === count && count > 0 }"
    ></div>
  </div>
</template>

<style scoped>
.cat-info-row {
  display: flex;
  align-items: center;
  gap: 6px;
  font-size: 12px;
  font-weight: 700;
  color: var(--primary);
  letter-spacing: 0.04em;
  white-space: nowrap;
  overflow: hidden;
  padding-bottom: 6px;
}

.cat-arrow {
  font-size: 10px;
  width: 12px;
  flex-shrink: 0;
}

.cat-label {
  overflow: hidden;
  text-overflow: ellipsis;
  flex: 1;
  min-width: 0;
}

.cat-badge {
  margin-left: auto;
  font-size: 11px;
  font-weight: 600;
  background: var(--primary-soft);
  color: var(--primary);
  border-radius: 20px;
  padding: 1px 8px;
  white-space: nowrap;
}
.cat-badge-sep { opacity: 0.5; margin: 0 1px; }

/* プログレスバー */
.cat-progress-track {
  height: 5px;
  background: #dcfce7;
  border-radius: 0 0 2px 2px;
  overflow: hidden;
  margin: 0 -14px;
}

.cat-progress-fill {
  height: 100%;
  background: var(--success);
  border-radius: 2px;
  transition: width 0.4s ease;
}

.cat-progress-fill.complete {
  background: #16a34a;
  box-shadow: 0 0 4px rgba(22,163,74,0.5);
}
</style>
