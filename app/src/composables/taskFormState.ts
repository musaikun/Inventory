// 業務の登録・編集の中身と、開いたときに入れる値（お気に入り・直す元・下書き）。画面は TaskAddSheet.vue
import { ref, shallowRef, computed, type Ref, type ComputedRef } from 'vue'
import { newItemId } from './useChecklists.js'
import { localDateKey } from '../utils/localDate.js'
import type { Frequency } from '../../../shared/monthRules.js'

/** 何を登録・編集しているか。先に選び、要る欄だけを出す（User 2027-01-01） */
export type Kind = 'task' | 'repeat' | 'progress' | 'event' | 'group' | 'own'
const KINDS: readonly Kind[] = ['task', 'repeat', 'progress', 'event', 'group', 'own']
export const asKind = (v: unknown): Kind | undefined => KINDS.find(k => k === v)

export interface Person { id: string; name?: string; owner?: boolean }
export interface FormItem { id: string; text: string }
export interface TextItem { id?: string; text: string }
export interface TemplateLike {
  kind?: string; name: string
  data?: { note?: string; dueTime?: string; dueTimes?: string[]; items?: TextItem[]; repeat?: string; repeatDays?: unknown; assign?: { mode?: string; id?: string } }
}
export interface ChecklistLike {
  id: string; name: string; items?: TextItem[]; repeat?: string; repeatDays?: unknown; startDate?: string
  createdById?: string | null; dueTimes?: (string | null)[]; carryFrom?: string | null; endDate?: string | null; assign?: string; assigneeId?: string | null; assigneeName?: string | null; paused?: boolean
}
export interface TaskLike {
  id: string; text: string; note?: string; date?: string | null; dueTime?: string | null; endTime?: string | null; deadline?: string | null
  timeMode?: string | null; notifyDone?: boolean; createdById?: string | null
  progress?: string | null; assign?: string; assigneeId?: string | null; assigneeName?: string | null; visibility?: string | null
}
/** 自分のみを直すとき。locked: 一度でも済ませたので、日付と繰り返しは変えられない */
export interface OwnLike { text: string; day: string; repeat: Frequency; end?: string | null; locked: boolean }
export interface FormDraft {
  kind?: Kind; name?: string; note?: string; day?: string; time?: string; endTime?: string; deadline?: string
  repeat?: string; weekdays?: number[]; monthDays?: string[]; times?: string[]; who?: string; adminsOnly?: boolean
  items?: FormItem[]; itemsName?: string
  timeMode?: string; notifyDone?: boolean; carryOver?: boolean
}
export interface FormProps {
  date: string; kind?: Kind; someday?: boolean
  template: TemplateLike | null; checklist: { name: string; data?: { items?: TextItem[] } } | null; draft: FormDraft | null
  editOf: ChecklistLike | null; editEvent: TaskLike | null; editTaskOf: TaskLike | null; editOwn: OwnLike | null
}

export interface TaskForm {
  kind: Ref<Kind>; name: Ref<string>; note: Ref<string>; day: Ref<string>; time: Ref<string>; endTime: Ref<string>
  times: Ref<string[]>; deadline: Ref<string>   // 終わる日（進行中は「いつまで」）。day と合わせて業務の期間になる
  repeat: Ref<string>; weekdays: Ref<number[]>; monthDays: Ref<string[]>
  who: Ref<string>; ids: Ref<string[]>          // 担当（'anyone'・'none'・'all'・'p:<id>'・''＝人を選んでいる途中）と、複数人の対象者
  items: Ref<FormItem[]>; itemsName: Ref<string>; keepItems: Ref<boolean>   // チェック表の項目・選んだ表の名前・ほかの業務でも使えるように残す
  adminsOnly: Ref<boolean>; timeMode: Ref<string>; notifyDone: Ref<boolean>; files: Ref<File[]>   // 時刻の意味（'by'・'from'・''＝決めていない）
  carryOver: Ref<boolean>; onlyDate: Ref<string>; fromDate: Ref<string>   // 持ち越す・1日だけ直す日・変え始める日（どちらも''＝これから全部）
  /** その日の1回きりのチェック表になる（日付のあるタスクにチェック表を付けた。期間のあるものは、手順のあるタスクのまま） */
  listDay: ComputedRef<boolean>
}

const daysOf = (v: unknown): string[] => String(v ?? '').split(',').filter(Boolean)
const weekdayOf = (day: string) => new Date(`${day}T00:00:00`).getDay()

function _newForm(props: FormProps, today: string): TaskForm {
  const kind = ref<Kind>(props.kind ?? 'task'), day = ref(''), items = ref<FormItem[]>([]), deadline = ref('')
  day.value = props.someday ? '' : props.date && (props.date >= today || kind.value === 'event') ? props.date : today
  return {
    kind, name: ref(''), note: ref(''), day, time: ref(''), endTime: ref(''), times: ref<string[]>([]), deadline,
    repeat: ref(kind.value === 'repeat' ? 'daily' : 'none'), weekdays: ref<number[]>([]), monthDays: ref<string[]>([]),
    who: ref('anyone'), ids: ref<string[]>([]), items, itemsName: ref(''), keepItems: ref(false),
    adminsOnly: ref(false), timeMode: ref('by'), notifyDone: ref(false), files: shallowRef<File[]>([]),
    carryOver: ref(!!props.editOf?.carryFrom), onlyDate: ref(''), fromDate: ref(''),
    listDay: computed(() => kind.value === 'task' && !!day.value && (!!props.editOf || (items.value.length > 0 && !deadline.value))),
  }
}

/** 種類を変える。業務名・メモ・チェック表はそのまま持つ（その種類に無い欄は出さず、登録もしない） */
export function setKind(f: TaskForm, kind: Kind, today: string, someday = false): void {
  f.kind.value = kind
  if (someday) f.deadline.value = ''
  f.day.value = someday ? '' : f.day.value && (f.day.value >= today || kind === 'event') ? f.day.value : today
  if (kind === 'repeat' && f.repeat.value === 'none') f.repeat.value = 'daily'
  if (kind !== 'repeat') f.repeat.value = 'none'
  if (kind === 'repeat') { if (f.who.value === 'none') f.who.value = 'anyone'; if (f.time.value && !f.times.value.length) f.times.value = [f.time.value] }
  if (!f.day.value) f.time.value = f.endTime.value = ''
}

/** 繰り返しの曜日・日（週ごと・月ごとのときだけ） */
function _repeatDays(f: TaskForm, repeat: string | null | undefined, days: unknown): void {
  if (repeat === 'weekly') f.weekdays.value = daysOf(days).map(Number)
  if (repeat === 'monthly') f.monthDays.value = daysOf(days)
}

/** お気に入りから: 中身を入れる（日付は今の既定のまま） */
function _fromTemplate(f: TaskForm, t: TemplateLike, people: readonly Person[]): void {
  const d = t.data ?? {}
  f.name.value = t.name
  f.note.value = d.note ?? ''
  if (d.items?.length) setItems(f, d.items, t.name)
  if (d.repeat && d.repeat !== 'none') {
    f.kind.value = 'repeat'; f.repeat.value = d.repeat
    _repeatDays(f, d.repeat, d.repeatDays)
    f.times.value = d.dueTimes?.length ? [...d.dueTimes] : d.dueTime ? [d.dueTime] : []
  } else if (t.kind === 'routine') { f.kind.value = 'repeat'; f.repeat.value = 'daily' }
  else if (t.kind === 'progress') f.kind.value = 'progress'
  else if (t.kind === 'someday') f.day.value = ''
  else f.time.value = d.dueTime ?? d.dueTimes?.[0] ?? ''
  _whoFrom(f, d.assign, people)
}
function _whoFrom(f: TaskForm, a: { mode?: string; id?: string } | undefined, people: readonly Person[]): void {
  if (a?.mode === 'person' && people.some(p => p.id === a.id)) f.who.value = `p:${a.id}`
  else if (a) f.who.value = a.mode === 'none' || a.mode === 'all' ? a.mode : 'anyone'
  if (f.kind.value === 'repeat' && !f.who.value.startsWith('p:')) f.who.value = 'anyone'
}

/** 繰り返し・その日のチェック表を直す。1回きりのものを「繰り返しにする」で開いたら毎日から始める */
function _fromEditOf(f: TaskForm, cl: ChecklistLike, today: string): void {
  f.name.value = cl.name
  f.items.value = (cl.items ?? []).map(x => ({ id: x.id || newItemId(), text: x.text }))
  const ts = (cl.dueTimes ?? []).filter((x): x is string => !!x)
  if (cl.repeat && cl.repeat !== 'none') {
    f.kind.value = 'repeat'; f.repeat.value = cl.repeat
    _repeatDays(f, cl.repeat, cl.repeatDays)
    f.day.value = cl.startDate && cl.startDate > today ? cl.startDate : today
    f.deadline.value = cl.endDate ?? ''
  } else f.day.value = cl.startDate || today
  if (f.kind.value === 'repeat') f.times.value = [...ts]; else f.time.value = ts[0] || ''
  f.who.value = cl.assign === 'person' && cl.assigneeId ? `p:${cl.assigneeId}` : 'anyone'
}

function _fromEditEvent(f: TaskForm, e: TaskLike, today: string): void {
  f.kind.value = 'event'
  f.name.value = e.text; f.note.value = e.note || ''; f.day.value = e.date || today
  f.time.value = e.dueTime || ''; f.endTime.value = e.endTime || ''; f.deadline.value = e.deadline && e.date && e.deadline > e.date ? e.deadline : ''
}

function _fromEditTask(f: TaskForm, x: TaskLike): void {
  f.kind.value = x.progress ? 'progress' : 'task'
  f.name.value = x.text; f.note.value = x.note || ''; f.day.value = x.date ?? ''
  f.time.value = x.dueTime || ''; f.endTime.value = x.endTime || ''; f.deadline.value = x.deadline || ''
  f.who.value = whoOfTask(x)
  f.adminsOnly.value = x.visibility === 'admins'
  f.timeMode.value = x.timeMode ?? (x.dueTime ? '' : 'by'); f.notifyDone.value = !!x.notifyDone
}

function _fromEditOwn(f: TaskForm, x: OwnLike): void {
  f.kind.value = 'own'
  f.name.value = x.text; f.day.value = x.day; f.deadline.value = x.end ?? ''
  const [rule, days] = x.repeat.split(':')
  f.repeat.value = rule === 'once' || !rule ? 'none' : rule
  _repeatDays(f, rule, days)
  if (rule === 'weekly' && !days) f.weekdays.value = [weekdayOf(x.day)]
}

/** 下書きの続きから */
function _fromDraft(f: TaskForm, d: FormDraft, known: (v: string) => boolean): void {
  f.kind.value = d.kind ?? 'task'
  f.name.value = d.name ?? ''; f.note.value = d.note ?? ''
  f.day.value = d.day ?? f.day.value; f.time.value = d.time ?? ''; f.endTime.value = d.endTime ?? ''; f.deadline.value = d.deadline ?? ''
  f.repeat.value = d.repeat ?? 'none'; f.weekdays.value = [...(d.weekdays ?? [])]; f.monthDays.value = [...(d.monthDays ?? [])]; f.times.value = [...(d.times ?? [])]
  if (d.who && (['all', 'anyone', 'none'].includes(d.who) || known(d.who))) f.who.value = d.who
  f.adminsOnly.value = !!d.adminsOnly
  f.timeMode.value = d.timeMode ?? f.timeMode.value; f.notifyDone.value = !!d.notifyDone; f.carryOver.value = !!d.carryOver
  f.items.value = (d.items ?? []).map(x => ({ ...x })); f.itemsName.value = d.itemsName ?? ''
}

/** 中身を作り、props の値を入れる。snap は「入力中か」を見るための、開いたときの中身（下書きを入れる前） */
export function createTaskForm(props: FormProps, people: ComputedRef<Person[]>, isMe: (id: string) => boolean, today: string) {
  const f = _newForm(props, today)
  // 人のいる店では、登録する本人を初めの担当にする
  const me = people.value.some(p => !p.owner) ? people.value.find(p => isMe(p.id)) : undefined
  if (me) f.who.value = `p:${me.id}`
  if (props.checklist) { setItems(f, props.checklist.data?.items, props.checklist.name); f.name.value = props.checklist.name }
  if (props.template) _fromTemplate(f, props.template, people.value)
  if (props.editOf) _fromEditOf(f, props.editOf, today)
  if (props.editEvent) _fromEditEvent(f, props.editEvent, today)
  if (props.editTaskOf) _fromEditTask(f, props.editTaskOf)
  if (props.editOwn) _fromEditOwn(f, props.editOwn)
  const snap = formKey(f)
  if (props.draft) _fromDraft(f, props.draft, v => people.value.some(p => `p:${p.id}` === v))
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

/** 下書きに置く中身（添付は置けない。自分のみ・複数人は下書きにしない） */
export function draftOf(f: TaskForm): FormDraft {
  return { kind: f.kind.value, name: f.name.value, note: f.note.value, day: f.day.value, time: f.time.value, endTime: f.endTime.value, deadline: f.deadline.value,
    repeat: f.repeat.value, weekdays: [...f.weekdays.value], monthDays: [...f.monthDays.value], times: [...f.times.value], who: f.who.value, adminsOnly: f.adminsOnly.value,
    items: f.items.value.map(x => ({ ...x })), itemsName: f.itemsName.value, timeMode: f.timeMode.value, notifyDone: f.notifyDone.value, carryOver: f.carryOver.value }
}
/** 閉じる前の確認に使う中身。種類を変えただけ・既定の時刻の意味だけでは「入力中」にしない */
export function formKey(f: TaskForm): string {
  return JSON.stringify({ ...draftOf(f), kind: '', ids: f.ids.value, name: f.name.value.trim(), note: f.note.value.trim(), timeMode: f.time.value && f.timeMode.value,
    items: f.items.value.map(x => x.text), keep: f.keepItems.value, files: f.files.value.length, only: f.onlyDate.value, from: f.fromDate.value })
}
/** 明日などの日付 */
export const dayPlus = (day: string, n: number): string => { const d = new Date(`${day}T12:00:00`); d.setDate(d.getDate() + n); return localDateKey(d) }
/** 「今日」「明日」「1/5（火）」。年が違えば年も、日付が無ければ「いつか」 */
export function dayWords(today: string, day: string): string {
  if (!day) return 'いつか'
  const d = new Date(`${day}T12:00:00`), year = day.slice(0, 4) === today.slice(0, 4) ? '' : `${d.getFullYear()}/`
  return day === today ? '今日' : day === dayPlus(today, 1) ? '明日' : `${year}${d.getMonth() + 1}/${d.getDate()}（${'日月火水木金土'.charAt(d.getDay())}）`
}
