<script setup lang="ts">
/** 1回のやること・イベントの時刻を選ぶ（TaskAddSheet から分けた）。meaning なら「までに／から」も選ぶ。終わりは「から」のときだけ */
import { ref, computed } from 'vue'
import TimeGrid from './TimeGrid.vue'

const props = defineProps<{ meaning: boolean }>()
const time = defineModel<string>('time', { required: true })
const endTime = defineModel<string>('endTime', { required: true })
const mode = defineModel<string>('mode', { required: true })
const emit = defineEmits<{ done: [] }>()

const tab = ref('start')
const by = computed(() => props.meaning && mode.value === 'by')
function setMode(m: string) {
  mode.value = m
  if (m === 'by') { endTime.value = ''; tab.value = 'start' }
}
function onStart() {
  if (endTime.value && endTime.value <= time.value) endTime.value = ''
  if (by.value) emit('done')
  else tab.value = 'end'
}
function clear() { time.value = ''; endTime.value = ''; emit('done') }
</script>

<template>
  <div class="tp">
    <div v-if="meaning" class="seg" role="radiogroup" aria-label="時刻の意味">
      <button v-for="x in [['by', 'までに'], ['from', 'から']]" :key="x[0]" type="button" role="radio" :aria-checked="mode === x[0]" :class="{ on: mode === x[0] }" @click="setMode(x[0]!)">{{ x[1] }}</button>
    </div>
    <div v-if="!by" class="seg" role="tablist" aria-label="始まり・終わり">
      <button type="button" role="tab" :aria-selected="tab === 'start'" :class="{ on: tab === 'start' }" data-time="start" @click="tab = 'start'">始まり <b>{{ time || '—' }}</b></button>
      <button type="button" role="tab" :aria-selected="tab === 'end'" :class="{ on: tab === 'end' }" :disabled="!time" data-time="end" @click="tab = 'end'">終わり <b>{{ endTime || 'なし' }}</b></button>
    </div>
    <TimeGrid v-if="tab === 'start'" v-model="time" @done="onStart" />
    <TimeGrid v-else v-model="endTime" :min="time" @done="emit('done')" />
    <div class="foot">
      <button v-if="tab === 'end' && endTime" type="button" @click="endTime = ''">終わりを外す</button>
      <button v-if="time" type="button" @click="clear">時刻を外す</button>
    </div>
  </div>
</template>

<style scoped>
.tp { display: grid; gap: 10px; padding: 8px 16px 12px; }
.seg { display: flex; padding: 3px; border-radius: 11px; background: #eef2f4; }
.seg button { flex: 1; min-height: 44px; border: none; border-radius: 9px; background: transparent; font: inherit; font-size: 13.5px; font-weight: 800; color: #526570; cursor: pointer; }
.seg button.on { background: #fff; color: var(--text); box-shadow: 0 1px 3px rgba(16,38,46,.15); }
.seg button:disabled { opacity: .45; }
.seg b { font-variant-numeric: tabular-nums; margin-left: 4px; }
.foot { display: flex; justify-content: flex-end; gap: 12px; }
.foot button { border: none; background: none; font: inherit; font-size: 13.5px; font-weight: 800; color: #b91c1c; cursor: pointer; min-height: 44px; }
</style>
