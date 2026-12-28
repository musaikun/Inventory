<script setup lang="ts">
// 振り分け画面の進み具合と、残りをまとめる・もう一方の分け方へ。REF-001 で AxisAssignFocus から分けた。
import LineIcon from './LineIcon.vue'
import { REST_GROUP } from '../composables/useAxisCountOrder.js'
import type { NamedAxis } from '../composables/useAxisChoice.js'

defineProps<{
  assigned: number
  total: number
  pct: number
  allDone: boolean
  /** 導線で「まだ他の場所にもある」品目の数 */
  moreCount: number
  /** 残りをまとめる・切り替えの段を出すか（導線には無い） */
  showActs: boolean
  restCount: number
  otherAxis: NamedAxis | null
  canAddAxis: boolean
}>()
const emit = defineEmits<{ 'open-rest': [], 'switch-axis': [index: number], 'add-axis': [] }>()
</script>

<template>
  <div class="af-progress">
    <div class="af-prog-text">
      <span class="af-prog-icon"><LineIcon :name="allDone ? 'party' : 'box'" /></span>
      <span>分けた品目 <b>{{ assigned }}</b> / {{ total }}</span>
      <span v-if="allDone" class="af-done">全部できました！</span>
      <span class="af-prog-pct">{{ pct }}%</span>
    </div>
    <div class="af-prog-bar"><div class="af-prog-fill" :class="{ done: allDone }" :style="{ width: pct + '%' }"></div></div>
    <div v-if="moreCount" class="af-prog-more">まだ他の場所にもある {{ moreCount }}品目（全部の場所に入れたら「済み」に）</div>
    <!-- 残りをまとめる・もう一方の分け方へ（タブは外した・User決定 2026-10-10）。導線には無い -->
    <div v-if="showActs" class="af-prog-acts">
      <button v-if="restCount && !allDone" type="button" class="af-rest-btn" @click="emit('open-rest')">
        残り{{ restCount }}品目を「{{ REST_GROUP }}」へ…
      </button>
      <button v-if="otherAxis" type="button" class="af-switch-btn" @click="emit('switch-axis', otherAxis.index)">⇄ {{ otherAxis.name }}に切り替える</button>
      <button v-else-if="canAddAxis" type="button" class="af-switch-btn add" @click="emit('add-axis')"><LineIcon name="plus" /> 分け方を追加</button>
    </div>
  </div>
</template>

<style scoped>
.af-progress { padding: 10px 14px 8px; background: #fff; border-bottom: 1px solid #edf5f7; flex-shrink: 0; }
.af-prog-text { display: flex; align-items: center; gap: 6px; font-size: 13px; color: #1f3d45; margin-bottom: 6px; }
.af-prog-text b { color: var(--primary, #2f3130); font-size: 15px; }
.af-done { color: #16a34a; font-weight: 800; }
.af-prog-pct { margin-left: auto; font-weight: 800; color: #4c6a72; }
.af-prog-bar { height: 8px; background: #edf5f7; border-radius: 6px; overflow: hidden; }
.af-prog-fill { height: 100%; background: var(--accent-ink); border-radius: 6px; transition: width 0.35s ease; }
.af-prog-fill.done { background: #16a34a; }
.af-prog-acts { display: flex; gap: 8px; margin-top: 8px; }
.af-prog-acts:empty { display: none; }
.af-switch-btn { margin-left: auto; flex-shrink: 0; min-height: 36px; border: 1px solid #bfd6dc; background: #fff; color: var(--primary, #2f3130); border-radius: 999px; padding: 0 12px; font-size: 12.5px; font-weight: 800; cursor: pointer; }
.af-rest-btn { flex: 1; min-width: 0; min-height: 36px; border: 1.5px dashed var(--primary, #2f3130); background: #f3f4f3; color: var(--primary, #2f3130); border-radius: 10px; font-size: 12.5px; font-weight: 800; cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 0 8px; }
/* ── 導線（User決定 2026-10-30）──────────────────────────────── */
.af-prog-more { margin-top: 4px; font-size: 11.5px; font-weight: 800; color: #b45309; }
</style>
