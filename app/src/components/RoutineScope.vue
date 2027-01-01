<script setup lang="ts">
/** 定期を直すとき、どこまで変えるか（UX-001）: これから全部か、先の日からか、選んだ1日だけ。過ぎた日の記録はどちらでも変わらない */
import { computed } from 'vue'
import { routinePlan } from '../composables/taskFeatures.js'
import { editableDays } from '../composables/useChecklists.js'
import { localDateKey } from '../utils/localDate.js'

const props = defineProps<{ id: string, start?: string, end?: string }>()
const date = defineModel<string>({ required: true })
const from = defineModel<string>('from', { default: '' })
const next = (k: string) => { const d = new Date(`${k}T00:00:00`); d.setDate(d.getDate() + 1); return localDateKey(d) }
// 選べるのは、明日以降で、始まる日より後（終わる日が決まっていればその日まで）
const min = computed(() => { const t = localDateKey(); return next(props.start && props.start > t ? props.start : t) })
const canFrom = computed(() => routinePlan.value && !(props.end && props.end < min.value))
const days = computed(() => editableDays(props.id, localDateKey()))
const WEEK = ['日', '月', '火', '水', '木', '金', '土']
const label = (k: string) => { const d = new Date(`${k}T00:00:00`); return `${d.getMonth() + 1}/${d.getDate()}（${WEEK[d.getDay()]}）` }
</script>

<template>
  <fieldset class="rs">
    <legend>変更する範囲</legend>
    <div class="seg" role="radiogroup" aria-label="変更する範囲">
      <button type="button" role="radio" :aria-checked="!date && !from" :class="{ on: !date && !from }" @click="date = from = ''">これから全部</button>
      <button v-if="canFrom" type="button" role="radio" :aria-checked="!!from" :class="{ on: from }" @click="date = ''; from = from || min">この日から</button>
      <button type="button" role="radio" :aria-checked="!!date" :class="{ on: date }" :disabled="!days.length" @click="from = ''; date = date || days[0] || ''">1日だけ</button>
    </div>
    <template v-if="date">
      <label>変える日
        <select v-model="date"><option v-for="d in days" :key="d" :value="d">{{ label(d) }}</option></select>
      </label>
      <small>その日だけ名称・時刻・担当・項目を変えます。次の回からは元のままです。</small>
    </template>
    <template v-if="from">
      <label>変え始める日<input v-model="from" type="date" :min="min" :max="end || undefined" /></label>
      <small>前の日までは今のまま出し、この日から新しい内容に替わります。今までの記録は、元の繰り返しに残ります。</small>
    </template>
  </fieldset>
</template>

<style scoped>
.rs { border: 0; margin: 0; padding: 0; display: grid; gap: 8px; min-width: 0; }
legend { padding: 0 0 6px; font-size: 13.5px; font-weight: 800; }
.seg { display: flex; padding: 3px; border-radius: 11px; background: #e5ecef; }
.seg button { flex: 1; min-height: 44px; border: 0; border-radius: 9px; background: transparent; font: inherit; font-size: 13.5px; font-weight: 800; color: #526570; }
.seg button.on { background: #fff; color: var(--text); box-shadow: 0 1px 3px rgba(16,38,46,.15); }
.seg button:disabled { opacity: .5; }
label { display: flex; align-items: center; justify-content: space-between; gap: 10px; white-space: nowrap; font-size: 14px; font-weight: 700; }
select, input { min-height: 44px; border: 1px solid var(--border); border-radius: 10px; background: #fff; padding: 0 12px; font: inherit; font-size: 16px; color: var(--text); }
small { font-size: 12.5px; color: #526570; }
</style>
