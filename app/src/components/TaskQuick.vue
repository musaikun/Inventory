<script setup lang="ts">
/** 「明日にする」「リマインド」「繰り返しにする」のボタン（長押しのメニューと詳細で同じ）。後の2つは押すと候補がその場で開く。UX-001 */
import { computed, ref, watch } from 'vue'
import LineIcon from './LineIcon.vue'
import TaskRemind from './TaskRemind.vue'
import { loadReminders, reminderAt, whenText } from '../composables/useReminders.js'
import { canRemind, canRepeat, canTomorrow, makeRepeat, repeatChoices, toTomorrow, type RepeatChoice } from '../composables/taskActions.js'
import type { Task } from '../composables/useTasks.js'
import { errorText } from '../utils/errorText.js'

// part: 詳細では、よく使うもの（top）と「その他の操作」の中（more）に分ける。無ければ全部（長押しのメニュー）
const props = defineProps<{ task: Task, part?: 'top' | 'more' }>()
const emit = defineEmits<{ done: [] }>()
const top = computed(() => props.part !== 'more'), more = computed(() => props.part !== 'top')
const tomorrow = computed(() => top.value && canTomorrow(props.task)), repeat = computed(() => more.value && canRepeat(props.task)), remind = computed(() => top.value && canRemind(props.task))
watch(remind, on => { if (on) void loadReminders() }, { immediate: true })
const open = ref<'' | 'repeat' | 'remind'>('')
const toggle = (k: 'repeat' | 'remind') => { open.value = open.value === k ? '' : k }
const busy = ref(false), err = ref('')
const move = () => { if (toTomorrow(props.task)) emit('done') }
async function pick(c: RepeatChoice) {
  if (busy.value) return
  busy.value = true; err.value = ''
  try { await makeRepeat(props.task, c); emit('done') } catch (e) { err.value = errorText(e, '繰り返しにできませんでした。通信を確認してください') } finally { busy.value = false }
}
</script>

<template>
  <div v-if="tomorrow || repeat || remind || $slots.default" :class="['tq', part]">
    <div class="tq-r">
      <button v-if="tomorrow" type="button" :disabled="busy" @click="move"><span aria-hidden="true" class="tq-a"><LineIcon name="arrow" /></span>明日にする</button>
      <button v-if="remind" type="button" :disabled="busy" :aria-expanded="open === 'remind'" @click="toggle('remind')"><LineIcon name="bell" tone size="20" />リマインド</button>
      <button v-if="repeat" type="button" :disabled="busy" :aria-expanded="open === 'repeat'" @click="toggle('repeat')"><LineIcon name="repeat" size="20" tone />繰り返しにする</button>
      <slot />
    </div>
    <p v-if="remind && reminderAt(task.id)" class="tq-on">{{ whenText(reminderAt(task.id)) }}にリマインドします</p>
    <TaskRemind v-if="open === 'remind' && remind" :task="task" @done="open = ''; emit('done')" />
    <div v-if="open === 'repeat' && repeat" class="tq-c" role="group" aria-label="繰り返し">
      <button v-for="c in repeatChoices(task)" :key="c.repeat" type="button" :disabled="busy" @click="pick(c)">{{ c.label }}</button>
      <small>この業務が1回目になります。メモ・添付・リマインドは移りません。曜日や日は、あとで業務管理から変えられます</small>
    </div>
    <p v-if="err" role="alert">{{ err }}</p>
  </div>
</template>

<style scoped>
.tq { display: grid; gap: 8px; }
.tq-r, .tq-c { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 8px; }
.tq-c { grid-auto-flow: row; grid-template-columns: repeat(3, minmax(0, 1fr)); }
.tq-c small { grid-column: 1 / -1; font-size: 13px; line-height: 1.5; color: #3f5a62; }
.tq-r button, .tq-c button, .tq-r :slotted(button) { display: flex; align-items: center; justify-content: center; gap: 4px; min-height: 48px; padding: 0 4px; border: 0; border-radius: 12px; background: #f3f4f3; color: #262726; font: inherit; font-size: 14.5px; font-weight: 700; cursor: pointer; }
.tq-r button, .tq-r :slotted(button) { flex-direction: column; min-height: 60px; font-size: 14px; }
.tq-r button[aria-expanded=true] { background: #e5e6e5; }
.tq-c button { background: #fff; box-shadow: inset 0 0 0 1.5px #8fa9b1; }
.tq button:disabled { opacity: .5; }
.tq-a { color: var(--icon); font-size: 18px; line-height: 20px; }
.tq > p { margin: 0; font-size: 13.5px; color: #a11d1d; }
.tq > .tq-on { font-weight: 700; color: #262726; }
</style>
