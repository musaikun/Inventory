<script setup lang="ts">
/** タスク・進行中・予定・いつかの詳細の帯から開くシート（UX-001）。どれを開くかは親（TaskDetailPage）が持つ */
import { computed, ref } from 'vue'
import WorkSheet from './WorkSheet.vue'
import DayMove from './DayMove.vue'
import TaskRemind from './TaskRemind.vue'
import TaskClaimButton from './TaskClaimButton.vue'
import TaskFlow from './TaskFlow.vue'
import TaskRework from './TaskRework.vue'
import ChangeLog from './ChangeLog.vue'
import SheetPicker from './SheetPicker.vue'
import { addTaskFav, favOfTask } from '../composables/workLinks.js'
import { canEditTemplate, removeTemplate, type TaskTemplate } from '../composables/useTemplates.js'
import { deleteTask, makeRepeat, repeatChoices, type RepeatChoice } from '../composables/taskActions.js'
import { canRemoveTask, editTask, isEvent, newStepId, updateProgress, type Task } from '../composables/useTasks.js'
import { useTaskAction, type TaskActionInput } from '../composables/useTaskAction.js'
import { isAdmin } from '../composables/useAuth.js'
import { isMeId } from '../composables/useDeviceId.js'
import { taskOptions } from '../composables/taskFeatures.js'
import { errorText } from '../utils/errorText.js'
import type { WorkOpen } from '../composables/workDock.js'

export type TaskSheet = 'undo' | 'day' | 'remind' | 'who' | 'log' | 'fav' | 'repeat' | 'sheet' | 'set' | 'end'
const props = defineProps<{ task: Task, open: TaskSheet, log: readonly { k: string, v: string }[] }>()
const emit = defineEmits<{ close: [], go: [x: WorkOpen], say: [m: string] }>()
const TITLE: Record<TaskSheet, string> = { undo: '済みを戻す・再対応', day: '日付を変える', remind: 'リマインド', who: '担当', log: '記録', fav: 'お気に入り', repeat: '繰り返しにする', sheet: 'チェック表', set: '設定', end: '終わらせる' }
const fav = computed(() => favOfTask(props.task))
const busy = ref(false), err = ref('')
async function run(fn: () => Promise<unknown>, done: string, failed: string) {
  if (busy.value) return
  busy.value = true; err.value = ''
  try { await fn(); if (done) emit('say', done); emit('close') } catch (e) { err.value = errorText(e, failed) } finally { busy.value = false }
}
const hub = (tab: string) => emit('go', { type: 'hub', tab })
const addFav = () => run(() => addTaskFav(props.task), 'お気に入りに入れました', 'お気に入りに入れられませんでした')
const unfav = (t: TaskTemplate) => run(() => removeTemplate(t.id), 'お気に入りから外しました', '外せませんでした')
const repeat = (c: RepeatChoice) => run(() => makeRepeat(props.task, c, id => emit('go', { type: 'routine', id })), '', '繰り返しにできませんでした。通信を確認してください')
function useSheet(x: TaskTemplate) {
  const ok = updateProgress(props.task.id, { steps: (x.data?.items ?? []).map(i => ({ id: newStepId(), text: i.text, done: false })) })
  emit('say', ok ? `「${x.name}」のサブタスクを入れました` : 'サブタスクを入れられませんでした')
  emit('close')
}
const { busy: sending, act, toastMsg, toastShow, toastType } = useTaskAction()
async function rework(op: string, done: string, input: TaskActionInput | (() => Promise<TaskActionInput | null>)) { if (await act(() => props.task, op, done, input)) { emit('say', done); emit('close') } }
function remove() { if (deleteTask(props.task)) emit('close') }
</script>

<template>
  <WorkSheet :title="TITLE[open]" :page="open === 'set'" @close="emit('close')">
    <p v-if="err" role="alert">{{ err }}</p>
    <TaskRework v-if="open === 'undo'" :task="task" :busy="sending" @run="rework" />
    <DayMove v-else-if="open === 'day'" :task="task" @done="emit('close')" />
    <TaskRemind v-else-if="open === 'remind'" :task="task" @done="emit('close')" />
    <template v-else-if="open === 'who'">
      <TaskClaimButton :task="task" detail part="more" /><TaskFlow :task="task" part="assign" />
    </template>
    <template v-else-if="open === 'log'">
      <p v-for="r in log" :key="r.k"><b>{{ r.k }}</b> {{ r.v }}</p>
      <h4>変更</h4>
      <ChangeLog target="task" :ids="[task.id]" :folded="false" />
      <h4>業務管理</h4>
      <button type="button" class="l" @click="hub('done')">完了済みの一覧を見る</button>
    </template>
    <template v-else-if="open === 'fav'">
      <template v-if="fav">
        <button type="button" class="l" @click="emit('go', { type: 'template', id: fav.id })">登録した内容を見る</button>
        <button v-if="canEditTemplate(fav)" type="button" class="l" :disabled="busy" @click="addFav">今の内容で入れ直す<small>時刻・担当・メモを新しくします</small></button>
        <button v-if="canEditTemplate(fav)" type="button" class="l" :disabled="busy" @click="unfav(fav)">お気に入りから外す<small>この業務はそのまま残ります</small></button>
      </template>
      <button v-else type="button" class="l" :disabled="busy" @click="addFav">お気に入りに入れる<small>次から同じ内容で登録できます</small></button>
      <h4>業務管理</h4>
      <button type="button" class="l" @click="hub('fav')">お気に入りの一覧を見る</button>
    </template>
    <template v-else-if="open === 'repeat'">
      <button v-for="c in repeatChoices(task)" :key="c.repeat" type="button" class="l" :disabled="busy" @click="repeat(c)">{{ c.label }}</button>
      <p>この業務が1回目になります。メモ・添付・リマインドは移りません。曜日や日は、あとで編集から変えられます。</p>
      <h4>業務管理</h4>
      <button type="button" class="l" @click="hub('repeat')">繰り返しの一覧を見る</button>
    </template>
    <SheetPicker v-else-if="open === 'sheet'" :items="task.steps" :name="task.text" @pick="useSheet" @go="x => emit('go', x)" @say="m => { emit('say', m); emit('close') }" />
    <template v-else-if="open === 'set'">
      <label v-if="taskOptions && !isEvent(task) && isMeId(task.createdById)" class="tg"><span>完了したら通知する<small>登録したあなたに届きます</small></span><input type="checkbox" :checked="!!task.notifyDone" @change="editTask(task.id, { notifyDone: !task.notifyDone })" /></label>
      <label v-if="isAdmin" class="tg"><span>管理者だけに見せる<small>ほかのスタッフには出しません</small></span><input type="checkbox" :checked="task.visibility === 'admins'" @change="editTask(task.id, { visibility: task.visibility === 'admins' ? null : 'admins' })" /></label>
    </template>
    <template v-else>
      <TaskFlow v-if="!isEvent(task)" :task="task" part="more" />
      <button v-if="canRemoveTask(task)" type="button" class="l del" @click="remove">削除する<small>30日のうちは、業務管理の「削除済み」から戻せます</small></button>
    </template>
  </WorkSheet>
  <Teleport v-if="toastShow" to="body"><div class="toast" role="status" :data-type="toastType">{{ toastMsg }}</div></Teleport>
</template>
