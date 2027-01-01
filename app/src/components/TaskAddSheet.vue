<script setup lang="ts">
/**
 * 業務の登録と編集。何を登録するかは先に選び（WorkKinds）、ここではその種類に要る欄だけを出す（UX-001・User 2027-01-01）。
 * - いつも出す欄: 名前・チェック表（タスク・繰り返し・進行中）・日付か繰り返しか期限・担当
 * - それ以外は「必要なら」のボタン（詳細の帯と同じ形）を押すと、その下に開く
 * - 編集も同じ画面。種類は変えない（繰り返しにする・始める は詳細の帯から）
 * 中身は taskFormState.ts、出すボタンと登録できない理由は useTaskOptions.ts、保存は useTaskSubmit.ts
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import SheetForm from './SheetForm.vue'
import WorkKinds from './WorkKinds.vue'
import WorkTiles from './WorkTiles.vue'
import WorkItemsPick from './WorkItemsPick.vue'
import WhoPick from './WhoPick.vue'
import DayPick from './DayPick.vue'
import QuickTime from './QuickTime.vue'
import MonthPicker from './MonthPicker.vue'
import RoutineScope from './RoutineScope.vue'
import TaskFilePick from './TaskFilePick.vue'
import { useEscapeKey } from '../composables/useEscapeKey.js'
import { askConfirm } from '../composables/askConfirm.js'
import { isAdmin, staffNames } from '../composables/useAuth.js'
import { isMeId } from '../composables/useDeviceId.js'
import { pushSubscribed } from '../composables/usePush.js'
import { routineOptions, workPeriods } from '../composables/taskFeatures.js'
import { TASK_TEXT_MAX, TASK_NOTE_MAX } from '../services/taskFields.js'
import { localDateKey } from '../utils/localDate.js'
import { createTaskForm, setKind, formKey, draftOf, dayPlus, asKind, type Kind } from '../composables/taskFormState'
import { asTemplate, asChecklistRef, asChecklist, asTask, asOwn, asDraft } from '../composables/taskFormInput'
import { useTaskRepeat, WEEK } from '../composables/useTaskRepeat'
import { useTaskOptions, type PanelKey } from '../composables/useTaskOptions'
import { useNameHints } from '../composables/useNameHints'
import { useTaskSubmit } from '../composables/useTaskSubmit'
import { entriesFor, kindInfo } from '../composables/workKinds'
import { saveDraft, clearDraft } from '../composables/workDraft'
import type { RegistrationTargets } from '../composables/registrationTargets.js'

type Rec = Record<string, unknown>
const props = withDefaults(defineProps<{
  startKind?: Kind, someday?: boolean, date?: string   // 何を登録するか（someday は日付が未定のタスク）・既定の日（空なら今日）
  targets?: RegistrationTargets                   // 自分のみ・複数人の保存先（無い画面では選べない）
  template?: Rec, checklist?: Rec, draft?: Rec     // お気に入り・チェック表・下書きから
  editOf?: Rec, editEvent?: Rec, editTaskOf?: Rec, editOwn?: Rec   // 直す元（繰り返しとその日のチェック表・予定・タスクと進行中・自分のみ）
  planId?: string                                 // この予定に関係する業務として足す
}>(), { startKind: undefined, date: '', targets: () => ({}), template: undefined, checklist: undefined, draft: undefined, editOf: undefined, editEvent: undefined, editTaskOf: undefined, editOwn: undefined, planId: '' })
const emit = defineEmits<{ close: [], added: [a: { kind: string, name: string, edited?: boolean }], keep: [draft: object] }>()
// 受け取った中身を型に絞る（形の合わないものは無いものとして扱う）
const editOf = asChecklist(props.editOf), editEvent = asTask(props.editEvent), editTaskOf = asTask(props.editTaskOf), editOwn = asOwn(props.editOwn)
const editing = !!(editOf || editEvent || editTaskOf || editOwn), locked = !!editOwn?.locked

const today = localDateKey(), tomorrow = dayPlus(today, 1), nextWeek = dayPlus(today, 7)
const { f, snap } = createTaskForm({
  date: props.date, kind: props.startKind, someday: props.someday, template: asTemplate(props.template), checklist: asChecklistRef(props.checklist), draft: asDraft(props.draft),
  editOf, editEvent, editTaskOf, editOwn,
}, computed(() => staffNames.value), isMeId, today)
const { kind, name, note, day, deadline, repeat, weekdays, monthDays, who, ids, files, notifyDone, adminsOnly, carryOver, onlyDate, fromDate } = f
let clean = snap

const info = computed(() => kindInfo(kind.value))
const heading = computed(() => `${editOf && kind.value === 'task' ? 'チェック表の業務' : info.value.label}を${editing ? '編集' : '追加'}`)
const md = (d: string) => (d === today ? '今日' : d === tomorrow ? '明日' : `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`)
const near = [{ label: '今日', day: today }, { label: '明日', day: tomorrow }]
const { ruleText, setRepeat, toggleWeekday, repeatDays, repeatLabel } = useTaskRepeat(f, today)
const { meaning, more, tiles, lost, dropLost, hasWho, why } = useTaskOptions({ f, today, editing, locked, oneDay: !!editOf && editOf.repeat === 'none',
  endable: !editOf || isAdmin.value || isMeId(editOf.createdById), groupRepeat: () => !!props.targets.groupRepeat, repeatLabel: () => repeatLabel.value, dayLabel: md })
const hints = useNameHints({ f, today, setRepeat, meaning: () => meaning.value, canRepeat: () => !props.planId && (kind.value === 'task' || kind.value === 'own' || (kind.value === 'group' && !!props.targets.groupRepeat)) })

// 終わる日に選べる最初の日。繰り返しは始める日と同じでもよい（1日だけなら期間にしない）
const endMin = computed(() => { const from = day.value || today; return repeat.value !== 'none' ? (from > today ? from : today) : dayPlus(from, 1) })
// 日付を変えたら、それより前になった終わる日は外す。日付を未定にしたら、終わる日と時刻も外す
watch(day, d => {
  if (deadline.value && deadline.value < endMin.value) deadline.value = ''
  if (!d) deadline.value = f.time.value = f.endTime.value = ''
})

// ── 「必要なら」のボタン。押すと、その下に開く（1つだけ）──
const open = ref<PanelKey | ''>(''), panel = ref<HTMLElement | null>(null)
const dock = computed(() => tiles.value.map(t => ({ ...t, pressed: open.value === t.k, run: () => toggle(t.k) })))
const openPanel = computed(() => (tiles.value.some(t => t.k === open.value) ? open.value : ''))
async function toggle(k: PanelKey) {
  open.value = open.value === k ? '' : k
  await nextTick()
  panel.value?.scrollIntoView?.({ block: 'nearest' })
  if (k === 'memo') panel.value?.querySelector('textarea')?.focus()
}
function toggleId(id: string) { ids.value = ids.value.includes(id) ? ids.value.filter(x => x !== id) : [...ids.value, id] }

// ── 種類を変える（登録のときだけ。業務名などは残る）──
const nameEl = ref<HTMLInputElement | null>(null), choosing = ref(false)
function rekind(k: string) {
  const was = formKey(f) === clean
  setKind(f, asKind(k) ?? 'task', today, k === 'someday')
  if (was) clean = formKey(f)
  choosing.value = false; open.value = ''
  nameEl.value?.focus()
}
onMounted(() => { if (!editing) nameEl.value?.focus() })
function useHint(use: () => void, e: MouseEvent) { use(); if (!e.detail) nameEl.value?.focus() }   // キーボードで押したら、消えるボタンから名前へ戻す

// ── 登録・保存・閉じる ──
const list = ref<InstanceType<typeof WorkItemsPick> | null>(null)
const whoName = computed(() => staffNames.value.find(p => `p:${p.id}` === who.value)?.name || (editTaskOf ?? editOf)?.assigneeName || '（名前なし）')
const { err, busy, saved, canSubmit, submit } = useTaskSubmit({
  f, today, whoName, blocked: computed(() => !!why.value), repeatDays, ruleText, targets: () => props.targets,
  editOf, editEvent, editTaskOf, editOwn, planId: props.planId, added: a => { forget(); emit('added', a) }, close: () => emit('close'),
})
function send() { list.value?.flush(); void submit() }
const ok = computed(() => (saved.value ? (saved.value.id ? '添付を送り直す' : '閉じる') : busy.value && files.value.length ? '添付を送信中…' : editing ? '保存' : '登録'))
// 自分のみ・複数人は下書きにしない（端末に残すと、ほかの人の目に触れうる）
const draftable = computed(() => !editing && !props.planId && kind.value !== 'own' && kind.value !== 'group')
async function tryClose() {
  if (busy.value) return
  if (saved.value) {
    if (saved.value.id && !await askConfirm({ title: '添付を送らずに閉じますか？', body: '業務は登録されています。添付は業務の詳細から追加できます。', ok: '閉じる', cancel: '続ける' })) return
  } else if (formKey(f) !== clean && !await askConfirm({
    title: editing ? '変更を保存せずに閉じますか？' : '入れた内容を捨てて閉じますか？', ok: '捨てて閉じる', cancel: '入力に戻る', danger: true,
    ...(draftable.value && name.value.trim() ? { extra: { label: '一時保存して閉じる', run: () => { forget(); emit('keep', draftOf(f)) } } } : {}),
  })) return
  forget()
  emit('close')
}
useEscapeKey(() => { void tryClose() })

// 打つたびに端末へ置く（落ちても続きから）。白紙で開いただけでは、前の下書きに触らない
let wrote = false
function forget() { if (wrote) clearDraft('auto'); wrote = false }
watch(() => [formKey(f), draftable.value], () => {
  if (saved.value) return
  if (draftable.value && name.value.trim() && formKey(f) !== clean) { saveDraft('auto', draftOf(f)); wrote = true } else forget()
}, { immediate: true })
</script>

<template>
  <SheetForm :icon="info.icon" :title="heading" :ok="ok" :cancel="saved ? '閉じる' : 'キャンセル'" :disabled="!saved && !canSubmit" :busy="busy" :err="err" :locked="!!saved" @close="tryClose" @submit="send">
    <template v-if="!editing && !planId && !saved" #head><button type="button" @click="choosing = true">種類を変える</button></template>

    <div class="wf-q">
      <label>{{ kind === 'event' ? '予定の名前' : '業務名' }}
        <input ref="nameEl" v-model="name" type="text" class="wf-t" :maxlength="TASK_TEXT_MAX" :placeholder="`例 ${kind === 'event' ? '保健所の立ち入り' : '備品を発注する'}`" autocomplete="off" enterkeyhint="done" />
      </label>
      <!-- mousedown を止めて、打っている途中のキーボードを閉じない -->
      <div v-if="!editing" role="status" class="hints"><button v-for="x in hints" :key="x.text" type="button" @mousedown.prevent @click="useHint(x.use, $event)">{{ x.text }}</button></div>
    </div>

    <WorkItemsPick v-if="kind === 'repeat' || (!editTaskOf && !planId && (kind === 'task' || kind === 'progress'))" ref="list" :form="f" />

    <div v-if="kind === 'repeat'" class="wf-q">いつ
      <div class="wf-sg" role="group" aria-label="いつ"><button v-for="x in [['daily', '毎日'], ['weekly', '毎週'], ['monthly', '毎月']]" :key="x[0]" type="button" :aria-pressed="repeat === x[0]" @click="setRepeat(x[0] ?? '')">{{ x[1] }}</button></div>
      <div v-if="repeat === 'weekly'" class="wf-sg n7" role="group" aria-label="曜日"><button v-for="(w, i) in WEEK" :key="w" type="button" :aria-pressed="weekdays.includes(i)" @click="toggleWeekday(i)">{{ w }}</button></div>
      <MonthPicker v-if="repeat === 'monthly'" v-model="monthDays" :start="day || today" />
    </div>
    <RoutineScope v-if="routineOptions && editOf && kind === 'repeat' && editOf.repeat !== 'none' && !editOf.paused" :id="editOf.id" v-model="onlyDate" v-model:from="fromDate" :start="editOf.startDate" :end="editOf.endDate || ''" />

    <div v-if="kind === 'progress'" class="wf-q">いつまで
      <DayPick v-model="deadline" :today="today" label="いつまで" :quick="[{ label: '1週間後', day: nextWeek }]" none="未定" :min="endMin" />
    </div>
    <div v-else-if="kind !== 'repeat' && !locked" class="wf-q">{{ repeat !== 'none' ? '始める日' : kind === 'group' && !workPeriods ? 'いつまで' : '日付' }}
      <DayPick v-model="day" :today="today" label="日付" :quick="near" :none="kind === 'task' && !editOf && !planId ? '未定' : undefined" :min="kind === 'event' ? '' : today" />
      <small v-if="!day">ホームの「いつか」に入ります</small>
    </div>
    <QuickTime v-if="kind === 'event'" :form="f" :meaning="false" />

    <WhoPick v-if="hasWho" v-model="who" :none="kind === 'progress' || (kind === 'task' && !f.listDay.value)" :was="editTaskOf ? { who: f.who.value, name: whoName } : editOf ? { who: f.who.value, name: whoName } : undefined" />
    <div v-if="kind === 'group'" class="wf-q">対象者 {{ ids.length }}人
      <div class="wf-sg n2" role="group" aria-label="対象者">
        <button v-if="staffNames.length > 2" type="button" :aria-pressed="ids.length === staffNames.length" @click="ids = ids.length === staffNames.length ? [] : staffNames.map(p => p.id)">全員</button>
        <button v-for="p in staffNames" :key="p.id" type="button" :aria-pressed="ids.includes(p.id)" @click="toggleId(p.id)">{{ p.name }}</button>
      </div>
      <small>対象者は、登録したあとは変えられません</small>
    </div>

    <div v-if="dock.length" class="wf-q">必要なら<WorkTiles :class="{ two: dock.length === 2 || dock.length === 4 }" :tiles="dock" label="必要なら" /></div>
    <div v-if="openPanel" ref="panel" class="wf-pn" :data-panel="openPanel">
      <QuickTime v-if="openPanel === 'time'" :form="f" :meaning="meaning" :single="f.listDay.value" />
      <label v-else-if="openPanel === 'memo'">メモ<textarea v-model="note" rows="3" :maxlength="TASK_NOTE_MAX"></textarea></label>
      <DayPick v-else-if="openPanel === 'from'" v-model="day" :today="today" label="始める日" :quick="near" :min="today" />
      <DayPick v-else-if="openPanel === 'end'" v-model="deadline" :today="today" label="終わる日" :quick="[]" :none="repeat === 'none' ? '同じ日' : '決めない'" :min="endMin" />
      <template v-else-if="openPanel === 'repeat'">
        <div class="wf-sg n4" role="group" aria-label="繰り返し"><button v-for="x in [['none', 'しない'], ['daily', '毎日'], ['weekly', '毎週'], ['monthly', '毎月']]" :key="x[0]" type="button" :aria-pressed="repeat === x[0]" @click="setRepeat(x[0] ?? '')">{{ x[1] }}</button></div>
        <div v-if="repeat === 'weekly'" class="wf-sg n7" role="group" aria-label="曜日"><button v-for="(w, i) in WEEK" :key="w" type="button" :aria-pressed="weekdays.includes(i)" @click="toggleWeekday(i)">{{ w }}</button></div>
        <MonthPicker v-if="repeat === 'monthly'" v-model="monthDays" :start="day || today" />
      </template>
      <template v-else>
        <TaskFilePick v-if="more.files" v-model="files" />
        <label v-if="more.notify" class="wf-tg"><span>完了したら通知を受け取る<small v-if="notifyDone && !pushSubscribed">この端末の通知はオフです。設定でオンにしてください</small></span><input v-model="notifyDone" type="checkbox" /></label>
        <label v-if="more.admins" class="wf-tg">管理者だけに見せる<input v-model="adminsOnly" type="checkbox" /></label>
        <label v-if="more.carry" class="wf-tg"><span>できなかった分を持ち越す<small>オフなら未実施として残します</small></span><input v-model="carryOver" type="checkbox" /></label>
      </template>
    </div>
    <p v-if="why" class="wf-why">{{ why }}<button v-if="lost.length" type="button" @click="dropLost">外す</button></p>
    <WorkKinds v-if="choosing" title="種類を変える" :choices="entriesFor(targets, staffNames.length)" back="戻る" @close="choosing = false" @pick="rekind" />
  </SheetForm>
</template>

<style scoped>
.hints { display: flex; flex-wrap: wrap; gap: 8px; }
.hints:empty { display: none; }
.hints button { min-height: 44px; padding: 0 14px; border: 0; border-radius: 99px; background: none; box-shadow: inset 0 0 0 1.5px var(--accent); color: var(--icon); font-size: 14px; font-weight: 700; }
.two { grid-template-columns: repeat(2, minmax(0, 1fr)); }
.wf-in > .wf-why { margin-top: -4px; }
</style>
