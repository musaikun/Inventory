<script setup lang="ts">
/**
 * タスク・進行中・予定・いつかの詳細（UX-001・User 2027-01-01）。ホーム・カレンダー・業務管理のどこから押しても、この1つの画面が開く。
 * 外枠は WorkPage、帯の並びは workDock。帯から開くシートは TaskDetailSheets
 * - 直せるのは作った人・オーナーと許された人（D-078・shared/taskRights.js の canEdit）。できない操作のボタンは平らな枠
 * - 開いたら「新」を消す（端末ごと）
 */
import { computed, ref, onMounted, onUnmounted, watch } from 'vue'
import WorkPage from './WorkPage.vue'
import TaskDetailSheets, { type TaskSheet } from './TaskDetailSheets.vue'
import TaskClaimButton from './TaskClaimButton.vue'
import JoinAsk from './JoinAsk.vue'
import TaskFlow from './TaskFlow.vue'
import PlanTasks from './PlanTasks.vue'
import TaskMemo from './TaskMemo.vue'
import TaskSteps from './TaskSteps.vue'
import ProgressLog from './ProgressLog.vue'
import CopyDatesSheet from './CopyDatesSheet.vue'
import { canCopy, canRemind, canRepeat, canToday, canTomorrow, copySub, copyTask, copyWho, finishWork, toToday, toTomorrow } from '../composables/taskActions.js'
import {
  aliveTasks, isEvent, isAutoTask, toggleTask, canToggleTask, toggleDenyReason, isMarkedByMe, isAssignedToMe, canEditTask, canRemoveTask,
  canProgress, startTask, markTaskSeen, updateProgress, idleDays, type Task,
} from '../composables/useTasks.js'
import { reworkWord, undoUse } from '../composables/taskUndo.js'
import { useTaskAction } from '../composables/useTaskAction.js'
import { loadReminders, reminderAt, whenText } from '../composables/useReminders.js'
import { canAddTemplate } from '../composables/useTemplates.js'
import { favOfTask, sheetOf } from '../composables/workLinks.js'
import { workDock, type WorkOpen, type WorkUses } from '../composables/workDock.js'
import { can, isAdmin, staffNames } from '../composables/useAuth.js'
import { isMeId } from '../composables/useDeviceId.js'
import { taskOptions } from '../composables/taskFeatures.js'
import { timeWords } from '../../../shared/taskTime.js'
import { localDateKey } from '../utils/localDate.js'

// seed: 端末に残していない古い業務（完了履歴で取り寄せたもの）
const props = defineProps<{ taskId: string, seed?: Task | null }>()
const emit = defineEmits<{ close: [], open: [x: WorkOpen], add: [req: Record<string, unknown>] }>()

const t = computed(() => aliveTasks.value.find(x => x.id === props.taskId) ?? props.seed ?? null)
const ev = computed(() => !!t.value && isEvent(t.value))
onMounted(() => markTaskSeen(props.taskId))
// 消された・見えなくなったら閉じる
watch(t, v => { if (!v) emit('close') })

const WEEK = ['日', '月', '火', '水', '木', '金', '土']
const md = (d: string | null | undefined) => { if (!d) return ''; const [y = 0, m = 1, dd = 1] = d.split('-').map(Number); return `${m}/${dd}（${WEEK[new Date(y, m - 1, dd).getDay()]}）` }
const hm = (s: string | null | undefined) => (s ? s.replace(/^0/, '') : '')
const when = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }
const face = computed(() => (!t.value ? { icon: 'sun', name: '' } : ev.value ? { icon: 'date', name: '予定' } : t.value.progress ? { icon: 'hourglass', name: '進行中' } : !t.value.date ? { icon: 'inbox', name: 'いつか' } : { icon: 'sun', name: 'タスク' }))
const people = computed(() => staffNames.value)
// 関係する予定（UX-001）
const plan = computed(() => (t.value?.planId ? aliveTasks.value.find(x => x.id === t.value?.planId) ?? null : null))

type DetailTask = NonNullable<typeof t.value>
/** 担当（あなた・名前・全員の済んだ数・未定・誰でも） */
function assignText(x: DetailTask): string {
  if (x.assign === 'person') return isAssignedToMe(x) ? 'あなた' : (x.assigneeName || '（名前なし）')
  if (x.assign === 'all') {
    const need = Math.max(people.value.filter(p => !p.owner).length, 1)
    const names = (x.doneList || []).map(y => y.name).filter(Boolean)
    return `全員 ${Math.min(names.length, need)}/${need}${names.length ? `（${names.join('・')}）` : ''}`
  }
  return x.assign === 'none' ? '未定' : '誰でも'
}
/** 日付・時刻・期限 */
function whenRows(x: DetailTask): { k: string, v: string }[] {
  const out: { k: string, v: string }[] = []
  if (x.date) out.push({ k: '日付', v: md(x.date) + (x.deadline && x.deadline > x.date ? ` 〜 ${md(x.deadline)}` : '') })
  else out.push({ k: '日付', v: 'いつか（日付なし）' })
  if (x.dueTime) out.push({ k: '時刻', v: timeWords(x.dueTime, x.endTime, x.timeMode, hm) })
  else if (ev.value) out.push({ k: '時刻', v: '終日' })
  if (!ev.value && x.deadline && !(x.date && x.deadline > x.date)) out.push({ k: '期限', v: md(x.deadline) })
  return out
}
const rows = computed(() => {
  const x = t.value
  if (!x) return []
  const out: { k: string, v: string }[] = []
  out.push(...whenRows(x))
  if (!ev.value) out.push({ k: '担当', v: assignText(x) })
  if (x.progress && !x.doneAt) out.push({ k: '状態', v: `${x.progress === 'waiting' ? '待ち' : '進行中'}${idleDays(x) ? `（最後の動き ${idleDays(x)}日前）` : ''}` })
  if (x.startedAt && !x.doneAt && !x.progress) out.push({ k: '作業', v: `作業中 ・ ${when(x.startedAt)}から` })
  if (plan.value) out.push({ k: '予定', v: plan.value.text })
  if (x.doneAt) out.push({ k: x.closedAt ? '終了' : x.reopenCount ? '再完了' : '済み', v: `${x.doneBy || ''}${x.doneBy ? ' ・ ' : ''}${when(x.doneAt)}` })
  if (x.visibility === 'admins') out.push({ k: '見せる人', v: '管理者だけ' })
  return out
})

const made = computed(() => { const x = t.value; return x ? [{ k: '登録', v: `${x.createdBy || 'だれか'}${x.createdAt ? ` ・ ${when(x.createdAt)}` : ''}` }, ...(x.doneAt ? rows.value.filter(r => ['終了', '再完了', '済み'].includes(r.k)) : [])] : [] })

// 済み（「全員」は自分の印）
const checked = computed(() => !!t.value && (t.value.assign === 'all' ? isMarkedByMe(t.value) || !!t.value.doneAt : !!t.value.doneAt))
const canToggle = computed(() => !!t.value && !ev.value && canToggleTask(t.value))
const denyMsg = computed(() => (t.value && !ev.value && !canToggle.value && !checked.value ? toggleDenyReason(t.value) : ''))
const { act, toastMsg, toastShow, toastType } = useTaskAction()
/** 1つめのボタン: 済みにする。済んでいれば戻す・再対応（taskUndo.ts） */
function doneUse(x: Task): WorkUses['done'] {
  if (checked.value) return ev.value ? {} : undoUse(x, (op, done) => act(() => t.value, op, done), () => { sheet.value = 'undo' })
  const ok = !ev.value && x.kind !== 'staff_join' && (x.progress ? canProgress(x) : canToggle.value)
  return { label: x.assign === 'all' ? '自分の分を済み' : '済みにする', run: ok ? () => (x.progress ? finishWork(x) : toggleTask(x.id)) : undefined }
}
// 担当の変更・引き継ぎ・差し戻しがありうるときだけ、担当の行に「変える」を出す
const canWho = computed(() => { const x = t.value; return !!x && !ev.value && !x.doneAt && !x.kind && !x.visibility && x.assign !== 'all' && !isAutoTask(x) && people.value.length > 1 && (isAdmin.value || isAssignedToMe(x)) })
const steps = computed(() => t.value?.steps ?? [])
const sheet = ref<TaskSheet | ''>(''), copying = ref(false)
watch(() => !!t.value && canRemind(t.value), on => { if (on) void loadReminders() }, { immediate: true })

const memo = ref<InstanceType<typeof TaskMemo> | null>(null), log = ref<InstanceType<typeof ProgressLog> | null>(null)
const open = (k: TaskSheet) => () => { sheet.value = k }
/** 2つめのボタン: タスクは明日へ、いつかは今日へ、進行中は待ちと行き来する */
function later(x: Task): WorkUses['later'] {
  if (x.progress) return { label: x.progress === 'waiting' ? '進行中に戻す' : '待ちにする', icon: x.progress === 'waiting' ? 'play' : 'pause', run: canProgress(x) ? () => updateProgress(x.id, { progress: x.progress === 'waiting' ? 'doing' : 'waiting', waitNote: null }) : undefined }
  if (x.date === '') return { label: '今日にする', run: canToday(x) ? () => toToday(x) : undefined }
  return { run: canTomorrow(x) ? () => toTomorrow(x) : undefined }
}
function links(x: Task): WorkUses {
  const fav = favOfTask(x), on = sheetOf(steps.value), shared = !ev.value && !x.kind && !isAutoTask(x)
  return {
    fav: { sub: fav ? '登録済み' : shared ? '入れる' : '', on: !!fav, run: shared && (fav || canAddTemplate.value) ? open('fav') : undefined },
    repeat: { sub: canRepeat(x) ? 'にする' : '', run: canRepeat(x) ? open('repeat') : undefined },
    sheet: { sub: on ? on.name : steps.value.length ? `${steps.value.length}項目` : shared ? '付ける' : '', on: !!on, run: shared && canProgress(x) ? open('sheet') : undefined },
  }
}
/** 設定に出すものがあるか（完了の知らせは登録した人・見せる人は管理者） */
const settable = (x: Task) => canEditTask(x) && !x.doneAt && !x.kind && (isAdmin.value || (taskOptions.value && !ev.value && isMeId(x.createdById)))
const edit = (x: Task) => () => emit('add', ev.value ? { editEvent: x } : { editTaskOf: x })
function memoUse(x: Task): WorkUses['memo'] {
  if (x.progress) return { label: '経過を書く', run: x.doneAt ? undefined : () => log.value?.write() }
  return { run: memo.value?.writable ? () => memo.value?.write() : undefined }
}
const dock = computed(() => {
  const x = t.value
  if (!x) return workDock({})
  const at = canRemind(x) ? reminderAt(x.id) : ''
  return workDock({
    done: doneUse(x),
    later: later(x),
    remind: { sub: at ? whenText(at) : '', on: !!at, run: canRemind(x) ? open('remind') : undefined },
    memo: memoUse(x),
    log: { run: open('log') },
    edit: { run: canEditTask(x) && !x.doneAt ? edit(x) : undefined },
    ...links(x),
    set: { run: settable(x) ? open('set') : undefined },
    copy: { run: canCopy(x) ? () => { copying.value = true } : undefined },
    end: { run: canRemoveTask(x) ? open('end') : undefined },
  })
})

const wait = ref('')
watch(() => t.value?.waitNote, v => { wait.value = v || '' }, { immediate: true })
const msg = ref('')
let _msgT: ReturnType<typeof setTimeout> | undefined
function say(m: string) { msg.value = m; clearTimeout(_msgT); _msgT = setTimeout(() => { msg.value = '' }, 2600) }
onUnmounted(() => clearTimeout(_msgT))
function doCopy(x: { dates: string[], who: string }) { copying.value = false; say(`${copyTask(props.taskId, x)}日にコピーしました`) }
function start() { const x = t.value; if (x && startTask(x.id)) say(`「${x.text}」を始めました`) }
function go(x: WorkOpen) { sheet.value = ''; emit('open', x) }
const addPlan = () => { const x = t.value; if (x) emit('add', { planId: x.id, date: x.date > localDateKey() ? x.date : '' }) }
</script>

<template>
  <WorkPage
    v-if="t" :icon="face.icon" :kind="face.name + (t.doneAt ? '（済み）' : '')" :title="t.text" :label="`${face.name}：${t.text}`" :done="checked" :rows="rows"
    :tiles="dock.tiles" :groups="dock.groups" :layer="seed ? '' : `task:${taskId}`" @close="emit('close')"
  >
    <template #who>
      <TaskClaimButton :task="t" detail part="top" />
      <button v-if="canWho" type="button" class="mini" @click="sheet = 'who'">変える</button>
    </template>
    <JoinAsk v-if="t.kind === 'staff_join' && !checked && isAdmin" :task="t" />
    <p v-else-if="denyMsg" class="deny">{{ denyMsg }}</p>
    <div v-if="reworkWord(t)" class="rework">
      <strong>{{ reworkWord(t) }}</strong>
      <p v-if="t.reworkReason">{{ t.reworkReason }}</p>
      <p v-if="t.reworkDue">{{ when(t.reworkDue) }}まで</p>
      <p v-if="t.reworkAnswer">対応不要の理由：{{ t.reworkAnswer }}</p>
    </div>
    <TaskFlow v-if="!ev" :task="t" :can-edit="canEditTask(t)" part="top" @assign="emit('add', { editTaskOf: t })" />
    <button v-if="!ev && !t.date && !t.progress && canProgress(t)" type="button" class="start" @click="start">始める（進行中にする）</button>
    <label v-if="t.progress === 'waiting' && !t.doneAt" class="wait">待っているもの<input v-model="wait" type="text" maxlength="60" :disabled="!canProgress(t)" placeholder="例：業者の見積もり" @change="updateProgress(t.id, { waitNote: wait })" /></label>
    <PlanTasks v-if="ev" :plan="t" :can-add="can('task.create')" @add="addPlan" @open="id => emit('open', { type: 'task', id })" />
    <TaskSteps v-if="!ev && (steps.length || canProgress(t))" :task="t" />
    <TaskMemo ref="memo" :task="t" :appends="!t.progress" />
    <ProgressLog v-if="t.progress" ref="log" :task="t" />
    <TaskDetailSheets v-if="sheet" :task="t" :open="sheet" :log="made" @close="sheet = ''" @go="go" @say="say" />
    <CopyDatesSheet v-if="copying" :title="t.text" :sub="copySub(t)" :source="t.date" :who="copyWho(t)" @close="copying = false" @copy="doCopy" />
    <Teleport to="body"><Transition name="toast"><div v-if="msg" class="toast" data-type="success" role="status">{{ msg }}</div></Transition></Teleport>
    <Teleport v-if="toastShow" to="body"><div class="toast" role="status" :data-type="toastType">{{ toastMsg }}</div></Teleport>
  </WorkPage>
</template>

<style scoped>
.mini { min-height: 44px; padding: 0 14px; border: 0; border-radius: 10px; background: var(--surface); color: var(--icon); box-shadow: 0 2px 0 #b9c8d6, 0 4px 10px rgba(18,48,58,.12); font: inherit; font-size: 14px; font-weight: 700; cursor: pointer; }
.deny { margin: 8px 0 0; font-size: 13.5px; font-weight: 700; color: #3f5a62; }
.rework { margin-top: 10px; padding: 10px 14px; border-radius: 14px; background: #fff6e6; color: #5f3700; font-size: 14px; }
.rework p { margin: 4px 0 0; white-space: pre-wrap; overflow-wrap: anywhere; }
.start { width: 100%; min-height: 46px; margin-top: 10px; border: 0; border-radius: 12px; background: var(--accent); color: var(--on-accent); font: inherit; font-size: 15px; font-weight: 800; cursor: pointer; }
.wait { display: grid; gap: 4px; margin-top: 8px; font-size: 14px; font-weight: 700; }
.wait input { min-height: 44px; box-sizing: border-box; padding: 0 11px; border: 1.5px solid #7f9aa3; border-radius: 12px; background: #fff; color: var(--text); font: inherit; font-size: 16px; }
</style>
