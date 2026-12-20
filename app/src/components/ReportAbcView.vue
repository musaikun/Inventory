<script setup lang="ts">
// ABC分析: 在庫金額の大きい順に A（上位70%）／B（〜90%）／C（残り）。A品目を一覧で。
import { yen } from '../utils/reportFormat'
import type { AbcResult } from '../composables/useReportData'

defineProps<{ abc: AbcResult }>()
</script>

<template>
  <div>
    <div class="dash-abc-desc">
      在庫金額の大きい順に A（上位70%）／B（〜90%）／C（残り）に分類。
      <b>A品目は少数でも金額の大半を占める重点管理対象</b>です。
    </div>
    <div class="dash-abc-bars">
      <div class="dash-abc-bar a" :style="{ flex: abc.A.pctOfValue || 0.5 }" v-if="abc.A.count">A {{ abc.A.pctOfValue }}%</div>
      <div class="dash-abc-bar b" :style="{ flex: abc.B.pctOfValue || 0.5 }" v-if="abc.B.count">B {{ abc.B.pctOfValue }}%</div>
      <div class="dash-abc-bar c" :style="{ flex: abc.C.pctOfValue || 0.5 }" v-if="abc.C.count">C {{ abc.C.pctOfValue }}%</div>
    </div>
    <div class="dash-abc-legend">
      <div class="dash-abc-leg"><span class="dot a"></span>A: {{ abc.A.count }}品目（{{ abc.A.pctOfCount }}%）→ {{ yen(abc.A.value) }}</div>
      <div class="dash-abc-leg"><span class="dot b"></span>B: {{ abc.B.count }}品目（{{ abc.B.pctOfCount }}%）→ {{ yen(abc.B.value) }}</div>
      <div class="dash-abc-leg"><span class="dot c"></span>C: {{ abc.C.count }}品目（{{ abc.C.pctOfCount }}%）→ {{ yen(abc.C.value) }}</div>
    </div>
    <div class="dash-abc-list" v-if="abc.A.items.length">
      <div class="dash-abc-list-title">A品目（重点管理・上位{{ abc.A.items.length }}件）</div>
      <div v-for="r in abc.A.items" :key="'abc' + r.item" class="dash-abc-item">
        <span class="dash-abc-rank a">A</span>
        <span class="dash-abc-name">{{ r.item }}</span>
        <span class="dash-abc-val">{{ yen(r.value) }}</span>
      </div>
    </div>
  </div>
</template>

<style scoped>
.dash-abc-desc { font-size: 12px; color: #6b7280; line-height: 1.6; margin-bottom: 12px; }
.dash-abc-bars { display: flex; height: 28px; border-radius: 8px; overflow: hidden; margin-bottom: 12px; }
.dash-abc-bar { display: flex; align-items: center; justify-content: center; color: #fff; font-size: 12px; font-weight: 700; min-width: 0; }
.dash-abc-bar.a { background: #dc2626; }
.dash-abc-bar.b { background: #f59e0b; }
.dash-abc-bar.c { background: #9ca3af; }
.dash-abc-legend { display: flex; flex-direction: column; gap: 4px; margin-bottom: 12px; }
.dash-abc-leg { font-size: 12px; color: #4b5563; display: flex; align-items: center; }
.dash-abc-leg .dot { width: 10px; height: 10px; border-radius: 3px; margin-right: 6px; }
.dash-abc-leg .dot.a { background: #dc2626; }
.dash-abc-leg .dot.b { background: #f59e0b; }
.dash-abc-leg .dot.c { background: #9ca3af; }
.dash-abc-list-title { font-size: 12px; font-weight: 700; color: #6b7280; margin: 8px 0 6px; }
.dash-abc-item { display: flex; align-items: center; gap: 8px; padding: 5px 0; border-bottom: 1px solid #f6f7f9; }
.dash-abc-rank { font-size: 11px; font-weight: 800; color: #fff; border-radius: 4px; padding: 1px 6px; }
.dash-abc-rank.a { background: #dc2626; }
.dash-abc-name { flex: 1; font-size: 13px; color: #374151; word-break: break-all; }
.dash-abc-val { font-size: 13px; font-weight: 700; color: #111827; }
</style>
