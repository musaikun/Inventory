<script setup lang="ts">
// 在庫金額の推移: 月末在庫の金額を古い順の棒で。選んだ月を強調する。
import type { TrendBar } from '../composables/useReportData'

defineProps<{ trend: readonly TrendBar[] }>()
</script>

<template>
  <div>
    <div class="dash-trend">
      <div v-for="t in trend" :key="t.date" class="dash-trend-col">
        <div class="dash-trend-bar-wrap">
          <div class="dash-trend-bar" :class="{ sel: t.sel }" :style="{ height: Math.max(4, t.pct) + '%' }"></div>
        </div>
        <div class="dash-trend-label" :class="{ sel: t.sel }">{{ t.label }}</div>
      </div>
    </div>
    <div class="dash-trend-note">直近{{ trend.length }}回・選択中はハイライト</div>
  </div>
</template>

<style scoped>
.dash-trend { display: flex; align-items: flex-end; gap: 6px; height: 120px; }
.dash-trend-col { flex: 1; display: flex; flex-direction: column; align-items: center; height: 100%; }
.dash-trend-bar-wrap { flex: 1; width: 100%; display: flex; align-items: flex-end; }
.dash-trend-bar { width: 100%; background: linear-gradient(180deg, var(--primary-mid), var(--primary-border)); border-radius: 4px 4px 0 0; min-height: 4px; }
.dash-trend-bar.sel { background: linear-gradient(180deg, #22d3ee, var(--primary)); }
.dash-trend-label { font-size: 10px; color: #6b7280; margin-top: 4px; }
.dash-trend-label.sel { color: var(--primary); font-weight: 700; }
.dash-trend-note { text-align: right; font-size: 11px; color: #6b7280; margin-top: 6px; }
</style>
