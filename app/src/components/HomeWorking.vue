<script setup lang="ts">
/** ホームの今日の一番上の「進行中」（UX-001・User 2027-01-01）。地の色を変えて、今動いているものと分かるようにする。中身は services/homeWorking */
import HomeTaskCard from './HomeTaskCard.vue'
import { startedId } from '../composables/startedWork.js'
import type { HomeRow } from '../services/homeStatus.js'
import type { HomeBar } from '../services/homeBars.js'
import type { WorkingRow } from '../services/homeWorking.js'
import type { Task } from '../composables/useTasks.js'

interface Card { r: HomeRow, quick: boolean, done: boolean, fresh: boolean, who: string, sub: string, task: Task | undefined, bars: HomeBar[] }
defineProps<{ rows: readonly WorkingRow[], card: (r: HomeRow) => Card }>()
const emit = defineEmits<{ check: [r: HomeRow], open: [r: HomeRow], menu: [id: string] }>()
</script>

<template>
  <section class="hw" aria-label="進行中">
    <h3>進行中 {{ rows.length }}</h3>
    <HomeTaskCard
      v-for="x in rows" :key="x.r.key" v-bind="card(x.r)" :class="{ wait: x.wait, in: x.r.key === startedId }" :lead="x.lead" who="" :right="x.time" :tone="x.tone" :sub="x.sub"
      @check="emit('check', x.r)" @open="emit('open', x.r)" @menu="id => emit('menu', id)"
    />
  </section>
</template>

<style scoped>
.hw { --ln: #b9cae6; margin: 0 -18px 4px; padding: 0 18px 4px; background: #dbe6f7; }
h3 { margin: 0; padding: 9px 3px 1px; font-size: 15px; font-weight: 700; color: var(--icon); }
.ht-card { min-height: 54px; }
.ht-card :deep(.ht-nm b) { font-weight: 700; }
/* 左の「・」を大きくして動かす。待っているものは輪だけ */
.ht-card::after { width: 11px; height: 11px; margin: 0 -1px; animation: beat 2s infinite; }
.ht-card.wait::after { box-sizing: border-box; background: none; border: 2px solid #7188b5; animation: none; }
@keyframes beat { 50% { box-shadow: 0 0 0 4px rgba(36,69,140,.18); } }
.ht-card.in { animation: rise .5s ease-out; }
@keyframes rise { from { background: #fff; transform: translateY(26px); opacity: 0; } }
@media (prefers-reduced-motion: reduce) { .ht-card.in, .ht-card::after { animation: none; } }
</style>
