<script setup lang="ts">
/**
 * 業務の登録・編集の「時刻」。別の画面を開かず、端末の時刻の入力と「までに／から」をその場に置く。
 * 終わりは「までに」のときは出さない。繰り返しは1日に何回も入れられる（どちらもモックに無い pantops の機能）
 */
import LineIcon from './LineIcon.vue'
import { computed, ref, watch } from 'vue'
import type { TaskForm } from '../composables/taskFormState.js'
import { CL_TIMES_MAX } from '../composables/useChecklists.js'

const props = defineProps<{ form: TaskForm, meaning: boolean, single?: boolean }>()   // single: 終わりの時刻を持てない（サブタスクのある1日だけのタスク）
const { time, endTime, times, timeMode, kind } = props.form
const many = computed(() => kind.value === 'repeat')
const ranged = computed(() => !props.single && !!time.value && (!props.meaning || timeMode.value !== 'by'))
const unset = timeMode.value === '' && !!time.value   // 時刻があって意味を決めていない記録は、選ぶまでそのまま
// 時刻がまだ無ければ、登録と同じ「までに」から始める
watch(() => props.meaning, on => { if (on && !timeMode.value && !unset) timeMode.value = 'by' }, { immediate: true })
const badEnd = computed(() => ranged.value && !!endTime.value && endTime.value <= time.value)
watch(ranged, on => { if (!on) endTime.value = '' })

// 繰り返しの時刻: 打っている途中で並びが動かないよう、欄は手元に持つ
const fields = ref<string[]>([])
const packed = () => [...new Set(fields.value.filter(Boolean))].sort()
watch(times, v => { if (packed().join() !== [...v].sort().join() || !fields.value.length) fields.value = v.length ? [...v] : [''] }, { immediate: true })
function write() { times.value = packed() }
function drop(i: number) { fields.value.splice(i, 1); if (!fields.value.length) fields.value = ['']; write() }
</script>

<template>
  <div v-if="many" class="qt" data-row="time">
    時刻（任意）
    <div v-for="(_, i) in fields" :key="i" class="one">
      <input v-model="fields[i]" type="time" :aria-label="`時刻${i + 1}`" @input="write" />
      <button v-if="fields.length > 1" type="button" :aria-label="`${fields[i] || `時刻${i + 1}`}を外す`" @click="drop(i)"><LineIcon name="close" /></button>
    </div>
    <button v-if="fields.length < CL_TIMES_MAX && fields.every(Boolean)" type="button" class="add" @click="fields.push('')"><LineIcon name="plus" /> 時刻を追加</button>
  </div>
  <div v-else class="qt" data-row="time">
    <div class="when">
      <label>時刻（任意）<input v-model="time" type="time" /></label>
      <select v-if="meaning" v-model="timeMode" aria-label="時刻の意味"><option v-if="unset" value="">指定なし</option><option value="by">までに</option><option value="from">から</option></select>
    </div>
    <label v-if="ranged">終わりの時刻（任意）<input v-model="endTime" type="time" :aria-invalid="badEnd" /></label>
  </div>
</template>

<style scoped>
/* 枠と文字は sheetForm.css */
.qt, label { display: grid; gap: 6px; min-width: 0; }
.when { display: grid; grid-template-columns: minmax(0, 1fr) minmax(0, 1fr); gap: 10px; align-items: end; }
.when > label:only-child { grid-column: 1 / -1; }
.one { display: grid; grid-template-columns: minmax(0, 1fr) auto; gap: 6px; }
.one input:only-child { grid-column: 1 / -1; }
.one button, .add { border: 0; background: none; font: inherit; font-weight: 700; cursor: pointer; }
input, select { height: 48px; }
input::-webkit-date-and-time-value { text-align: left; }
.one button { width: 46px; color: #a43a35; }
.add { padding: 0; justify-self: start; min-height: 44px; font-size: 14px; color: var(--icon); }
</style>
