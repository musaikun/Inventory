<script setup lang="ts">
import QuickTask from './QuickTask.vue'
import TaskRegistrationMonth from './TaskRegistrationMonth.vue'
import type {RegistrationTargets} from '../composables/quickRegistration.js'
import MonthPicker from './MonthPicker.vue'
/**
 * 業務を追加する、ただ1つの入口（User決定 2026-11-07・キャンバス「業務の追加」①。2026-11-05 の「まず種類を選ぶ」を置き換えた）。
 * 種類は選ばない。入れた中身で決まり、上に出す:
 *   日付なし → いつか ／ 今日 → 本日 ／ 先の日 → 予定 ／ 締め切りあり → 「m/dまで」（進行中・始める日から毎日。日付なしで締め切りだけなら今日から・User決定 2026-11-07）／ 繰り返しあり → 繰り返し
 *   締め切り「未定」→ 進行中（締め切りなし）。機械の修理など、いつ終わるか分からないものの経過を残す（User 2026-11-18）
 * 欄は行で並べ、押すとその場で開く（日付・締め切りは月のカレンダー、繰り返しはつながった切り替え、担当・チェック表は一覧）。説明の文は置かない。
 * チェック表（項目のひな形）は別の入口で作り、ここでは選んで付けるだけ。付けると:
 *   本日・予定 → その日の1回きりのチェック表 ／ 繰り返し → 毎回その項目 ／ 締め切り・いつか → 子タスク
 */
import { useEscapeKey, useLayerWhile } from '../composables/useEscapeKey.js'
import { askConfirm } from '../composables/askConfirm.js'
import LineIcon from './LineIcon.vue'
import RoutineScope from './RoutineScope.vue'
import QuickTime from './QuickTime.vue'
import { taskOptions, routineOptions } from '../composables/taskFeatures.js'
import { timeWords } from '../../../shared/taskTime.js'
import { computed, ref, watch, onUnmounted } from 'vue'
import { canEditTask, canRemoveTask, TASK_TEXT_MAX, TASK_NOTE_MAX } from '../composables/useTasks.js'
import { newItemId, canEditChecklist, CL_ITEM_MAX, CL_ITEMS_MAX } from '../composables/useChecklists.js'
import { checklistTemplates } from '../composables/useTemplates.js'
import { staffNames, isAdmin } from '../composables/useAuth.js'
import { isMeId } from '../composables/useDeviceId.js'
import { localDateKey } from '../utils/localDate.js'
import { useListDragReorder } from '../composables/useListDragReorder.js'
import { createTaskForm, setItems, formKey, draftOf, type TextItem, type FormItem } from '../composables/taskFormState'
import { asTemplate, asChecklistRef, asChecklist, asTask, asDraft } from '../composables/taskFormInput'
import { useTaskCalendar } from '../composables/useTaskCalendar'
import { useTaskRepeat, WEEK } from '../composables/useTaskRepeat'
import { saveDraft, clearDraft } from '../composables/workDraft'
import { useTaskSubmit } from '../composables/useTaskSubmit'

const props = withDefaults(defineProps<{
  date?: string                       // 既定の日（空なら今日）
  allowDraft?: boolean
  quick?:boolean
  destinations?:RegistrationTargets
  startKind?: string                  // 'someday' | 'progress' | 'task'（開いたときの形）
  template?: Record<string, unknown> | null    // ★ お気に入りから開く
  checklist?: Record<string, unknown> | null   // チェック表（ひな形）を付けて開く
  presetTime?: string                 // 予定ボードのマスから（始まりの時刻）
  presetWho?: string                  // 予定ボードのマスから（'all' | 'p:<id>'）
  draft?: Record<string, unknown> | null       // チェック表を作りに行く前に打っていた中身（戻ってきたら入れ直す）
  editOf?: Record<string, unknown> | null      // 定期（チェック表）を直す。作るのと同じ画面で直す（User決定 2026-11-11）
  editEvent?: Record<string, unknown> | null   // イベントを直す
  planId?: string                              // この予定に関係する業務として足す（UX-001）
  editTaskOf?: Record<string, unknown> | null  // 登録したやることを直す（期限・日付・時刻・担当など・User決定 2026-11-11）
}>(), { destinations: undefined, date: '', startKind: '', template: null, checklist: null, presetTime: '', presetWho: '', draft: null, editOf: null, editEvent: null, planId: '', editTaskOf: null })
const emit = defineEmits(['close', 'added', 'templates','keep'])
// 受け取った中身を型に絞る（形の合わないものは無いものとして扱う）
const editOfIn = asChecklist(props.editOf), editEventIn = asTask(props.editEvent), editTaskIn = asTask(props.editTaskOf)
const editing = !!editOfIn, ownRoutine = editing && canEditChecklist({ ...editOfIn })   // 止める・消すは作った人と管理者
// イベント（やることではない出来事。過去の日にも入れられる・済みの印なし・User決定 2026-11-11）
const evEditable = !editEventIn || canEditTask(editEventIn)
const taskEdit = !!editTaskIn

const today = localDateKey()
const _md = (k: string) => { const d = new Date(k + 'T00:00:00'); return `${d.getMonth() + 1}/${d.getDate()}（${WEEK[d.getDay()]}）` }
const _dayLabel = (k: string) => (k === today ? '今日' : k === localDateKey(new Date(Date.now() + 86400_000)) ? '明日' : _md(k))

const people = computed(() => staffNames.value)
const hasStaff = computed(() => people.value.some(p => !p.owner))
// 中身と、開いたときに入れる値（お気に入り・直す・預けた中身）は taskFormState.ts
const { f, snap: _snap } = createTaskForm({
  quick: props.quick, date: props.date, startKind: props.startKind, presetTime: props.presetTime, presetWho: props.presetWho,
  template: asTemplate(props.template), checklist: asChecklistRef(props.checklist), draft: asDraft(props.draft),
  editOf: editOfIn, editEvent: editEventIn, editTaskOf: editTaskIn,
}, people, hasStaff, isMeId, today)
const { isEventMode, name, note, day, time, endTime, times, deadline, tbd, isProg, repeat, weekdays, monthDays, who, items, itemsName, adminsOnly, open, timeMode, notifyDone, files, carryOver, onlyDate, fromDate } = f

// ── 閉じる前の確認（入力中なら。外を触っただけで消えないように・User 2026-11-08）──
/** チェック表の編集へ（打った中身を親に預ける） */
function toTemplates() { emit('templates', draftOf(f)) }
if(props.quick && !name.value.trim() && itemsName.value) name.value=itemsName.value
const quickRef=ref<InstanceType<typeof QuickTask>|null>(null)
async function tryClose() {
  if(busy.value||quickRef.value?.sending) return
  if(quickRef.value?.made==='') return emit('close')   // 送り先が分からず、画面で案内した
  if(saved.value||quickRef.value?.made){
    if(await askConfirm({title:'添付を送らずに閉じますか？',body:'業務は登録されています。添付は業務の詳細から追加できます。',ok:'閉じる',cancel:'続ける'})) { forget(); emit('close') }
    return
  }
  if ((formKey(f) !== _snap || quickRef.value?.dirty) && !await askConfirm({ title: isEdit ? '変更を保存せずに閉じますか？' : '入力中の業務を捨てて閉じますか？', ok: '捨てて閉じる', cancel: '続ける', danger: true })) return
  forget()
  emit('close')
}

// ── 種類（入れた中身で決まる）──
const kind = computed(() => {
  if (isEventMode.value) return { k: 'event', label: '予定' }
  if (repeat.value !== 'none') return { k: 'repeat', label: '繰り返し' }
  if (deadline.value) return { k: 'progress', label: `${_md(deadline.value).replace(/（.）/, '')}まで` }
  if (tbd.value) return { k: 'progress', label: '締め切り未定' }
  if (!day.value) return { k: 'someday', label: '日付なし' }
  if (day.value === today) return { k: 'today', label: '本日' }
  return { k: 'plan', label: '予定' }
})

// 見出し（モック docs/mocks/ux-01-home.html の言葉。登録は「キャンセル／登録」、編集は「閉じる／保存」）
const isEdit = editing || !!props.editEvent || taskEdit
const heading = computed(() => (props.editEvent ? '予定編集' : isEdit ? 'タスク編集' : isEventMode.value ? '予定を登録' : '業務を追加'))
/** タスク／予定の切り替え */
function growMemo(e: Event) {
  const el = e.target
  if (!(el instanceof HTMLElement)) return
  el.style.height = 'auto'
  el.style.height = `${el.scrollHeight}px`
}
function setMode(ev: boolean) {
  isEventMode.value = ev
  tbd.value = false
  if (ev) { deadline.value = ''; repeat.value = 'none'; adminsOnly.value = false; if (!day.value) day.value = today }
  else { deadline.value = ''; if (day.value && day.value < today) day.value = today }   // やることは過去に入れない
  open.value = ''
}

// ── 月のカレンダー（日付・締め切り）──
const { calYm, openCal, stepCal, calSwipe, calCells, pickDay } = useTaskCalendar(f, today)
function toggleRow(id: string) {
  open.value = open.value === id ? '' : id
  if (id === 'day' || id === 'deadline') openCal(id)
}
function clearDay() { day.value = ''; repeat.value = 'none'; time.value = ''; endTime.value = ''; open.value = '' }   // 締め切りは残す（締め切りだけの進行中）
function clearDeadline() { deadline.value = ''; tbd.value = false; open.value = '' }
function setTbd() { deadline.value = ''; tbd.value = true; open.value = '' }
// 進行中のものを直すときは「外す」を出さない（進行中のやめ方は、経過の画面の「済み」）
const canClearDeadline = computed(() => isProg.value && !(taskEdit && editTaskIn?.progress))

// ── 繰り返し・定期の時刻 ──
const { setRepeat, toggleWeekday, repeatDays, repeatOk, repeatLabel } = useTaskRepeat(f, today)
// 項目: その場で書き直す・消す・足す（空にすると消える）
const itemDraft = ref('')
function addItemText() {
  const t = itemDraft.value.trim()
  if (!t || items.value.length >= CL_ITEMS_MAX) return
  items.value = [...items.value, { id: newItemId(), text: t.slice(0, CL_ITEM_MAX) }]; itemDraft.value = ''
}
function fixItem(i: number) { if (!items.value[i]?.text.trim()) items.value.splice(i, 1) }
function removeItem(i: number) { items.value.splice(i, 1); if (!items.value.length) itemsName.value = '' }
// メモはやることだけ（定期・チェック表のついた日のものには残らないので出さない）
const showNote = computed(() => isEventMode.value || taskEdit || !editing && repeat.value === 'none' && !(items.value.length && day.value && !isProg.value))

// 時刻の意味・完了の通知・添付を持てるのは、業務1件として保存するときだけ（イベント・定期・チェック表の日は持たない）
const single = computed(() => !isEventMode.value && !editing && repeat.value === 'none' && !(items.value.length && day.value && !isProg.value))
const optionsOk = computed(() => taskOptions.value && single.value)
const notifyOk = computed(() => optionsOk.value && hasStaff.value && (!editTaskIn || isMeId(editTaskIn.createdById ?? '')))
const timeText = computed(() => timeWords(time.value, endTime.value, isEventMode.value || !taskOptions.value ? null : optionsOk.value || timeMode.value === 'from' ? timeMode.value : null))

// ── 行 ──
// 人のほかに選べるもの。編集は登録で付けられる3つすべて（いまの担当を違う名前で出さない）、ルーティンは「誰でも」、
// カレンダーからの新しい登録は「全員」だけ（User決定 2026-10-28）。お気に入り・下書きから入った値は出す
const WHO_KINDS = [{ v: 'anyone', label: '誰でも', sub: 'だれか1人が済ませる' }, { v: 'all', label: '全員', sub: 'それぞれが済ませる' }, { v: 'none', label: '未定', sub: 'あとで決める' }]
const whoKinds = computed(() => WHO_KINDS.filter(x => taskEdit || x.v === who.value || x.v === (editing ? 'anyone' : 'all')))
const whoKind = computed(() => WHO_KINDS.find(x => x.v === who.value))
const whoName = computed(() => {
  if (!who.value.startsWith('p:')) return whoKind.value?.label ?? '全員'
  const id = who.value.slice(2), was = editTaskIn ?? editOfIn
  return people.value.find(p => p.id === id)?.name || (was?.assigneeId === id ? was.assigneeName : '') || '（名前なし）'
})
type SheetRow = { id: string, icon: string, label: string, value: string, set: boolean }
const _eventRows = (): SheetRow[] => [
  { id: 'day', icon: 'date', label: '開始日', value: _dayLabel(day.value || today), set: true },
  // 期間: 終わりの日（締め切りの欄を使う。何日も続くイベント・User決定 2026-11-11）
  { id: 'deadline', icon: 'date', label: '終了日', value: deadline.value ? _dayLabel(deadline.value) : 'なし（1日だけ）', set: !!deadline.value },
  { id: 'time', icon: 'timer', label: '時刻', value: time.value ? `${time.value}${endTime.value ? `〜${endTime.value}` : ''}` : 'なし', set: !!time.value },
]
function _timeRow(): SheetRow[] {
  if (!day.value) return []
  return [{ id: 'time', icon: 'timer', label: '時刻', ...(repeat.value !== 'none'
    ? { value: times.value.length ? times.value.join('・') : 'なし', set: times.value.length > 0 }
    : { value: timeText.value || 'なし', set: !!time.value }) }]
}
function _deadlineRow(): SheetRow[] {
  if (repeat.value !== 'none' || editing) return []
  return [{ id: 'deadline', icon: 'hourglass', label: '締め切り', value: deadline.value ? _dayLabel(deadline.value) : tbd.value ? '未定' : 'なし', set: isProg.value }]
}
function _repeatRow(): SheetRow[] {
  if (!day.value || isProg.value || taskEdit || props.planId) return []
  return [{ id: 'repeat', icon: 'repeat', label: '繰り返し', value: repeatLabel.value + (repeat.value !== 'none' && carryOver.value ? '・持ち越す' : ''), set: repeat.value !== 'none' }]
}
function _listRow(): SheetRow[] {
  if (taskEdit || props.planId) return []
  return [{ id: 'list', icon: 'clipboard', label: 'チェック表', value: itemsName.value || (items.value.length ? `${items.value.length}項目` : 'なし'), set: items.value.length > 0 }]
}
function _visRow(): SheetRow[] {
  if (editing || !(hasStaff.value || adminsOnly.value || !people.value.length) || !isAdmin.value || repeat.value !== 'none') return []
  if (items.value.length && day.value && !isProg.value) return []
  return [{ id: 'vis', icon: 'eye', label: '見せる人', value: adminsOnly.value ? '管理者だけ' : '全員', set: adminsOnly.value }]
}
const rows = computed((): SheetRow[] => isEventMode.value ? _eventRows() : [
  { id: 'day', icon: 'date', label: '日付', value: day.value ? _dayLabel(day.value) : 'なし', set: !!day.value },
  ..._timeRow(), ..._deadlineRow(), ..._repeatRow(),
  ...(hasStaff.value ? [{ id: 'who', icon: 'user', label: '担当', value: whoName.value, set: true }] : []),
  ..._listRow(), ..._visRow(),
])
const modalTitle = computed(() => rows.value.find(r => r.id === open.value)?.label || '')
function pickWho(v: string) { who.value = v; open.value = '' }
// 付けたチェック表の項目を、この業務の中だけで並べ替える（⋮⋮ を長押し・上下キー。ひな形は変えない・User 2026-11-08）
const itemsEl = ref<HTMLElement | null>(null)
function setItemsEl(el: unknown) { itemsEl.value = el instanceof HTMLElement ? el : null }
const itemDrag = useListDragReorder({
  listEl: itemsEl,
  rowSelector: '.ta-it',
  keyAttr: 'id',
  currentOrder: () => items.value.map(x => x.id),
  commitOrder: ids => {
    const by = new Map(items.value.map(x => [x.id, x]))
    items.value = ids.map(id => by.get(id)).filter((x): x is FormItem => !!x)
  },
})
function onItemDown(e: PointerEvent) { if (e.target instanceof Element && e.target.closest('.ta-handle')) itemDrag.onDown(e) }
function blurTarget(e: Event) { if (e.target instanceof HTMLElement) e.target.blur() }
onUnmounted(() => itemDrag.cleanup())
function pickList(t: { name: string; data?: { items?: TextItem[] } } | null) { if (t) setItems(f, t.data?.items, t.name); else setItems(f, [], ''); if(props.quick && t && !name.value.trim()) name.value=t.name; open.value = '' }

// ── 足す・直す・消す・お休み ──
const { err, busy, saved, canSubmit, submit, removeEvent, togglePause, removeEdit } = useTaskSubmit({
  f, today, kind, whoName, hasStaff, repeatOk, repeatDays,
  editOf: editOfIn, editEvent: editEventIn, editTaskOf: editTaskIn, evEditable, planId: props.planId,
  added: a => { forget(); emit('added', a) }, close: () => emit('close'),
})

// 新しく足すときは、打つたびに端末へ置く（落ちても続きから）。自分のみ・全員完了は置かない（戻したときに共有の業務になってしまうため）。
// 白紙で開いただけでは、前の下書きに触らない
const autosave = !editing && !editEventIn && !taskEdit && !props.planId
let wrote = false
function forget() { if (wrote) clearDraft('auto'); wrote = false }
if (autosave) watch(() => [formKey(f), who.value, quickRef.value?.target], () => {
  if (saved.value) return
  if (name.value.trim() && formKey(f) !== _snap && !quickRef.value?.target) { saveDraft('auto', draftOf(f), isEventMode.value); wrote = true }
  else forget()
}, { immediate: true })

function clearSetting(id:string){
  if(id==='time'){time.value=endTime.value='';times.value=[]}
  if(id==='repeat'){setRepeat('none');carryOver.value=false}
  if(id==='note') note.value=''
  if(id==='vis') adminsOnly.value=false
  if(id==='deadline') clearDeadline()
  if(id==='list') pickList(null)
  if(id==='notify') notifyDone.value=false
  if(id==='files') files.value=[]
}
function chooseDate(key:string){
  if(key<today||open.value==='deadline'&&key<=(day.value||today)) return
  pickDay({key})
}
const nextDay=computed(()=>{
  const d=new Date((day.value||today)+'T12:00:00')
  d.setDate(d.getDate()+1)
  return localDateKey(d)
})
useEscapeKey(() => tryClose())
useLayerWhile(() => open.value, () => { open.value = '' })
</script>

<template>
  <Teleport to="body">
    <div class="ta-bg pt-fade" @click.self="tryClose">
      <form class="ta pt-sheet" :class="{quick}" role="dialog" :aria-label="heading" @submit.prevent="quick ? quickRef?.submit() : submit()">
        <QuickTask v-if="quick" ref="quickRef" :form="f" :today="today" :kind="kind.label"
          :targets="destinations" :rows="rows" :show-note="showNote" :single="single" :notify-ok="notifyOk" :saved="!!saved" :busy="busy" :can-submit="canSubmit"
          @date="chooseDate" @cancel="tryClose" @open="toggleRow" @clear="clearSetting" @keep="req=>emit('keep',req)" @submit="submit" @sent="emit('added', { kind: '', name: name.trim() })" @close="forget(); emit('close')">
          <p v-if="err" class="ta-err" role="alert">{{ err }}</p>
          <template #checklist>
            <details v-if="items.length">
              <summary>{{ itemsName || 'チェック表' }}（{{ items.length }}項目）</summary>
            <ul v-if="items.length" :ref="setItemsEl" class="ta-items"
              @pointerdown="onItemDown" @pointermove="itemDrag.onMove" @pointerup="itemDrag.onUp"
              @pointercancel="itemDrag.onUp" @lostpointercapture="itemDrag.onUp" @touchmove="itemDrag.onTouchMove">
              <li v-for="(it, i) in items" :key="it.id" :data-id="it.id" :class="['ta-it', { many: items.length > 1 }]">
                <button v-if="items.length > 1" type="button" class="ta-handle" :aria-label="`${it.text} を運ぶ。現在 ${i + 1} 番目。上下矢印キーで移動`" @keydown="itemDrag.onKeydown($event, it.id)"><LineIcon name="grip" /></button>
                <input v-model="it.text" type="text" class="ta-it-in" :maxlength="CL_ITEM_MAX" :aria-label="`項目${i + 1}`" @blur="fixItem(i)" @keydown.enter.prevent="blurTarget" />
                <button type="button" class="ta-it-x" :aria-label="`${it.text}を消す`" @click="removeItem(i)"><LineIcon name="close" /></button>
              </li>
            </ul>
            <div v-if="(items.length || editing)" class="ta-it-add">
              <input v-model="itemDraft" type="text" :maxlength="CL_ITEM_MAX" aria-label="項目を足す" placeholder="＋ 項目を足す" @keydown.enter.prevent="addItemText" />
              <button v-if="itemDraft.trim()" type="button" class="ta-it-go" @click="addItemText">足す</button>
            </div>
            </details>
          </template>
        </QuickTask>
        <template v-else>
        <div class="ta-h">
          <button type="button" class="ta-x" @click="tryClose">{{ isEdit ? '閉じる' : 'キャンセル' }}</button>
          <span class="ta-mid"><b v-if="isEdit">{{ heading }}</b><span v-if="!editEvent" :key="kind.label" :class="['ta-kind', kind.k]" data-test="kind">{{ kind.label }}</span></span>
          <button v-if="allowDraft && !editing && !taskEdit && !editEvent && name.trim()" class="ta-x" type="button" @click="emit('keep',{draft:draftOf(f),event:isEventMode})">一時保存</button>
          <button type="submit" class="ta-go" :disabled="!canSubmit">{{ isEdit ? '保存' : '登録' }}</button>
        </div>
        <div v-if="!editing && !editEvent && !taskEdit && !planId" class="ta-seg ta-mode" role="radiogroup" aria-label="タスク・予定">
          <button type="button" role="radio" :aria-checked="!isEventMode" :class="{ on: !isEventMode }" @click="setMode(false)">タスク</button>
          <button type="button" role="radio" :aria-checked="isEventMode" :class="{ on: isEventMode }" @click="setMode(true)">予定</button>
        </div>

        <div class="ta-card">
          <input v-model="name" type="text" class="ta-name" :maxlength="TASK_TEXT_MAX" aria-label="名称" placeholder="名称" />
          <template v-if="showNote">
            <i class="ta-hr"></i>
            <!-- メモは改行できる。長くなったら欄の中で折り返して伸び、上限からは中でスクロール（User 2026-12-06） -->
            <textarea v-model="note" class="ta-memo" rows="2" :maxlength="TASK_NOTE_MAX" aria-label="メモ" placeholder="メモ" @input="growMemo"></textarea>
          </template>
        </div>

        <div class="ta-card">
          <template v-for="r in rows" :key="r.id">
            <QuickTime v-if="r.id === 'time'" class="ta-qt" :form="f" :meaning="optionsOk" />
            <button v-else type="button" class="ta-row" aria-haspopup="dialog" :data-row="r.id" @click="toggleRow(r.id)">
              <span class="ta-ic"><LineIcon :name="r.icon" size="20" tone /></span>
              <span class="ta-lb">{{ r.label }}</span>
              <span :class="['ta-v', { set: r.set }]">{{ r.value }}</span>
            </button>

            <ul v-if="r.id === 'list' && items.length" :ref="setItemsEl" class="ta-items"
              @pointerdown="onItemDown" @pointermove="itemDrag.onMove" @pointerup="itemDrag.onUp"
              @pointercancel="itemDrag.onUp" @lostpointercapture="itemDrag.onUp" @touchmove="itemDrag.onTouchMove">
              <li v-for="(it, i) in items" :key="it.id" :data-id="it.id" :class="['ta-it', { many: items.length > 1 }]">
                <button v-if="items.length > 1" type="button" class="ta-handle" :aria-label="`${it.text} を運ぶ。現在 ${i + 1} 番目。上下矢印キーで移動`" @keydown="itemDrag.onKeydown($event, it.id)"><LineIcon name="grip" /></button>
                <input v-model="it.text" type="text" class="ta-it-in" :maxlength="CL_ITEM_MAX" :aria-label="`項目${i + 1}`" @blur="fixItem(i)" @keydown.enter.prevent="blurTarget" />
                <button type="button" class="ta-it-x" :aria-label="`${it.text}を消す`" @click="removeItem(i)"><LineIcon name="close" /></button>
              </li>
            </ul>
            <div v-if="r.id === 'list' && (items.length || editing)" class="ta-it-add">
              <input v-model="itemDraft" type="text" :maxlength="CL_ITEM_MAX" aria-label="項目を足す" placeholder="＋ 項目を足す" @keydown.enter.prevent="addItemText" />
              <button v-if="itemDraft.trim()" type="button" class="ta-it-go" @click="addItemText">足す</button>
            </div>
          </template>
        </div>

        </template>
        <label v-if="!quick && notifyOk && taskEdit" class="ta-card ta-row"><span class="ta-lb">完了時に通知を受け取る</span><input v-model="notifyDone" type="checkbox" /></label>
        <!-- 行の中身はモーダルで選ぶ（一覧の中で開くと見づらい・User決定 2026-11-07） -->
        <div v-if="open" class="ta-mbg pt-fade" @click.self="open = ''">
          <section class="ta-modal pt-sheet" role="dialog" :aria-label="modalTitle">
            <div class="ta-mh"><b>{{ modalTitle }}</b><button type="button" class="ta-done" @click="open = ''">完了</button></div>
              <div v-if="quick && (open==='day'||open==='deadline')">
                <TaskRegistrationMonth :today="today" :selected="open==='day'?day:deadline" :min="open==='day'?today:nextDay" @pick="chooseDate" />
                <button v-if="open==='day' && day && who!=='private' && who!=='group'" type="button" class="ta-clear" @click="clearDay">日付なしにする</button>
                <button v-if="open==='deadline'" type="button" class="ta-clear" @click="setTbd">締め切り未定</button>
                <button v-if="open==='deadline' && isProg" type="button" class="ta-clear" @click="clearDeadline">締め切りを外す</button>
              </div>
              <div v-else-if="open === 'day' || open === 'deadline'" class="ta-cal">
                <div class="ta-cal-h"><b>{{ calYm.y }}年{{ calYm.m + 1 }}月</b><button type="button" aria-label="前の月" @click="stepCal(-1)"><LineIcon name="left" /></button><button type="button" aria-label="次の月" @click="stepCal(1)"><LineIcon name="right" /></button></div>
                <div class="ta-cal-g" @touchstart.passive="calSwipe.onTouchStart" @touchmove.passive="calSwipe.onTouchMove" @touchend.passive="calSwipe.onTouchEnd" @touchcancel.passive="calSwipe.onTouchCancel">
                  <span v-for="w in WEEK" :key="w" class="wd">{{ w }}</span>
                  <template v-for="c in calCells" :key="c.key">
                    <span v-if="!c.d"></span>
                    <button v-else type="button" :class="['d', { on: c.on, today: c.today }]" :disabled="c.off" :data-day="c.key" @click="pickDay(c)">{{ c.d }}</button>
                  </template>
                </div>
                <button v-if="open === 'day' && day && !editing && !isEventMode" type="button" class="ta-clear" @click="clearDay">日付なしにする</button>
                <button v-if="open === 'deadline' && !isEventMode && !tbd" type="button" class="ta-clear ta-tbd" @click="setTbd">未定にする<small>いつ終わるか分からない（修理など）</small></button>
                <button v-if="open === 'deadline' && (isEventMode ? deadline : canClearDeadline)" type="button" class="ta-clear" @click="clearDeadline">{{ isEventMode ? '終了日を外す（1日だけ）' : '締め切りを外す' }}</button>
              </div>

              <div v-if="open === 'repeat'" class="ta-sub">
                <div class="ta-seg" role="radiogroup" aria-label="繰り返し">
                  <button v-for="x in [['none', 'しない'], ['daily', '毎日'], ['weekly', '毎週'], ['monthly', '毎月']]" :key="x[0]" type="button" role="radio" :aria-checked="repeat === x[0]" :class="{ on: repeat === x[0] }" @click="setRepeat(x[0])">{{ x[1] }}</button>
                </div>
                <div v-if="repeat === 'weekly'" class="ta-seg">
                  <button v-for="(w, i) in WEEK" :key="w" type="button" :aria-pressed="weekdays.includes(i)" :class="{ on: weekdays.includes(i) }" @click="toggleWeekday(i)">{{ w }}</button>
                </div>
                <MonthPicker v-if="repeat === 'monthly'" v-model="monthDays" :start="day || today" />
                <button v-if="repeat === 'weekly'" type="button" @click="weekdays=weekdays.length===7?[]:[0,1,2,3,4,5,6]">{{ weekdays.length===7?'曜日をクリア':'全曜日を選択' }}</button>
                <label v-if="repeat !== 'none' && routineOptions" class="ta-carry"><input v-model="carryOver" type="checkbox" /><span>できなかった分を持ち越す<small>オフなら未実施として記録に残します。オンにした日の分から、済むまで期限超過に出します。</small></span></label>
              </div>

              <div v-if="open === 'who'" class="ta-list">
                <button v-for="x in whoKinds" :key="x.v" type="button" @click="pickWho(x.v)"><i class="av all" aria-hidden="true">{{ x.label.slice(0, 1) }}</i><span class="tl">{{ x.label }}<small v-if="taskEdit">{{ x.sub }}</small></span><b v-if="who === x.v"><LineIcon name="check" /></b></button>
                <button v-for="p in people" :key="p.id" type="button" @click="pickWho(`p:${p.id}`)"><i class="av">{{ (p.name || '?').slice(0, 1) }}</i><span>{{ p.name }}</span><b v-if="who === `p:${p.id}`"><LineIcon name="check" /></b></button>
              </div>

              <div v-if="open === 'list'" class="ta-list">
                <button type="button" @click="pickList(null)"><span>なし</span><b v-if="!itemsName"><LineIcon name="check" /></b></button>
                <button v-for="t in checklistTemplates" :key="t.id" type="button" @click="pickList(t)">
                  <span class="tl"><span>{{ t.name }}</span><small>{{ (t.data?.items ?? []).map(x => x.text).join('・') }}</small></span><b v-if="itemsName === t.name"><LineIcon name="check" /></b>
                </button>
                <button v-if="!editing" type="button" class="ta-manage" @click="toTemplates"><LineIcon name="pencil" size="17" tone /><span>チェック表の編集</span></button>
              </div>
              <div v-if="open === 'vis'" class="ta-sub">
                <div class="ta-seg" role="radiogroup" aria-label="見せる人">
                  <button type="button" role="radio" :aria-checked="!adminsOnly" :class="{ on: !adminsOnly }" @click="adminsOnly = false; open = ''">全員</button>
                  <button type="button" role="radio" :aria-checked="adminsOnly" :class="{ on: adminsOnly }" @click="adminsOnly = true; open = ''">管理者だけ</button>
                </div>
              </div>
          </section>
        </div>
        <p v-if="err && !quick" class="ta-err" role="alert">{{ err }}</p>
        <p v-if="editEvent && !evEditable" class="ta-edit-note">編集・削除できるのは、作った人とオーナーです</p>
        <button v-if="editEvent && canRemoveTask(editEvent)" type="button" class="ta-edit-b danger" @click="removeEvent">削除</button>
        <template v-if="editing">
          <RoutineScope v-if="routineOptions && editOfIn && editOfIn.repeat !== 'none' && !editOfIn.paused" :id="editOfIn.id" v-model="onlyDate" v-model:from="fromDate" :start="editOfIn.startDate" :end="editOfIn.endDate || ''" />
          <p v-if="!onlyDate && !fromDate" class="ta-edit-note">変更した内容は、まだ✓を付けていない日から使います</p>
          <div v-if="ownRoutine" class="ta-edit-row">
            <button type="button" class="ta-edit-b" :disabled="busy" @click="togglePause">{{ editOfIn?.paused ? '再開する' : '一時停止' }}</button>
            <button type="button" class="ta-edit-b danger" :disabled="busy" @click="removeEdit">削除</button>
          </div>
        </template>
      </form>
    </div>
  </Teleport>
</template>

<style scoped>
.ta-bg { position: fixed; inset: 0; z-index: 130; background: rgba(6,34,43,.45); display: flex; align-items: flex-end; justify-content: center; }
/* 高さは固定（やること・イベントを切り替えても動かない・User 2026-12-06）。中身が多ければ中でスクロール */
.ta { width: 100%; max-width: 600px; height: min(680px, 90dvh); overflow-y: auto; background: #f3f7f9; border-radius: 22px 22px 0 0;
  padding: 12px 14px calc(18px + env(safe-area-inset-bottom)); display: flex; flex-direction: column; gap: 12px; box-sizing: border-box; }
.ta > * { flex: none; }
.ta.quick{display:grid;grid-template-rows:auto minmax(0,1fr) auto;height:auto;max-height:88dvh;padding:0;gap:0;background:var(--surface,#fff);overflow:hidden}
.ta.quick .ta-modal{max-height:86dvh}
.ta-h { display: flex; align-items: center; min-height: 44px; }
.ta-x, .ta-go { flex: none; min-width: 64px; min-height: 44px; border: none; background: none; font: inherit; font-size: 15px; cursor: pointer; }
.ta-x { color: var(--text-muted); font-weight: 700; text-align: left; }
.ta-go { color: var(--primary, #2f3130); font-weight: 900; text-align: right; }
.ta-go:disabled { opacity: .4; cursor: default; }
.ta-mid { flex: 1; min-width: 0; display: flex; flex-wrap: wrap; align-items: center; justify-content: center; gap: 4px 8px; font-size: 15px; }
.ta-kind { display: inline-flex; align-items: center; height: 30px; padding: 0 14px; border-radius: 999px; font-size: 13.5px; font-weight: 900; animation: ta-pop .2s ease-out; }
.ta-kind { background: #eef2f3; color: #12303a; }   /* 種類で色を変えない（User 2026-12-06） */
@keyframes ta-pop { from { transform: scale(.85); opacity: 0; } to { transform: scale(1); opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .ta-kind { animation: none; } }
.ta-card { background: var(--surface, #fff); border-radius: 16px; overflow: hidden; }
.ta-name, .ta-memo { width: 100%; box-sizing: border-box; border: none; background: transparent; padding: 0 16px; font: inherit; color: var(--text); }
.ta-name { height: 54px; font-size: 17px; font-weight: 800; }
.ta-memo { display: block; min-height: 44px; max-height: 30dvh; padding: 12px 16px; font-size: 14px; line-height: 1.5; resize: none; overflow-y: auto; white-space: pre-wrap; overflow-wrap: anywhere; }
.ta-name:focus, .ta-memo:focus { outline: none; }
.ta-hr { display: block; height: 1px; background: #eef2f4; margin-left: 16px; }
.ta-row { width: 100%; display: flex; align-items: center; gap: 12px; min-height: 52px; padding: 0 16px; border: none; border-top: 1px solid #eef2f4; background: var(--surface, #fff); font: inherit; color: var(--text); cursor: pointer; text-align: left; }
.ta-card > .ta-row:first-child { border-top: none; }

.ta-ic { flex: none; width: 28px; height: 28px; display: grid; place-items: center; color: #5b6f78; }   /* 色の四角はやめ、線のアイコンだけ（User 2026-12-06） */
.ta-lb { flex: 1; font-size: 15px; font-weight: 700; }
.ta-v { font-size: 14.5px; font-weight: 600; color: #526d7e; }
.ta-v.set { font-weight: 800; color: var(--primary, #2f3130); }
.ta-mbg { position: fixed; inset: 0; z-index: 140; background: rgba(6,34,43,.35); display: flex; align-items: flex-end; justify-content: center; }
.ta-mh { touch-action: none; }
.ta-bg, .ta-mbg, .ta-modal { overscroll-behavior: contain; }
.ta-modal { width: 100%; max-width: 600px; max-height: 80dvh; overflow-y: auto; box-sizing: border-box; background: var(--surface, #fff); border-radius: 20px 20px 0 0; padding: 8px 0 calc(16px + env(safe-area-inset-bottom)); }
.ta-mh { display: flex; align-items: center; min-height: 48px; padding: 0 8px 0 16px; border-bottom: 1px solid #eef2f4; margin-bottom: 6px; }
.ta-mh b { flex: 1; font-size: 16px; }
.ta-done { min-width: 64px; min-height: 44px; border: none; background: none; font: inherit; font-size: 15px; font-weight: 900; color: var(--primary, #2f3130); cursor: pointer; }
.ta-cal { padding: 4px 14px 12px; display: grid; gap: 6px; }
.ta-cal-h { display: flex; align-items: center; gap: 4px; }
.ta-cal-h b { flex: 1; font-size: 14px; }
.ta-cal-h button { width: 40px; height: 36px; border: none; background: none; font-size: 20px; font-weight: 800; color: var(--primary, #2f3130); cursor: pointer; }
.ta-cal-g { display: grid; grid-template-columns: repeat(7, 1fr); gap: 2px; text-align: center; }
.ta-cal-g .wd { font-size: 11px; font-weight: 800; color: #8aa0a8; padding: 4px 0; }
.ta-cal-g .d { height: 38px; border: none; border-radius: 50%; background: none; font: inherit; font-size: 14px; font-weight: 600; color: var(--text); cursor: pointer; }
.ta-cal-g .d.today { color: var(--primary, #2f3130); font-weight: 900; }
.ta-cal-g .d.on { background: var(--accent); color: var(--on-accent); font-weight: 900; }
.ta-cal-g .d:disabled { color: #c9d6db; cursor: default; }
.ta-clear { justify-self: end; border: none; background: none; font: inherit; font-size: 13.5px; font-weight: 800; color: #b91c1c; cursor: pointer; min-height: 36px; }
.ta-clear.ta-tbd { justify-self: stretch; display: grid; gap: 2px; text-align: left; padding: 10px 14px; border: 1px solid var(--border, #d6e6ea); border-radius: 12px; background: var(--surface, #fff); color: var(--text, #12303a); font-size: 14.5px; }
.ta-clear.ta-tbd small { font-size: 12px; font-weight: 700; color: var(--text-muted, #4c6a72); }
.ta-qt { padding: 10px 16px 12px; border-top: 1px solid #eef2f4; font-size: 14px; font-weight: 700; }
.ta-cal-g { touch-action: pan-y; }
.ta-sub { padding: 4px 14px 12px; display: grid; gap: 10px; }
.ta-seg { display: flex; padding: 3px; border-radius: 11px; background: #eef2f4; }
.ta-seg button { flex: 1; min-height: 34px; border: none; border-radius: 9px; background: transparent; font: inherit; font-size: 13.5px; font-weight: 800; color: #5b6f78; cursor: pointer; }
.ta-seg button.on { background: #fff; color: var(--text); box-shadow: 0 1px 3px rgba(16,38,46,.15); }
.ta-list { padding-left: 16px; }
.ta-list button { width: 100%; display: flex; align-items: center; gap: 10px; min-height: 46px; padding: 6px 16px 6px 0; border: none; border-top: 1px solid #eef2f4; background: none; font: inherit; font-size: 14.5px; font-weight: 700; color: var(--text); cursor: pointer; text-align: left; }
.ta-list button span { flex: 1; min-width: 0; }
.ta-list .tl { display: flex; flex-direction: column; gap: 1px; }
.ta-list .tl small { font-size: 12.5px; font-weight: 600; color: #526d7e; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.ta-list b { color: var(--primary, #2f3130); }
.ta-list .av { flex: none; width: 28px; height: 28px; border-radius: 50%; display: grid; place-items: center; font-style: normal; font-size: 12px; font-weight: 900; color: var(--on-accent); background: var(--accent); }
.ta-list .av.all { background: #94a3b8; }
/* チェック表の編集はボタンとして目立たせる（User 2026-11-11） */
.ta-list .ta-manage { width: calc(100% - 16px); justify-content: center; gap: 8px; margin: 10px 0 4px; padding: 0 16px; min-height: 48px; border: none; border-radius: 12px; background: var(--grad-btn); color: var(--on-grad); font-size: 15px; font-weight: 900; box-shadow: 0 2px 8px rgba(47,49,48,.18); }
.ta-list .ta-manage span { flex: none; }

.ta-items { list-style: none; margin: 0; padding: 0 16px 12px 56px; display: grid; gap: 4px; }
.ta-items li { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 700; color: #3d545d; }
.ta-items li::before { content: ''; width: 12px; height: 12px; border-radius: 4px; border: 2px solid #cecfce; flex: none; }
.ta-items li.many { margin-left: -36px; }
.ta-items li.many::before { display: none; }
.ta-items li.holding { color: var(--primary, #2f3130); }
.ta-items li.drag { background: #fff; border-radius: 10px; box-shadow: 0 8px 20px rgba(6,34,43,.18); position: relative; z-index: 2; }
.ta-handle { flex: none; width: 36px; min-height: 36px; border: none; background: none; color: #8aa0a8; font-size: 15px; letter-spacing: -3px; cursor: grab; touch-action: none; }
.ta-it-in { flex: 1; min-width: 0; min-height: 32px; border: none; border-bottom: 1px dashed transparent; background: none; font: inherit; font-size: 13px; font-weight: 700; color: #3d545d; padding: 0; }
.ta-it-in:focus { outline: none; border-bottom-color: #cecfce; }
.ta-it-x { flex: none; width: 32px; min-height: 32px; border: none; background: none; color: #8aa0a8; font-size: 13px; cursor: pointer; }
.ta-it-add { display: flex; align-items: center; gap: 6px; padding: 0 16px 12px 56px; }
.ta-it-add input { flex: 1; min-width: 0; min-height: 34px; border: 1px dashed #c8d8de; border-radius: 9px; background: none; font: inherit; font-size: 13px; padding: 0 10px; color: var(--text); }
.ta-it-go { flex: none; min-height: 34px; border: none; border-radius: 9px; background: var(--accent); color: var(--on-accent); font: inherit; font-size: 12.5px; font-weight: 800; padding: 0 12px; cursor: pointer; }
.ta-mode { margin: 0 2px; }
.ta-edit-note { margin: 0; font-size: 12px; font-weight: 700; color: #5b6f78; text-align: center; }
.ta-edit-row { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.ta-edit-b { min-height: 44px; border: 1px solid #d5e1e5; border-radius: 12px; background: #fff; font: inherit; font-size: 14px; font-weight: 800; color: var(--text); cursor: pointer; }
.ta-edit-b.danger { border-color: #fecaca; color: #b91c1c; }
.ta-carry { display: flex; align-items: flex-start; gap: 10px; min-height: 44px; font-size: 14px; font-weight: 700; }
.ta-carry input { width: 20px; height: 20px; flex: none; }
.ta-carry small { display: block; margin-top: 3px; font-size: 12.5px; font-weight: 500; color: #526570; }
.ta-err { margin: 0; font-size: 12.5px; font-weight: 700; color: #b91c1c; }
</style>
