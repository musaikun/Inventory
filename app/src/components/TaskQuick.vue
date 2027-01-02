<script setup lang="ts">
/** 日付（今日・明日・日を選ぶ・いつか）と、「リマインド」「繰り返しにする」のボタン（ホームの長押しのメニュー。詳細では帯に並ぶ）。後の2つの候補は上に開くシートに出す（メニューの行を動かさない）。UX-001 */
import { computed, ref, watch } from 'vue'
import LineIcon from './LineIcon.vue'
import DayMove from './DayMove.vue'
import WorkSheet from './WorkSheet.vue'
import TaskRemind from './TaskRemind.vue'
import { loadReminders, reminderAt, whenText } from '../composables/useReminders.js'
import { canRemind, canMoveDay, canRepeat, makeRepeat, repeatChoices, type RepeatChoice } from '../composables/taskActions.js'
import type { Task } from '../composables/useTasks.js'
import { errorText } from '../utils/errorText.js'

const props = defineProps<{ task: Task }>()
const emit = defineEmits<{ done: [] }>()
const move = computed(() => canMoveDay(props.task)), repeat = computed(() => canRepeat(props.task)), remind = computed(() => canRemind(props.task))
watch(remind, on => { if (on) void loadReminders() }, { immediate: true })
const open = ref<'' | 'repeat' | 'remind'>('')
const busy = ref(false), err = ref('')
async function pick(c: RepeatChoice) {
  if (busy.value) return
  busy.value = true; err.value = ''
  try { await makeRepeat(props.task, c); emit('done') } catch (e) { err.value = errorText(e, '繰り返しにできませんでした。通信を確認してください') } finally { busy.value = false }
}
</script>

<template>
  <div v-if="move || repeat || remind" class="tq">
    <DayMove v-if="move" :task="task" @done="emit('done')" />
    <div v-if="repeat || remind" class="tq-r">
      <button v-if="remind" type="button" :disabled="busy" @click="open = 'remind'"><LineIcon name="bell" tone size="20" />リマインド</button>
      <button v-if="repeat" type="button" :disabled="busy" @click="open = 'repeat'"><LineIcon name="repeat" size="20" tone />繰り返しにする</button>
    </div>
    <p v-if="remind && reminderAt(task.id)" class="tq-on">{{ whenText(reminderAt(task.id)) }}にリマインドします</p>
    <WorkSheet v-if="open === 'remind' && remind" title="リマインド" @close="open = ''"><TaskRemind :task="task" @done="open = ''; emit('done')" /></WorkSheet>
    <WorkSheet v-if="open === 'repeat' && repeat" title="繰り返しにする" @close="open = ''">
      <p v-if="err" role="alert">{{ err }}</p>
      <button v-for="c in repeatChoices(task)" :key="c.repeat" type="button" class="l" :disabled="busy" @click="pick(c)">{{ c.label }}</button>
      <p>この業務が1回目になります。メモ・添付・リマインドは移りません。曜日や日は、あとで編集から変えられます。</p>
    </WorkSheet>
  </div>
</template>

<style scoped>
.tq { display: grid; gap: 8px; }
.tq-r { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 8px; }
.tq-r button { display: flex; align-items: center; justify-content: center; gap: 4px; min-height: 48px; padding: 0 4px; border: 0; border-radius: 12px; background: #f3f4f3; color: #262726; font: inherit; font-size: 14.5px; font-weight: 700; cursor: pointer; }
.tq-r button { flex-direction: column; min-height: 60px; font-size: 14px; }
.tq button:disabled { opacity: .5; }
.tq-on { margin: 0; font-size: 13.5px; font-weight: 700; }
</style>
