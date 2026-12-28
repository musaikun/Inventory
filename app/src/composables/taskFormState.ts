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

/** 中身を作り、props の値を入れる。snap は「入力中か」を見るための、開いたときの中身（預けた中身を入れる前） */
export function createTaskForm(props: FormProps, people: ComputedRef<Person[]>, hasStaff: ComputedRef<boolean>, isMe: (id: string) => boolean, today: string) {
  const isEventMode = ref(props.startKind === 'event' || !!props.editEvent)
  const name = ref(''), note = ref('')
  const day = ref(props.date && (props.date >= today || isEventMode.value) ? props.date : today)
  const time = ref(''), endTime = ref('')
  const times = ref<string[]>([])               // 定期の時刻（いくつでも＝1日に何回も）
  const deadline = ref('')
  const tbd = ref(false)                       // 締め切り未定（いつ終わるか分からない進行中）
  const isProg = computed(() => !!deadline.value || tbd.value)
  const repeat = ref('none'), weekdays = ref<number[]>([]), monthDays = ref<string[]>([])
  const who = ref('all')
  const items = ref<FormItem[]>([]), itemsName = ref('')   // 付けたチェック表の項目と名前
  const adminsOnly = ref(false)
  const timeMode = ref(props.quick ? 'by' : ''), notifyDone = ref(false), files = shallowRef<File[]>([])
  const carryOver = ref(!!props.editOf?.carryFrom), onlyDate = ref(''), fromDate = ref('')
  const open = ref('')                         // 開いている行
  const f: TaskForm = { isEventMode, name, note, day, time, endTime, times, deadline, tbd, isProg, repeat, weekdays, monthDays, who, items, itemsName, adminsOnly, open, timeMode, notifyDone, files, carryOver, onlyDate, fromDate }

  const known = (v: string) => people.value.some(p => `p:${p.id}` === v)
  function defaultWho(): string {
    if (!hasStaff.value) return 'all'
    const me = people.value.find(p => isMe(p.id))
    return me ? `p:${me.id}` : 'all'
  }
  who.value = defaultWho()
  if (props.presetTime) {
    time.value = props.presetTime
    const [h, m] = props.presetTime.split(':').map(Number)
    const e = (h ?? NaN) * 60 + (m ?? NaN) + 30
    if (e < 24 * 60) endTime.value = `${String(Math.floor(e / 60)).padStart(2, '0')}:${String(e % 60).padStart(2, '0')}`
  }
  if (props.presetWho && (props.presetWho === 'all' || known(props.presetWho))) who.value = props.presetWho
  if (props.startKind === 'someday') day.value = ''
  if (props.startKind === 'progress') open.value = 'deadline'

  if (props.checklist) setItems(f, props.checklist.data?.items, props.checklist.name)
  // ★ お気に入りから: 中身を入れる（日付は今の既定のまま）
  if (props.template) {
    const t = props.template, d = t.data ?? {}
    name.value = t.name
    note.value = d.note ?? ''
    time.value = d.dueTime ?? d.dueTimes?.[0] ?? ''
    if (d.items?.length) setItems(f, d.items, t.name)
    if (d.repeat && d.repeat !== 'none') {
      repeat.value = d.repeat
      if (d.repeat === 'weekly') weekdays.value = daysOf(d.repeatDays).map(Number)
      if (d.repeat === 'monthly') monthDays.value = daysOf(d.repeatDays)
    } else if (t.kind === 'routine') repeat.value = 'daily'
    if (t.kind === 'someday') day.value = ''
    if (t.kind === 'progress') open.value = 'deadline'
    const a = d.assign
    if (a?.mode === 'person' && people.value.some(p => p.id === a.id)) who.value = `p:${a.id}`
    else if (a) who.value = a.mode === 'anyone' || a.mode === 'none' ? a.mode : 'all'
  }
  // 定期を直す: 今の中身を入れる
  if (props.editOf) {
    const cl = props.editOf
    name.value = cl.name
    items.value = (cl.items ?? []).map(x => ({ id: x.id || newItemId(), text: x.text }))
    itemsName.value = ''
    repeat.value = cl.repeat || 'none'
    if (cl.repeat === 'weekly') weekdays.value = daysOf(cl.repeatDays).map(Number)
    if (cl.repeat === 'monthly') monthDays.value = daysOf(cl.repeatDays)
    day.value = cl.repeat === 'none' ? (cl.startDate || today) : (cl.startDate && cl.startDate > today ? cl.startDate : today)
    const ts = (cl.dueTimes ?? []).filter((x): x is string => !!x)
    if (repeat.value === 'none') time.value = ts[0] || ''; else times.value = [...ts]
    who.value = cl.assign === 'person' && cl.assigneeId ? `p:${cl.assigneeId}` : 'anyone'
  }
  if (props.editEvent) {
    const e = props.editEvent
    name.value = e.text; note.value = e.note || ''; day.value = e.date || today
    time.value = e.dueTime || ''; endTime.value = e.endTime || ''; deadline.value = e.deadline && e.date && e.deadline > e.date ? e.deadline : ''
  }
  if (props.editTaskOf) {
    const x = props.editTaskOf
    name.value = x.text; note.value = x.note || ''; day.value = x.date ?? ''
    time.value = x.dueTime || ''; endTime.value = x.endTime || ''; deadline.value = x.deadline || ''
    tbd.value = !!x.progress && !x.deadline
    who.value = whoOfTask(x)
    adminsOnly.value = x.visibility === 'admins'
    timeMode.value = x.timeMode ?? ''; notifyDone.value = !!x.notifyDone
  }
  if (repeat.value !== 'none' && !times.value.length) {
    const ts = props.template?.data?.dueTimes
    times.value = ts?.length ? [...ts] : time.value ? [time.value] : []
  }

  if (props.quick && who.value === 'all') who.value = 'anyone'
  const snap = formKey(f)
  // チェック表を作りに行って戻ってきたとき: 打っていた中身を入れ直す（付けたチェック表は新しく選んだもの・User 2026-11-10）
  if (props.draft) {
    const d = props.draft
    name.value = d.name ?? ''; note.value = d.note ?? ''
    day.value = d.day ?? day.value; time.value = d.time ?? ''; endTime.value = d.endTime ?? ''; deadline.value = d.deadline ?? ''; tbd.value = !!d.tbd
    repeat.value = d.repeat ?? 'none'; weekdays.value = [...(d.weekdays ?? [])]; monthDays.value = [...(d.monthDays ?? [])]; times.value = [...(d.times ?? [])]
    if (d.who && (['all','anyone','none'].includes(d.who) || known(d.who))) who.value = d.who
    adminsOnly.value = !!d.adminsOnly
    timeMode.value = d.timeMode ?? timeMode.value; notifyDone.value = !!d.notifyDone; files.value = [...(d.files ?? [])]; carryOver.value = !!d.carryOver
    // 新しく選ばずに戻ったら、前に付けていたチェック表のまま
    if (!props.checklist && d.items?.length) { items.value = d.items.map(x => ({ ...x })); itemsName.value = d.itemsName ?? '' }
  }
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
