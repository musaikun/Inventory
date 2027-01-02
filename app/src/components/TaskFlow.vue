<script setup lang="ts">
/** 業務の詳細の「作業の流れ」: 開始・差し戻し・対応不要で終了と、関係する知らせ（UX-001・モックの more）。対応する Worker のときだけ出す。終了を戻すのは詳細の帯（taskUndo.ts） */
import { computed } from 'vue'
import { askText } from '../composables/askConfirm.js'
import { canManageFlow, flowUsable } from '../composables/taskUndo.js'
import { isMeId } from '../composables/useDeviceId.js'
import { canProgress, isAssignedToMe, taskById, updateProgress, type Task } from '../composables/useTasks.js'
import { useTaskAction } from '../composables/useTaskAction.js'
import { isReturned, isWaiting, waitWords } from '../services/taskFlow.js'
import { sinceWords } from '../services/homeWorking.js'
import { noteStarted } from '../composables/startedWork.js'
import { clearUndoBar, offerUndoBar } from '../composables/undoBar.js'
import { taskStop } from '../composables/taskFeatures.js'

const props = defineProps<{ task: Task, canEdit?: boolean, part?: 'top' | 'assign' | 'more' }>()   // part: 詳細で、知らせと開始（top）／差し戻し（assign）／終了（more）に分ける
const emit = defineEmits<{ assign: [], started: [] }>()
const { busy, act, toastMsg, toastShow, toastType } = useTaskAction()
const top = computed(() => !props.part || props.part === 'top')
const back = computed(() => canReturn.value && (!props.part || props.part === 'assign'))
const closable = computed(() => canManageFlow(props.task) && !props.task.doneAt && (!props.part || props.part === 'more'))
const usable = computed(() => flowUsable(props.task))
const mine = computed(() => usable.value && isAssignedToMe(props.task) && !props.task.doneAt)
// いつか（日付なし）では出さない。先に日付を決める
const canStart = computed(() => mine.value && !!props.task.date && !props.task.startedAt && !props.task.progress)
const canReturn = computed(() => mine.value && (!props.task.handoff || props.task.handoff === 'none') && (props.task.claimed ? !!props.task.startedAt : !isMeId(props.task.createdById)))
const returned = computed(() => usable.value && !props.task.doneAt && !!props.task.returnedBy)

const run = (op: string, done: string, ask?: Parameters<typeof askText>[0]) => act(() => props.task, op, done, async () => {
  if (!ask) return {}
  const reason = await askText({ maxLength: 100, ...ask })
  return reason === null ? null : { reason }
})
// 始めたら詳細を閉じる。ホームでは今日の一番上の「進行中」へ移る（User 2027-01-01）
const working = computed(() => top.value && usable.value && !!props.task.startedAt && !props.task.doneAt && !props.task.progress)
const waiting = computed(() => isWaiting(props.task))
const startedBy = computed(() => waiting.value ? waitWords(props.task) : `${mine.value ? 'あなた' : props.task.assigneeName || '担当'}が進行中・${sinceWords(props.task.startedAt ?? '', Date.now())}`)
// 待ち: 何を待っているかを書くと待ちになり、消すと作業に戻る（User 2027-01-01）
const canWait = computed(() => working.value && canProgress(props.task))
async function toggleWait() {
  const { id } = props.task
  clearUndoBar()
  if (waiting.value) { updateProgress(id, { waitNote: null }); return }
  const waitNote = await askText({ title: '待ちにする', body: '何を待っていますか。ホームの「進行中」に出ます。', placeholder: '例：業者の見積もり', maxLength: 60, ok: '待ちにする' })
  if (waitNote && taskById(id)?.startedAt) updateProgress(id, { waitNote })
}
const canStop = computed(() => working.value && mine.value && taskStop.value)
const stop = (get: () => Task | null) => { clearUndoBar(); return act(get, 'stop', '開始を取り消しました') }
async function start() {
  const { id } = props.task
  if (!await run('start', '作業を開始しました')) return
  noteStarted(id)
  offerUndoBar('作業を開始しました', taskStop.value ? async () => offerUndoBar(await stop(() => taskById(id)) ? '開始を取り消しました' : '取り消せませんでした', null) : null)
  emit('started')
}
const giveBack = () => run('return', props.task.claimed ? '担当を返しました' : '登録した人に差し戻しました', props.task.claimed
  ? { title: '担当を返す', body: '「誰でも」に戻します。理由と、作業の進み具合を残します。', placeholder: '理由・どこまで進んだか', ok: '返す' }
  : { title: '登録した人に差し戻す', body: 'あなたは担当から外れ、担当は未定になります。', placeholder: '差し戻す理由', ok: '差し戻す' })
const close = () => run('close', '対応不要で終了しました', { title: '対応不要で終了', body: `「${props.task.text}」を終わりにします。完了の数には入りません。`, placeholder: '理由（書かなくてもかまいません）', allowEmpty: true, ok: '終了する' })
</script>
<template>
  <div v-if="top && returned" class="tf note">
    <strong>{{ isReturned(task) ? '担当が決まっていません' : '担当が返されました' }}</strong>
    <p>{{ task.returnedBy }}さん：{{ task.returnReason }}</p>
    <button v-if="isReturned(task) && canEdit" type="button" class="pri" @click="emit('assign')">担当を決める</button>
  </div>
  <div v-if="top && usable && task.reopenReason != null" class="tf note">
    <strong>管理者が未完了に戻しました</strong>
    <p>{{ task.reopenReason }}</p>
    <button type="button" class="pri" :disabled="busy" @click="run('ackReopen', '確認しました')">確認しました</button>
  </div>
  <div v-if="top && usable && task.closedAt" class="tf note">
    <strong>対応不要で終了</strong>
    <p v-if="task.closeReason">{{ task.closeReason }}</p>
  </div>
  <button v-if="top && canStart" type="button" class="tf-start" :disabled="busy" @click="start">作業を開始</button>
  <div v-if="working" class="tf-now">
    <span>{{ startedBy }}</span>
    <div v-if="canWait || canStop">
      <button v-if="canWait" type="button" :disabled="busy" @click="toggleWait">{{ waiting ? '進行中に戻す' : '待ちにする' }}</button>
      <button v-if="canStop" type="button" :disabled="busy" @click="stop(() => task)">開始を取り消す</button>
    </div>
  </div>
  <div v-if="back || closable" class="tf acts">
    <button v-if="back" type="button" :disabled="busy" @click="giveBack">{{ task.claimed ? '理由を添えて担当を返す' : '登録した人に差し戻す' }}</button>
    <button v-if="closable" type="button" :disabled="busy" @click="close">対応不要で終了</button>
  </div>
  <Teleport v-if="toastShow" to="body"><div class="toast" role="status" :data-type="toastType">{{ toastMsg }}</div></Teleport>
</template>
<style scoped>
.note { background: #fff6e6; color: #5f3700; padding: 10px 14px; border-radius: 14px; font-size: 14px; }
.note p { margin: 4px 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.note .pri { min-height: 44px; border: 0; border-radius: 10px; padding: 0 14px; background: var(--accent); color: var(--on-accent); font: inherit; font-weight: 700; cursor: pointer; }
.tf-start { min-height: 46px; padding: 0 16px; white-space: nowrap; border: 0; border-radius: 12px; background: var(--accent); color: var(--on-accent); font: inherit; font-size: 15px; font-weight: 800; cursor: pointer; }
.tf-now { display: grid; padding: 12px 14px 0; border-radius: 12px; background: #dbe6f7; color: var(--icon); font-size: 15px; font-weight: 700; }
.tf-now > span { padding-bottom: 12px; overflow-wrap: anywhere; }
.tf-now > div { display: flex; gap: 24px; margin-top: -8px; }
.tf-now button { min-width: 76px; min-height: 44px; padding: 0; border: 0; background: none; color: inherit; font: inherit; font-size: 14px; text-align: left; text-decoration: underline; cursor: pointer; }
.acts { display: flex; flex-wrap: wrap; gap: 8px; }
.acts button { min-height: 44px; padding: 0 12px; border: 1px solid var(--border, #d6e6ea); border-radius: 10px; background: var(--surface, #fff); color: #303130; font: inherit; font-size: 13.5px; font-weight: 700; cursor: pointer; }
button:disabled { opacity: .5; }
</style>
