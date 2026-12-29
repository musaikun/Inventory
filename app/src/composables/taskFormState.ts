// 業務を追加の中身と、開いたときに入れる値（お気に入り・定期を直す・イベント／やることを直す・預けた中身）。
// 画面は TaskAddSheet.vue（REF-001 で分けた）
import { ref, shallowRef, computed, type Ref, type ComputedRef } from 'vue'
import { newItemId } from './useChecklists.js'

export interface Person { id: string; name?: string; owner?: boolean }
export interface FormItem { id: string; text: string }
export interface TextItem { id?: string; text: string }
export interface TemplateLike {
  kind?: string; name: string
  data?: { note?: string; dueTime?: string; dueTimes?: string[]; items?: TextItem[]; repeat?: string; repeatDays?: unknown; assign?: { mode?: string; id?: string } }
}
export interface ChecklistLike {
  id: string; name: string; items?: TextItem[]; repeat?: string; repeatDays?: unknown; startDate?: string
  dueTimes?: (string | null)[]; carryFrom?: string | null; endDate?: string | null; assign?: string; assigneeId?: string | null; assigneeName?: string | null; paused?: boolean
}
export interface TaskLike {
  id: string; text: string; note?: string; date?: string | null; dueTime?: string | null; endTime?: string | null; deadline?: string | null
  timeMode?: string | null; notifyDone?: boolean; createdById?: string | null
  progress?: string | null; assign?: string; assigneeId?: string | null; assigneeName?: string | null; visibility?: string | null
}
export interface FormDraft {
  name?: string; note?: string; day?: string; time?: string; endTime?: string; deadline?: string; tbd?: boolean
  repeat?: string; weekdays?: number[]; monthDays?: string[]; times?: string[]; who?: string; adminsOnly?: boolean
  items?: FormItem[]; itemsName?: string
  timeMode?: string; notifyDone?: boolean; files?: File[]; carryOver?: boolean
}
export interface FormProps {
  quick?: boolean; date: string; startKind: string; presetTime: string; presetWho: string
  template: TemplateLike | null; checklist: { name: string; data?: { items?: TextItem[] } } | null; draft: FormDraft | null
  editOf: ChecklistLike | null; editEvent: TaskLike | null; editTaskOf: TaskLike | null
}

export interface TaskForm {
  isEventMode: Ref<boolean>; name: Ref<string>; note: Ref<string>; day: Ref<string>; time: Ref<string>; endTime: Ref<string>
  times: Ref<string[]>; deadline: Ref<string>; tbd: Ref<boolean>; isProg: ComputedRef<boolean>
  repeat: Ref<string>; weekdays: Ref<number[]>; monthDays: Ref<string[]>; who: Ref<string>
  items: Ref<FormItem[]>; itemsName: Ref<string>; adminsOnly: Ref<boolean>; open: Ref<string>
  timeMode: Ref<string>; notifyDone: Ref<boolean>; files: Ref<File[]>   // 時刻の意味（'by'・'from'・''＝決めていない）・完了の通知・登録と同時に付ける添付
  carryOver: Ref<boolean>; onlyDate: Ref<string>; fromDate: Ref<string>   // 定期の未実施を持ち越す・定期を直すとき1日だけにする日・変え始める日（どちらも''＝これから全部）
}

const daysOf = (v: unknown): string[] => String(v ?? '').split(',').filter(Boolean)

/** 空の中身（props の種類・日付・すぐ登録かだけ見る） */
function _newForm(props: FormProps, today: string): TaskForm {
  const isEventMode = ref(props.startKind === 'event' || !!props.editEvent)
  const deadline = ref('')
  const tbd = ref(false)                       // 締め切り未定（いつ終わるか分からない進行中）
  return {
    isEventMode, name: ref(''), note: ref(''),
    day: ref(props.date && (props.date >= today || isEventMode.value) ? props.date : today),
    time: ref(''), endTime: ref(''),
    times: ref<string[]>([]),                  // 定期の時刻（いくつでも＝1日に何回も）
    deadline, tbd, isProg: computed(() => !!deadline.value || tbd.value),
    repeat: ref('none'), weekdays: ref<number[]>([]), monthDays: ref<string[]>([]),
    who: ref('all'),
    items: ref<FormItem[]>([]), itemsName: ref(''),   // 付けたチェック表の項目と名前
    adminsOnly: ref(false),
    open: ref(''),                             // 開いている行
    timeMode: ref(props.quick ? 'by' : ''), notifyDone: ref(false), files: shallowRef<File[]>([]),
    carryOver: ref(!!props.editOf?.carryFrom), onlyDate: ref(''), fromDate: ref(''),
  }
}

/** 中身を入れるときに使う、スタッフの一覧と今日 */
interface FormCtx { people: ComputedRef<Person[]>, known: (v: string) => boolean, today: string }

/** 時刻・担当・種類の既定（画面から渡されたもの） */
function _applyPreset(f: TaskForm, props: FormProps, known: (v: string) => boolean): void {
  if (props.presetTime) {
    f.time.value = props.presetTime
    const [h, m] = props.presetTime.split(':').map(Number)
    const e = (h ?? NaN) * 60 + (m ?? NaN) + 30
    if (e < 24 * 60) f.endTime.value = `${String(Math.floor(e / 60)).padStart(2, '0')}:${String(e % 60).padStart(2, '0')}`
  }
  if (props.presetWho && (props.presetWho === 'all' || known(props.presetWho))) f.who.value = props.presetWho
  if (props.startKind === 'someday') f.day.value = ''
  if (props.startKind === 'progress') f.open.value = 'deadline'
}

/** 繰り返しの曜日・日（週ごと・月ごとのときだけ） */
function _repeatDays(f: TaskForm, repeat: string | null | undefined, days: unknown): void {
  if (repeat === 'weekly') f.weekdays.value = daysOf(days).map(Number)
  if (repeat === 'monthly') f.monthDays.value = daysOf(days)
}

/** ★ お気に入りから: 中身を入れる（日付は今の既定のまま） */
function _fromTemplate(f: TaskForm, t: TemplateLike, people: readonly Person[]): void {
  const d = t.data ?? {}
  f.name.value = t.name
  f.note.value = d.note ?? ''
  f.time.value = d.dueTime ?? d.dueTimes?.[0] ?? ''
  if (d.items?.length) setItems(f, d.items, t.name)
  if (d.repeat && d.repeat !== 'none') {
    f.repeat.value = d.repeat
    _repeatDays(f, d.repeat, d.repeatDays)
  } else if (t.kind === 'routine') f.repeat.value = 'daily'
  if (t.kind === 'someday') f.day.value = ''
  if (t.kind === 'progress') f.open.value = 'deadline'
  const a = d.assign
  if (a?.mode === 'person' && people.some(p => p.id === a.id)) f.who.value = `p:${a.id}`
  else if (a) f.who.value = a.mode === 'anyone' || a.mode === 'none' ? a.mode : 'all'
}

/** 定期を直す: 今の中身を入れる */
function _fromEditOf(f: TaskForm, cl: ChecklistLike, today: string): void {
  f.name.value = cl.name
  f.items.value = (cl.items ?? []).map(x => ({ id: x.id || newItemId(), text: x.text }))
  f.itemsName.value = ''
  f.repeat.value = cl.repeat || 'none'
  _repeatDays(f, cl.repeat, cl.repeatDays)
  f.day.value = cl.repeat === 'none' ? (cl.startDate || today) : (cl.startDate && cl.startDate > today ? cl.startDate : today)
  const ts = (cl.dueTimes ?? []).filter((x): x is string => !!x)
  if (f.repeat.value === 'none') f.time.value = ts[0] || ''; else f.times.value = [...ts]
  f.who.value = cl.assign === 'person' && cl.assigneeId ? `p:${cl.assigneeId}` : 'anyone'
}

/** イベントを直す */
function _fromEditEvent(f: TaskForm, e: TaskLike, today: string): void {
  f.name.value = e.text; f.note.value = e.note || ''; f.day.value = e.date || today
  f.time.value = e.dueTime || ''; f.endTime.value = e.endTime || ''; f.deadline.value = e.deadline && e.date && e.deadline > e.date ? e.deadline : ''
}

/** やることを直す */
function _fromEditTask(f: TaskForm, x: TaskLike): void {
  f.name.value = x.text; f.note.value = x.note || ''; f.day.value = x.date ?? ''
  f.time.value = x.dueTime || ''; f.endTime.value = x.endTime || ''; f.deadline.value = x.deadline || ''
  f.tbd.value = !!x.progress && !x.deadline
  f.who.value = whoOfTask(x)
  f.adminsOnly.value = x.visibility === 'admins'
  f.timeMode.value = x.timeMode ?? ''; f.notifyDone.value = !!x.notifyDone
}

/** チェック表を作りに行って戻ってきたとき: 打っていた中身を入れ直す（付けたチェック表は新しく選んだもの・User 2026-11-10） */
function _fromDraft(f: TaskForm, d: FormDraft, hasChecklist: boolean, known: (v: string) => boolean): void {
  f.name.value = d.name ?? ''; f.note.value = d.note ?? ''
  f.day.value = d.day ?? f.day.value; f.time.value = d.time ?? ''; f.endTime.value = d.endTime ?? ''; f.deadline.value = d.deadline ?? ''; f.tbd.value = !!d.tbd
  f.repeat.value = d.repeat ?? 'none'; f.weekdays.value = [...(d.weekdays ?? [])]; f.monthDays.value = [...(d.monthDays ?? [])]; f.times.value = [...(d.times ?? [])]
  if (d.who && (['all','anyone','none'].includes(d.who) || known(d.who))) f.who.value = d.who
  f.adminsOnly.value = !!d.adminsOnly
  f.timeMode.value = d.timeMode ?? f.timeMode.value; f.notifyDone.value = !!d.notifyDone; f.files.value = [...(d.files ?? [])]; f.carryOver.value = !!d.carryOver
  // 新しく選ばずに戻ったら、前に付けていたチェック表のまま
  if (!hasChecklist && d.items?.length) { f.items.value = d.items.map(x => ({ ...x })); f.itemsName.value = d.itemsName ?? '' }
}

/** props の中身を入れる（お気に入り → 定期の編集 → イベントの編集 → やることの編集の順） */
function _fill(f: TaskForm, props: FormProps, { people, today }: FormCtx): void {
  if (props.checklist) setItems(f, props.checklist.data?.items, props.checklist.name)
  if (props.template) _fromTemplate(f, props.template, people.value)
  if (props.editOf) _fromEditOf(f, props.editOf, today)
  if (props.editEvent) _fromEditEvent(f, props.editEvent, today)
  if (props.editTaskOf) _fromEditTask(f, props.editTaskOf)
  if (f.repeat.value !== 'none' && !f.times.value.length) {
    const ts = props.template?.data?.dueTimes
    f.times.value = ts?.length ? [...ts] : f.time.value ? [f.time.value] : []
  }
}

/** 中身を作り、props の値を入れる。snap は「入力中か」を見るための、開いたときの中身（預けた中身を入れる前） */
export function createTaskForm(props: FormProps, people: ComputedRef<Person[]>, hasStaff: ComputedRef<boolean>, isMe: (id: string) => boolean, today: string) {
  const f = _newForm(props, today)
  const known = (v: string) => people.value.some(p => `p:${p.id}` === v)
  function defaultWho(): string {
    if (!hasStaff.value) return 'all'
    const me = people.value.find(p => isMe(p.id))
    return me ? `p:${me.id}` : 'all'
  }
  f.who.value = defaultWho()
  _applyPreset(f, props, known)
  _fill(f, props, { people, known, today })
  if (props.quick && f.who.value === 'all') f.who.value = 'anyone'
  const snap = formKey(f)
  if (props.draft) _fromDraft(f, props.draft, !!props.checklist, known)
  return { f, snap }
}

export function setItems(f: TaskForm, src: TextItem[] | null | undefined, label: string): void {
  f.items.value = (src ?? []).map(x => ({ id: newItemId(), text: x.text }))
  f.itemsName.value = f.items.value.length ? label : ''
}

/**
 * 業務の担当を、フォームの値（'all' 全員・'anyone' 誰でも・'none' 未定・'p:<id>'）にする。
 * 一覧にいない人もそのまま持つ（一覧を取れないときに直して、担当が外れないように）
 */
export function whoOfTask(t: { assign?: string | null, assigneeId?: string | null }): string {
  if (t.assign === 'person' && t.assigneeId) return `p:${t.assigneeId}`
  return t.assign === 'all' || t.assign === 'none' ? t.assign : 'anyone'
}

/** 閉じる前の確認に使う中身（担当は後から既定が入ることがあるので見ない） */
export function formKey(f: TaskForm): string {
  return JSON.stringify([f.isEventMode.value, f.name.value.trim(), f.note.value.trim(), f.day.value, f.time.value, f.endTime.value, f.times.value, f.deadline.value, f.tbd.value,
    f.repeat.value, f.weekdays.value, f.monthDays.value, f.items.value.map(x => x.text), f.adminsOnly.value,
    f.time.value && f.timeMode.value, f.notifyDone.value, f.files.value.length, f.carryOver.value, f.onlyDate.value, f.fromDate.value])
}

/** チェック表の編集へ行く前に、親に預ける中身 */
export function draftOf(f: TaskForm): Required<FormDraft> {
  return { name: f.name.value, note: f.note.value, day: f.day.value, time: f.time.value, endTime: f.endTime.value, deadline: f.deadline.value, tbd: f.tbd.value,
    repeat: f.repeat.value, weekdays: [...f.weekdays.value], monthDays: [...f.monthDays.value], times: [...f.times.value], who: f.who.value, adminsOnly: f.adminsOnly.value,
    items: f.items.value.map(x => ({ ...x })), itemsName: f.itemsName.value,
    timeMode: f.timeMode.value, notifyDone: f.notifyDone.value, files: [...f.files.value], carryOver: f.carryOver.value }
}
