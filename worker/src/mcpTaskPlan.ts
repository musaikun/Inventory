// MCP のやること・イベント・ルーティンの入力を、画面（app/src/components/TaskAddSheet.vue の submit）と同じ保存の形に組む。
// 保存はしない（mcpTaskTools.ts が今の経路の handle… を呼ぶ）。画面と MCP の対応は docs/task-mcp-map.md。
// User 2026-12-16「期限付きのタスク／イベント／ルーティン／チェック表なども登録できるようにしたい」。
// 画面の決まり（種類は入れた中身で決まる）:
//   日付なし → いつか ／ 今日 → 本日 ／ 先の日 → 予定 ／ 締め切りあり（未定も）→ 進行中（始める日から毎日・時刻なし）
//   チェック項目を付けると: 本日・予定 → その日1回きりのチェック表（checklists・repeat none）／ いつか・進行中 → 子タスク（steps）
//   イベント: やることではない出来事（過去の日にも入れられる・済みの印なし・終わりの日は deadline）
//   ルーティン: 繰り返すチェック表（checklists・daily・weekly・monthly）。項目なしは押せば済む1件
import type { TimeMode } from '../../shared/taskTime.js'
import { CL_NAME_MAX, CL_ITEM_MAX, CL_ITEMS_MAX, CL_TIMES_MAX, cleanDays } from './checklistHandler.js'
import { ToolInputError, _str, _list, _date, hasControl } from './mcpToolKit.js'

export const TASK_TEXT_MAX = 200
export const TASK_NOTE_MAX = 500
/** 子タスクの数（taskStore.ts の STEPS_MAX と同じ） */
export const TASK_STEPS_MAX = 20
export const ROUTINE_REPEATS = ['daily', 'weekly', 'monthly'] as const

export type TaskKind = 'someday' | 'today' | 'plan' | 'progress'
/** 担当（やることの欄の名前） */
export interface TaskAssign { assign: string, assigneeId?: string, assigneeName?: string }
export type TaskPlan =
  | { kind: TaskKind, task: Record<string, unknown> }
  | { kind: 'checklist', checklist: Record<string, unknown> }

const _HHMM = /^([01]\d|2[0-3]):[0-5]\d$/
/** 入っていない（省略・null・空文字） */
export const isNone = (v: unknown): boolean => v === undefined || v === null || v === ''
/** 項目・子タスクの id（画面と同じ頭: 項目 i_・子タスク s_） */
export const partId = (prefix: 'i_' | 's_', i: number): string => `${prefix}${crypto.randomUUID().replace(/-/g, '').slice(0, 10)}${i}`

/** 時刻 HH:MM（無ければ null） */
export function planTime(v: unknown, name: string): string | null {
  if (v === undefined || v === null || v === '') return null
  if (typeof v !== 'string' || !_HHMM.test(v)) {
    throw new ToolInputError(`${name} は HH:MM（24時間）の形で指定してください（受け取った値: ${JSON.stringify(v)}）`, `${name} を 09:30 のような形に直して呼び直す`)
  }
  return v
}

/** 1日の時刻の並び（重なりを除いて並べる・CL_TIMES_MAX まで） */
export function planTimes(v: unknown): string[] {
  if (isNone(v)) return []
  if (!Array.isArray(v)) throw new ToolInputError('times は時刻の並び（["09:00", "21:00"]）で指定してください', 'times を並びに直して呼び直す')
  const times = [...new Set(v.map(t => planTime(t, 'times[]')).filter((t): t is string => !!t))].sort()
  if (times.length > CL_TIMES_MAX) throw new ToolInputError(`times は${CL_TIMES_MAX}個までです`, `times を${CL_TIMES_MAX}個までにして呼び直す`)
  return times
}

/** 名前・文（1〜max 字・制御文字なし） */
export function planText(v: unknown, name: string, max: number): string {
  const s = _str(v).trim()
  if (!s || s.length > max || hasControl(s)) {
    throw new ToolInputError(`${name} は1〜${max}字で、改行などを含めずに指定してください`, `${name} を直して呼び直す（長ければ要点だけにし、残りは note へ）`)
  }
  return s
}

/** メモ（任意・改行は可） */
export function planNote(v: unknown): string | null {
  if (v === undefined || v === null || v === '') return null
  const s = _str(v).trim()
  if (typeof v !== 'string' || s.length > TASK_NOTE_MAX || hasControl(s, true)) {
    throw new ToolInputError(`note は${TASK_NOTE_MAX}字までの文字で指定してください`, 'note を短くして呼び直す')
  }
  return s || null
}

/** チェック項目（文字の並び）。max を超える・空・長すぎる項目は直してもらう */
export function planItems(v: unknown, name: string, max: number): string[] {
  if (v === undefined || v === null) return []
  if (!Array.isArray(v)) throw new ToolInputError(`${name} は文字の並び（["床を拭く", "ゴミを出す"]）で指定してください`, `${name} を並びに直して呼び直す`)
  const out = v.map(x => (typeof x === 'string' ? x.trim() : ''))
  const bad = out.findIndex(x => !x || x.length > CL_ITEM_MAX || hasControl(x))
  if (bad >= 0) throw new ToolInputError(`${name}[${bad}] は1〜${CL_ITEM_MAX}字の文字にしてください`, `${name}[${bad}] を直して呼び直す`)
  if (out.length > max) throw new ToolInputError(`${name} は${max}個までです（受け取った数: ${out.length}）`, `${name} を${max}個までにまとめて呼び直す`)
  return out
}

/** 締め切り: YYYY-MM-DD か "undecided"（いつ終わるか分からない） */
function _deadline(v: unknown): { progress: boolean, deadline: string | null } {
  if (isNone(v)) return { progress: false, deadline: null }
  if (v === 'undecided') return { progress: true, deadline: null }
  if (typeof v !== 'string' || !/^\d{4}-\d{2}-\d{2}$/.test(v)) {
    throw new ToolInputError(`deadline は YYYY-MM-DD か "undecided" で指定してください（受け取った値: ${JSON.stringify(v)}）`, 'deadline を直して呼び直す（修理などいつ終わるか分からないなら "undecided"）')
  }
  return { progress: true, deadline: v }
}

/** その日1回きりのチェック表（本日・予定にチェック項目を付けたとき） */
function _dayChecklist(w: TaskWhen, text: string, items: string[], a: Record<string, unknown>, assign: TaskAssign): TaskPlan {
  if (text.length > CL_NAME_MAX) throw new ToolInputError(`チェック項目付きの日のやること（チェック表）の名前は${CL_NAME_MAX}字までです`, `text を${CL_NAME_MAX}字までにして呼び直す`)
  if (!isNone(a.note) || !isNone(a.endTime) || a.adminsOnly === true) {
    throw new ToolInputError('チェック項目付きの日のやること（チェック表）は、note・endTime・adminsOnly を持てません（画面と同じ）', 'note・endTime・adminsOnly を外して呼び直すか、checklist を外して普通のやることにする')
  }
  if (assign.assign === 'all' || assign.assign === 'none') {
    throw new ToolInputError('チェック表の担当は、人（assignee）か誰でも（anyone）だけです', 'assign を外すか anyone にして呼び直す')
  }
  const person = assign.assign === 'person'
  return {
    kind: 'checklist',
    checklist: {
      name: text, items: items.map((t, i) => ({ id: partId('i_', i), text: t })), repeat: 'none', repeatDays: null, startDate: w.date,
      dueTimes: w.dueTime ? [w.dueTime] : [],
      assign: person ? 'person' : 'anyone', assigneeId: person ? assign.assigneeId : null, assigneeName: person ? assign.assigneeName : null,
    },
  }
}

/** いつするか（日付・締め切り・時刻）。種類もここで決まる */
interface TaskWhen { kind: TaskKind, date: string, deadline: string | null, dueTime: string | null, endTime: string | null }
/** 時刻の意味（by＝までに・from＝から）。外すなら null */
export function planTimeMode(v: unknown): TimeMode | null {
  if (isNone(v)) return null
  if (v !== 'by' && v !== 'from') throw new ToolInputError('timeMode は by（までに）か from（から）です')
  return v
}
function _when(a: Record<string, unknown>, today: string): TaskWhen {
  const date = a.date === '' ? '' : (_date(a.date, 'date') ?? today)
  if (date && date < today) throw new ToolInputError('やることは過ぎた日に足せません（済んだ出来事を残すなら add_event）', `date を ${today} 以降にするか、add_event を使う`)
  const { progress, deadline } = _deadline(a.deadline)
  const dueTime = planTime(a.dueTime, 'dueTime'), endTime = planTime(a.endTime, 'endTime')
  if (endTime && (!dueTime || endTime <= dueTime)) throw new ToolInputError('endTime は dueTime より後の時刻で、dueTime と一緒に指定してください', 'endTime を直すか外して呼び直す')
  if ((progress || !date) && dueTime) {
    throw new ToolInputError(progress ? '締め切りのあるやることに時刻は付けられません（画面と同じ）' : '日付なしのやることに時刻は付けられません', 'dueTime・endTime を外すか、日付を決めて締め切りを外す')
  }
  const start = progress ? (date || today) : date
  if (deadline && deadline < start) throw new ToolInputError(`deadline は始める日（${start}）以降にしてください`, 'deadline か date を直して呼び直す')
  const kind: TaskKind = progress ? 'progress' : !date ? 'someday' : date === today ? 'today' : 'plan'
  return { kind, date: start, deadline, dueTime, endTime }
}

/** add_task の入力 → やること（tasks）か、その日のチェック表（checklists） */
export function planTask(a: Record<string, unknown>, today: string, assign: TaskAssign): TaskPlan {
  const text = planText(a.text, 'text', TASK_TEXT_MAX)
  const w = _when(a, today)
  const items = planItems(a.checklist, 'checklist', CL_ITEMS_MAX)
  if (items.length && (w.kind === 'today' || w.kind === 'plan')) return _dayChecklist(w, text, items, a, assign)
  if (items.length > TASK_STEPS_MAX) throw new ToolInputError(`日付なし・締め切りのあるやることの checklist（子タスク）は${TASK_STEPS_MAX}個までです`, `checklist を${TASK_STEPS_MAX}個までにまとめて呼び直す`)
  return {
    kind: w.kind,
    task: {
      date: w.date, text, dueTime: w.dueTime, endTime: w.endTime, timeMode: planTimeMode(a.timeMode), ...assign,
      ...(w.kind === 'progress' ? { progress: 'doing', deadline: w.deadline } : {}),
      ...(items.length ? { steps: items.map((t, i) => ({ id: partId('s_', i), text: t, done: false })) } : {}),
      note: planNote(a.note), visibility: a.adminsOnly === true ? 'admins' : null,
    },
  }
}

/** add_event の入力 → イベント（tasks・category event） */
export function planEvent(a: Record<string, unknown>, today: string): Record<string, unknown> {
  const text = planText(a.text, 'text', TASK_TEXT_MAX)
  const date = _date(a.date, 'date') ?? today
  const endDate = _date(a.endDate, 'endDate')
  if (endDate && endDate <= date) throw new ToolInputError(`endDate は date（${date}）より後の日にしてください（1日だけなら外す）`, 'endDate を直すか外して呼び直す')
  const startTime = planTime(a.startTime, 'startTime'), endTime = planTime(a.endTime, 'endTime')
  if (endTime && (!startTime || endTime <= startTime)) throw new ToolInputError('endTime は startTime より後の時刻で、startTime と一緒に指定してください', 'endTime を直すか外して呼び直す')
  return { date, text, dueTime: startTime, endTime, category: 'event', deadline: endDate, note: planNote(a.note) }
}

/** 繰り返す日（weekly は曜日 0〜6、monthly は日 1〜31 と月末 "L"） */
export function planRepeatDays(repeat: string, a: Record<string, unknown>): string | null {
  const wd = a.weekdays, md = a.monthDays
  if (repeat !== 'weekly' && !isNone(wd)) throw new ToolInputError('weekdays は repeat が weekly のときだけ使います', 'weekdays を外すか repeat を weekly にする')
  if (repeat !== 'monthly' && !isNone(md)) throw new ToolInputError('monthDays は repeat が monthly のときだけ使います', 'monthDays を外すか repeat を monthly にする')
  if (repeat === 'daily') return null
  const list = _list(repeat === 'weekly' ? wd : md)
  const days = cleanDays(repeat, list)
  if (!days || days.split(',').length !== new Set(list).size) {
    throw new ToolInputError(repeat === 'weekly' ? 'weekdays は曜日の番号（0=日・1=月…6=土）の並びで、1つ以上にしてください' : 'monthDays は日（1〜31）と月末の "L" の並びで、1つ以上にしてください',
      repeat === 'weekly' ? '例: 月・木なら [1, 4]' : '例: 1日と15日と月末なら [1, 15, "L"]')
  }
  return days
}

/** add_routine の入力 → 繰り返すチェック表（checklists） */
export function planRoutine(a: Record<string, unknown>, today: string, assign: TaskAssign): Record<string, unknown> {
  const name = planText(a.name, 'name', CL_NAME_MAX)
  const repeat = ROUTINE_REPEATS.find(r => r === a.repeat)
  if (!repeat) throw new ToolInputError('repeat は daily・weekly・monthly のどれかです', '毎日なら daily、曜日で決めるなら weekly と weekdays、日で決めるなら monthly と monthDays')
  const repeatDays = planRepeatDays(repeat, a)
  const times = planTimes(a.times)
  const startDate = _date(a.startDate, 'startDate') ?? today
  if (startDate < today) throw new ToolInputError('startDate は今日以降にしてください', `startDate を ${today} 以降にするか外す`)
  if (assign.assign === 'all' || assign.assign === 'none') throw new ToolInputError('ルーティンの担当は、人（assignee）か誰でも（anyone）だけです', 'assign を外すか anyone にして呼び直す')
  const items = planItems(a.items, 'items', CL_ITEMS_MAX)
  const person = assign.assign === 'person'
  return {
    name, items: items.map((t, i) => ({ id: partId('i_', i), text: t })), repeat, repeatDays, startDate, dueTimes: times, carryOver: a.carryOver === true,
    assign: person ? 'person' : 'anyone', assigneeId: person ? assign.assigneeId : null, assigneeName: person ? assign.assigneeName : null,
  }
}
