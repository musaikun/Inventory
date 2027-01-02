<script setup lang="ts">
/** ホームの行の進み具合のバー（中身は services/homeBars） */
import type { HomeBar } from '../services/homeBars.js'
defineProps<{ bars: readonly HomeBar[] }>()
</script>

<template>
  <span class="hb"><span v-for="b in bars" :key="b.k" :class="[b.k, { near: b.near }]"><small>{{ b.label }}</small><i><u :style="{ width: `${b.pct}%` }" /></i><b>{{ b.words }}</b></span></span>
</template>

<style scoped>
.hb { display: grid; padding: 1px 0 2px; font-variant-numeric: tabular-nums; }
.hb > span { display: grid; grid-template-columns: 5.2em minmax(0, 1fr) 4.2em; align-items: center; gap: 8px; font-size: 13px; line-height: 1.55; }
small { font-size: inherit; white-space: nowrap; color: #3f5a62; }
i { height: 6px; border-radius: 9px; background: #c0ceda; overflow: hidden; }
u { display: block; height: 100%; border-radius: 9px; background: var(--accent); transition: width .3s; }
.hb b { font-size: 13px; font-weight: 700; white-space: nowrap; }
.due u { background: #7389b0; }
.near u { background: #c2362f; }
.near b { color: #a11d1d; }
@media (prefers-reduced-motion: reduce) { u { transition: none; } }
</style>
