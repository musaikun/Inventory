<script setup lang="ts">
// 分類別在庫金額: 金額の多い順に、全体に対する割合と棒で。
import { yen } from '../utils/reportFormat'
import type { GenreRow } from '../composables/useReportData'

defineProps<{ rows: readonly GenreRow[] }>()
</script>

<template>
  <div>
    <div v-for="g in rows" :key="g.genre" class="dash-genre-row">
      <div class="dash-genre-head">
        <span class="dash-genre-name">{{ g.genre }}</span>
        <span class="dash-genre-val">{{ yen(g.value) }} <span class="dash-genre-pct">{{ g.pctOfTotal }}%</span></span>
      </div>
      <div class="dash-genre-bar-wrap">
        <div class="dash-genre-bar" :style="{ width: g.barPct + '%' }"></div>
      </div>
    </div>
  </div>
</template>

<style scoped>
.dash-genre-row { margin-bottom: 10px; }
.dash-genre-head { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 3px; }
.dash-genre-name { font-size: 13px; color: #374151; }
.dash-genre-val { font-size: 13px; font-weight: 700; color: #111827; }
.dash-genre-pct { font-size: 11px; color: #6b7280; font-weight: 400; }
.dash-genre-bar-wrap { height: 8px; background: #f3f4f6; border-radius: 4px; overflow: hidden; }
.dash-genre-bar { height: 100%; background: linear-gradient(90deg, #34d399, #059669); border-radius: 4px; }
</style>
