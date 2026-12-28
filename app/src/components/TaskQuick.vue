<script setup lang="ts">
/** 「明日にする」「定期にする」の2つのボタン（長押しのメニューと詳細で同じ）。定期は押すと候補がその場で開く。UX-001 */
import { computed, ref } from 'vue'
import LineIcon from './LineIcon.vue'
import { canRepeat, canTomorrow, makeRepeat, repeatChoices, toTomorrow, type RepeatChoice } from '../composables/taskActions.js'
import type { Task } from '../composables/useTasks.js'
import { errorText } from '../utils/errorText.js'

const props = defineProps<{ task: Task }>()
const emit = defineEmits<{ done: [] }>()
const tomorrow = computed(() => canTomorrow(props.task)), repeat = computed(() => canRepeat(props.task))
const choosing = ref(false), busy = ref(false), err = ref('')
const move = () => { if (toTomorrow(props.task)) emit('done') }
async function pick(c: RepeatChoice) {
  if (busy.value) return
  busy.value = true; err.value = ''
  try { await makeRepeat(props.task, c); emit('done') } catch (e) { err.value = errorText(e, '定期にできませんでした。通信を確認してください') } finally { busy.value = false }
}
</script>

<template>
  <div v-if="tomorrow || repeat" class="tq">
    <div class="tq-r">
      <button v-if="tomorrow" type="button" :disabled="busy" @click="move"><span aria-hidden="true" class="tq-a">→</span>明日にする</button>
      <button v-if="repeat" type="button" :disabled="busy" :aria-expanded="choosing" @click="choosing = !choosing"><LineIcon name="repeat" size="20" />定期にする</button>
    </div>
    <div v-if="choosing && repeat" class="tq-c" role="group" aria-label="繰り返し">
      <button v-for="c in repeatChoices(task)" :key="c.repeat" type="button" :disabled="busy" @click="pick(c)">{{ c.label }}</button>
      <small>この業務が1回目になります。メモと添付は移りません。曜日や日は、あとで業務管理から変えられます</small>
    </div>
    <p v-if="err" role="alert">{{ err }}</p>
  </div>
</template>

<style scoped>
.tq { display: grid; gap: 8px; }
.tq-r, .tq-c { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 8px; }
.tq-c { grid-auto-flow: row; grid-template-columns: repeat(3, minmax(0, 1fr)); }
.tq-c small { grid-column: 1 / -1; font-size: 13px; line-height: 1.5; color: #3f5a62; }
.tq button { display: flex; align-items: center; justify-content: center; gap: 6px; min-height: 48px; padding: 0 6px; border: 0; border-radius: 12px; background: #e8f4f6; color: #0b4a5c; font: inherit; font-size: 14.5px; font-weight: 700; cursor: pointer; }
.tq-c button { background: #fff; box-shadow: inset 0 0 0 1.5px #8fa9b1; }
.tq button:disabled { opacity: .5; }
.tq-a { font-size: 18px; }
.tq p { margin: 0; font-size: 13.5px; color: #a11d1d; }
</style>
