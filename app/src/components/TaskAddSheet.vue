<script setup lang="ts">
/**
 * 業務の登録と編集。先に選ぶのは「何を」（タスクか予定・WorkKinds）だけ。いつ・だれ・繰り返しは、ここの欄で決める（UX-001・User 2027-01-02）。
 * 全面のページ。下の帯の6つ（日付・時刻・担当・サブタスク・メモ・その他）を押すと、上の中身だけが替わる。ボタンの場所は、何を選んでも動かさない
 * - 編集も同じ画面。種類は変えない（繰り返しにする・始める は詳細の帯から）
 * 中身は taskFormState.ts、選んだ中身から種類を決めるのは useTaskTurn.ts、出すボタンと登録できない理由は useTaskOptions.ts、保存は useTaskSubmit.ts
 */
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import FormPage from './FormPage.vue'
import WorkKinds from './WorkKinds.vue'
import WorkTiles from './WorkTiles.vue'
import WorkItemsPick from './WorkItemsPick.vue'
import WhoPick from './WhoPick.vue'
import DayPane from './DayPane.vue'
import QuickTime from './QuickTime.vue'
import MonthPicker from './MonthPicker.vue'
import RoutineScope from './RoutineScope.vue'
import TaskFilePick from './TaskFilePick.vue'
import { useEscapeKey } from '../composables/useEscapeKey.js'
import { askConfirm } from '../composables/askConfirm.js'
import { isAdmin, staffNames } from '../composables/useAuth.js'
import { isMeId } from '../composables/useDeviceId.js'
import { pushSubscribed } from '../composables/usePush.js'
import { ownMore, routineOptions } from '../composables/taskFeatures.js'
import { TASK_TEXT_MAX, TASK_NOTE_MAX } from '../services/taskFields.js'
import { localDateKey } from '../utils/localDate.js'
import { createTaskForm, setKind, formKey, draftOf, dayPlus, asKind, type Kind } from '../composables/taskFormState'
import { asTemplate, asChecklist, asTask, asOwn, asDraft } from '../composables/taskFormInput'
import { useTaskRepeat, WEEK } from '../composables/useTaskRepeat'
import { useTaskOptions, type PanelKey, type SlotKey } from '../composables/useTaskOptions'
import { useNameHints } from '../composables/useNameHints'
import { useTaskSubmit } from '../composables/useTaskSubmit'
import { useTaskTurn } from '../composables/useTaskTurn'
import { ENTRIES, kindInfo } from '../composables/workKinds'
import { saveDraft, clearDraft } from '../composables/workDraft'
import type { RegistrationTargets } from '../composables/registrationTargets.js'

type Rec = Record<string, unknown>
const props = withDefaults(defineProps<{
  startKind?: Kind, date?: string                 // 何を登録するか・既定の日（空なら今日）
  targets?: RegistrationTargets                   // 自分のみ・複数人の保存先（無い画面では、担当の欄に出さない）
  template?: Rec, draft?: Rec     // お気に入り・下書きから
  editOf?: Rec, editEvent?: Rec, editTaskOf?: Rec, editOwn?: Rec   // 直す元（繰り返しとその日のチェック表・予定・タスクと進行中・自分のみ）
  startAt?: PanelKey                              // 初めに開く欄
  planId?: string                                 // この予定に関係する業務として足す
}>(), { startKind: undefined, date: '', targets: () => ({}), template: undefined, draft: undefined, editOf: undefined, editEvent: undefined, editTaskOf: undefined, editOwn: undefined, startAt: 'day', planId: '' })
const emit = defineEmits<{ close: [], added: [a: { kind: string, name: string, edited?: boolean }], keep: [draft: object] }>()
// 受け取った中身を型に絞る（形の合わないものは無いものとして扱う）
const editOf = asChecklist(props.editOf), editEvent = asTask(props.editEvent), editTaskOf = asTask(props.editTaskOf), editOwn = asOwn(props.editOwn)
const editing = !!(editOf || editEvent || editTaskOf || editOwn), locked = !!editOwn?.locked

const today = localDateKey(), tomorrow = dayPlus(today, 1), nextWeek = dayPlus(today, 7)
const { f, snap } = createTaskForm({
  date: props.date, kind: props.startKind, template: asTemplate(props.template), draft: asDraft(props.draft),
  editOf, editEvent, editTaskOf, editOwn,
}, computed(() => staffNames.value), isMeId, today)
const { kind, name, note, day, deadline, repeat, weekdays, monthDays, who, ids, files, notifyDone, adminsOnly, carryOver, onlyDate, fromDate } = f
let clean = snap

// 種類が中身から決まる登録か。自分のみの一覧から足すとき・予定に関係する業務では変えない
const free = !editing && !props.planId && props.startKind !== 'own'
const info = computed(() => kindInfo(free && kind.value !== 'event' && kind.value !== 'progress' ? 'task' : kind.value))
const heading = computed(() => `${info.value.label}を${editing ? '編集' : '追加'}`)
const md = (d: string) => (d === today ? '今日' : d === tomorrow ? '明日' : `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`)
const near = [{ label: '今日', day: today }, { label: '明日', day: tomorrow }]
const { ruleText, setRepeat, toggleWeekday, repeatDays, repeatLabel } = useTaskRepeat(f, today)
const me = computed(() => staffNames.value.find(p => isMeId(p.id))?.id)
const { pickRule, pickWho, pickPeople, pickOwn } = useTaskTurn({ f, today, setRepeat, mine: () => (me.value ? `p:${me.value}` : '') })
const many = computed(() => free && kind.value !== 'event' && kind.value !== 'progress' && !!props.targets.group && staffNames.value.length > 1 && (repeat.value === 'none' || !!props.targets.groupRepeat))
const whoName = computed(() => staffNames.value.find(p => `p:${p.id}` === who.value)?.name || (editTaskOf ?? editOf)?.assigneeName || '（名前なし）')
const oneDay = !!editOf && editOf.repeat === 'none'   // その日の1回きりのチェック表を直している
const { meaning, own: extra, more, slots, tiles, why } = useTaskOptions({ f, today, editing, locked, oneDay, free,
  endable: !editOf || isAdmin.value || isMeId(editOf.createdById), steps: !editTaskOf && !props.planId, scope: routineOptions.value && !!editOf && editOf.repeat !== 'none' && !editOf.paused,
  groupRepeat: () => !!props.targets.groupRepeat, repeatLabel: () => repeatLabel.value, dayLabel: md, whoName: () => whoName.value })
const { hints, got, settle, undo } = useNameHints({ f, today, auto: !editing && !props.template && !props.draft && !props.date, setRepeat, meaning: () => meaning.value, canTime: () => extra.value, canRepeat: () => !props.planId && (kind.value === 'task' || kind.value === 'own' || (kind.value === 'group' && !!props.targets.groupRepeat)) })

// 終わる日に選べる最初の日。繰り返しは始める日と同じでもよい（1日だけなら期間にしない）
const endMin = computed(() => { const from = day.value || today; return repeat.value !== 'none' ? (from > today ? from : today) : dayPlus(from, 1) })
// 日付を変えたら、それより前になった終わる日は外す。日付を未定にしたら、終わる日と時刻も外す
watch(day, d => {
  if (deadline.value && deadline.value < endMin.value) deadline.value = ''
  if (!d) deadline.value = f.time.value = f.endTime.value = ''
})

// ── 下の帯で選んだ1つの中身を、上に出す ──
const open = ref<PanelKey>(props.startAt), slot = ref<SlotKey | ''>(kind.value === 'repeat' ? 'rule' : ''), panel = ref<HTMLElement | null>(null)
const dock = computed(() => tiles.value.map(t => ({ ...t, pressed: shown.value === t.k, run: t.off ? undefined : () => show(t.k) })))
const shown = computed(() => (tiles.value.find(t => t.k === open.value && !t.off) ?? tiles.value.find(t => !t.off))?.k)
const part = computed(() => slots.value.find(x => x.k === slot.value && !x.off) ?? slots.value[0])
watch(kind, k => { if (k === 'repeat') slot.value = 'rule' })   // 名前の言葉から繰り返しになったときも、決まった中身を見せる
async function show(k: PanelKey) {
  open.value = k
  await nextTick()
  panel.value?.parentElement?.scrollTo?.({ top: 0 })
  if (k === 'memo') panel.value?.querySelector('textarea')?.focus()
}
const RULES = [['none', 'しない'], ['daily', '毎日'], ['weekly', '毎週'], ['monthly', '毎月']] as const
const rules = editOf ? RULES.slice(1) : RULES
/** 名前の上の1行。名前の言葉から入れた中身か候補、無ければひとこと（場所はいつも取っておく） */
const tip = computed(() => (locked ? '一度済ませたので、日付と繰り返しは変えられません' : kind.value !== 'repeat' && !day.value ? 'ホームの「いつか」に入ります' : editing ? '' : info.value.hint))

const was = editTaskOf || editOf ? { who: who.value, name: whoName.value } : undefined   // 直す前の担当

// ── 種類を変える（登録のときだけ。業務名などは残る）──
const nameEl = ref<HTMLInputElement | null>(null), choosing = ref(false)
function rekind(k: string) {
  const was = formKey(f) === clean
  if (info.value.k !== k) { setKind(f, asKind(k) ?? 'task', today); open.value = 'day'; slot.value = '' }
  if (was) clean = formKey(f)
  choosing.value = false
  nameEl.value?.focus()
}
onMounted(() => { if (!editing) nameEl.value?.focus(); else if (props.startAt !== 'day') void show(props.startAt) })
function useHint(use: () => void, e: MouseEvent) { use(); if (!e.detail) nameEl.value?.focus() }   // キーボードで押したら、消えるボタンから名前へ戻す

// ── 登録・保存・閉じる ──
const list = ref<InstanceType<typeof WorkItemsPick> | null>(null)
const { err, busy, saved, canSubmit, submit } = useTaskSubmit({
  f, today, whoName, blocked: computed(() => !!why.value), repeatDays, ruleText, targets: () => props.targets,
  editOf, editEvent, editTaskOf, editOwn, planId: props.planId, added: a => { forget(); emit('added', a) }, close: () => emit('close'),
})
function send() { settle(); list.value?.flush(); void submit() }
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
  <FormPage :icon="info.icon" :title="heading" :ok="ok" :cancel="saved ? '閉じる' : 'キャンセル'" :disabled="!saved && !canSubmit" :busy="busy" :err="err" :locked="!!saved" @close="tryClose" @submit="send">
    <template v-if="!editing && !planId && !saved" #head><button type="button" @click="choosing = true">種類を変える</button></template>
    <template #top>
      <div :class="['nm', { got }]"><label for="wf-name">{{ kind === 'event' ? '予定の名前' : '業務名' }}</label>
        <!-- mousedown を止めて、打っている途中のキーボードを閉じない -->
        <div role="status" class="hints"><template v-if="got"><span>{{ got.text }}</span><button type="button" @mousedown.prevent @click="useHint(undo, $event)">元に戻す</button><button v-if="got.other" type="button" @mousedown.prevent @click="got.other.use">{{ got.other.text }}</button></template><template v-else-if="!editing && hints.length"><button v-for="x in hints" :key="x.text" type="button" @mousedown.prevent @click="useHint(x.use, $event)">{{ x.text }}</button></template><small v-else>{{ tip }}</small></div>
      </div>
      <input id="wf-name" ref="nameEl" v-model="name" type="text" class="wf-t" :maxlength="TASK_TEXT_MAX" :placeholder="`例 ${kind === 'event' ? '保健所の立ち入り' : '備品を発注する'}`" autocomplete="off" enterkeyhint="done" @blur="settle" />
    </template>

    <div v-if="shown" ref="panel" class="pn" :data-panel="shown">
      <template v-if="shown === 'day'">
        <div v-if="slots.length > 1" class="slots" role="group" aria-label="決めるもの">
          <button v-for="x in slots" :key="x.k" type="button" :data-slot="x.k" :disabled="x.off" :aria-pressed="part?.k === x.k" @click="slot = x.k"><span>{{ x.label }}</span><b>{{ x.off ? '' : x.value }}</b></button>
        </div>
        <DayPane v-if="part?.k === 'day'" key="day" v-model="day" :today="today" :label="part.label" :quick="near" :none="kind === 'task' && !editOf && !planId ? '未定' : undefined" :min="kind === 'event' ? '' : today" />
        <DayPane v-else-if="part?.k === 'end'" key="end" v-model="deadline" :today="today" :label="part.label" :quick="kind !== 'repeat' && nextWeek >= endMin ? [{ label: '1週間後', day: nextWeek }] : []" :none="kind === 'progress' ? '未定' : 'なし'" :min="endMin" />
        <template v-else-if="part?.k === 'rule'">
          <div :class="['wf-sg', { n4: rules.length === 4 }]" role="group" aria-label="繰り返し"><button v-for="x in rules" :key="x[0]" type="button" :aria-pressed="repeat === x[0]" @click="editing || !free ? setRepeat(x[0]) : pickRule(x[0])">{{ x[1] }}</button></div>
          <div v-if="repeat === 'weekly'" class="wf-sg n7" role="group" aria-label="曜日"><button v-for="(w, i) in WEEK" :key="w" type="button" :aria-pressed="weekdays.includes(i)" @click="toggleWeekday(i)">{{ w }}</button></div>
          <MonthPicker v-if="repeat === 'monthly'" v-model="monthDays" :start="day || today" />
        </template>
        <RoutineScope v-else-if="part?.k === 'scope' && editOf" :id="editOf.id" v-model="onlyDate" v-model:from="fromDate" :start="editOf.startDate" :end="editOf.endDate || ''" />
      </template>
      <QuickTime v-else-if="shown === 'time'" :form="f" :meaning="kind !== 'event' && meaning" :single="oneDay || (kind === 'own' && !ownMore)" />
      <WhoPick
        v-else-if="shown === 'who'" :who="who" :none="repeat === 'none' && !oneDay" :was="was" :many="many" :ids="ids" :hide="free && kind !== 'progress' && !!targets.personal" :own="kind === 'own'"
        @who="v => (free && kind !== 'progress' ? pickWho(v) : (who = v))" @people="pickPeople" @own="pickOwn"
      />
      <WorkItemsPick v-else-if="shown === 'list'" ref="list" :form="f" />
      <label v-else-if="shown === 'memo'">メモ<textarea v-model="note" rows="6" :maxlength="TASK_NOTE_MAX"></textarea></label>
      <template v-else>
        <label v-if="more.notify" class="wf-tg"><span>完了したら通知を受け取る<small v-if="notifyDone && !pushSubscribed">この端末の通知はオフです。設定でオンにしてください</small></span><input v-model="notifyDone" type="checkbox" /></label>
        <label v-if="more.admins" class="wf-tg">管理者だけに見せる<input v-model="adminsOnly" type="checkbox" /></label>
        <label v-if="more.carry" class="wf-tg"><span>できなかった分を持ち越す<small>オフなら未実施として残します</small></span><input v-model="carryOver" type="checkbox" /></label>
        <TaskFilePick v-if="more.files" v-model="files" />
      </template>
    </div>

    <template #msg><p v-if="why" class="wf-why">{{ why }}</p></template>
    <template #dock><WorkTiles :tiles="dock" label="設定" /></template>
  </FormPage>
  <WorkKinds v-if="choosing" title="種類を変える" :choices="ENTRIES" back="戻る" @close="choosing = false" @pick="rekind" />
</template>

<style scoped>
/* 候補が出ても消えても、下は動かさない */
.nm { display: flex; align-items: center; gap: 12px; min-width: 0; }
.nm label { flex: none; }
.hints { flex: 1; display: flex; align-items: center; gap: 6px; min-width: 0; height: 46px; padding: 0 2px; overflow-x: auto; scrollbar-width: none; }
.hints button { flex: none; min-height: 42px; padding: 0 12px; border: 0; border-radius: 99px; background: none; box-shadow: inset 0 0 0 1.5px var(--accent); color: var(--icon); font-size: 14px; font-weight: 700; white-space: nowrap; }
/* 入れた中身と「元に戻す」が狭い画面でも収まるよう、欄の名前は読み上げだけにする */
.got label { position: absolute; width: 1px; height: 1px; overflow: hidden; clip-path: inset(50%); white-space: nowrap; }
.hints span { flex: none; font-size: 15px; font-weight: 700; color: var(--icon); white-space: nowrap; }
.hints small { font-size: 13px; line-height: 1.35; color: #3f5a62; }
.pn { flex: 1 0 auto; display: flex; flex-direction: column; gap: 10px; }
.slots { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 6px; border-bottom: 1px solid #b3c5cc; }
.slots button { display: grid; align-content: center; min-width: 0; min-height: 50px; padding: 4px 2px; border: 0; border-bottom: 3px solid transparent; background: none; line-height: 1.3; text-align: left; }
.slots span { font-size: 13px; font-weight: 600; color: #3f5a62; }
.slots b { min-height: 1.3em; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 15px; }
.slots [aria-pressed=true] { border-bottom-color: #24458c; }
.slots button:disabled { opacity: .5; cursor: default; }
</style>
