// MCP で業務を直す入力を、画面と同じ保存の形に組む（保存はしない・mcpTaskTools.ts／mcpChecklistTools.ts が今の経路の処理を呼ぶ）。
// User 2026-12-16「業務管理でできることは完了と削除以外を MCP で操作、登録可能にして」。
// 完了・削除とその取り消しは組まない。子タスク・チェック項目も「足す・名前を直す」だけ（外すのはアプリで人がする）。
// 画面の直し方: やること（useTasks.js の editTask・setTaskNote・setTaskAssign・updateProgress・startTask）、
// 定期・チェック表（useChecklists.js の saveChecklist・setChecklistPaused）。対応は docs/task-mcp-map.md
import { CL_ITEM_MAX, CL_ITEMS_MAX, CL_NAME_MAX } from './checklistHandler.js'
import type { ChecklistView } from './checklistHandler.js'
import type { TaskBody } from './taskPatch.js'
import { ToolInputError, _date, _str, hasControl } from './mcpToolKit.js'
import { TASK_TEXT_MAX, TASK_STEPS_MAX, ROUTINE_REPEATS, isNone, partId, planText, planNote, planTime, planTimes, planTimeMode, planRepeatDays } from './mcpTaskPlan.js'
import type { TaskAssign } from './mcpTaskPlan.js'

/** 進行中の「待っているもの」の字数（useTasks.js の updateProgress と同じ） */
export const WAIT_NOTE_MAX = 60
export const TASK_CATEGORY = ['prep', 'clean', 'order'] as const

interface Part { id: string, text: string }
const _field = (x: unknown, k: string): unknown => (x && typeof x === 'object' ? Reflect.get(x, k) : undefined)

/** 項目・子タスクの文字（1〜CL_ITEM_MAX 字・改行なし） */
function _partText(v: unknown, name: string): string {
  const text = typeof v === 'string' ? v.trim() : ''
  if (!text || text.length > CL_ITEM_MAX || hasControl(text)) throw new ToolInputError(`${name} は1〜${CL_ITEM_MAX}字の文字にしてください`, '文字を直して呼び直す')
  return text
}

/** 名前を直す（rename は [{ id, text }]） */
function _renameParts(out: Part[], rename: unknown, name: string): void {
  if (isNone(rename)) return
  if (!Array.isArray(rename)) throw new ToolInputError(`rename${name} は [{ id, text }] の並びで指定してください`)
  for (const [i, r] of rename.entries()) {
    const at = out.find(x => x.id === _str(_field(r, 'id')))
    if (!at) throw new ToolInputError(`rename${name}[${i}] の id が見つかりません`, '一覧で今の id を確かめて呼び直す', { ids: out.map(x => ({ id: x.id, text: x.text })) })
    at.text = _partText(_field(r, 'text'), `rename${name}[${i}].text`)
  }
}

/** 足す（add は文字の並び） */
function _addTexts(add: unknown, name: string): string[] {
  if (isNone(add)) return []
  if (!Array.isArray(add)) throw new ToolInputError(`add${name} は文字の並びで指定してください`, '["床を拭く"] のように並びにして呼び直す')
  return add.map((t, i) => _partText(t, `add${name}[${i}]`))
}

/**
 * 項目・子タスクを足す・名前を直す（外さない）。今の並びの id と、済みなどの印はそのまま残す。
 * 変えないなら null
 */
export function editParts<T extends Part>(cur: T[], add: unknown, rename: unknown, o: { name: string, max: number, prefix: 'i_' | 's_', make: (p: Part) => T }): T[] | null {
  if (isNone(add) && isNone(rename)) return null
  const out = cur.map(x => ({ ...x }))
  _renameParts(out, rename, o.name)
  for (const [i, text] of _addTexts(add, o.name).entries()) out.push(o.make({ id: partId(o.prefix, i), text }))
  if (out.length > o.max) throw new ToolInputError(`合わせて${o.max}個までです（今 ${cur.length} 個・足すと ${out.length} 個）`, '足す数を減らして呼び直す')
  return out
}

interface Step { id: string, text: string, done: boolean }
const _steps = (v: unknown[]): Step[] => v.map(x => ({ id: _str(_field(x, 'id')), text: _str(_field(x, 'text')), done: !!_field(x, 'done') }))

/** 直す1件の手元（入力 a・今の1件 cur・今日・変える項目 f） */
interface Edit { a: Record<string, unknown>, cur: TaskBody, today: string, f: Record<string, unknown> }
const _next = (e: Edit, k: keyof TaskBody): unknown => (k in e.f ? e.f[k] : e.cur[k])

/** 日付（やことは今日以降か空文字＝日付なし、進行中・イベントは日付のみ、イベントは過ぎた日も） */
function _editDate(e: Edit, ev: boolean, progress: boolean): void {
  if (!('date' in e.a)) return
  const d = e.a.date === '' && !ev && !progress ? '' : _date(e.a.date, 'date')
  if (d === null) throw new ToolInputError(ev || progress ? 'date は YYYY-MM-DD で指定してください' : 'date は YYYY-MM-DD か空文字（日付なし）で指定してください')
  if (!ev && d && d < e.today) throw new ToolInputError('やることを過ぎた日へは移せません', `date を ${e.today} 以降にする`)
  if (d !== e.cur.date) e.f.date = d
}

/** 始まりの時刻（dueTime・イベントは startTime と呼んでもよい）。null・空文字は外す。省略は undefined */
function _startTime(a: Record<string, unknown>): string | null | undefined {
  if ('startTime' in a && 'dueTime' in a) throw new ToolInputError('startTime と dueTime はどちらか1つにしてください（同じもの）')
  const k = 'startTime' in a ? 'startTime' : 'dueTime'
  return k in a ? planTime(a[k], k) : undefined
}

/** 時刻（dueTime＝イベントでは startTime と同じ・endTime。null で外す）。直した後の値で確かめる */
function _editTimes(e: Edit, progress: boolean): void {
  const { a } = e
  const date = _next(e, 'date')
  const st = _startTime(a)
  const due = st !== undefined ? st : (date === '' || progress ? null : e.cur.dueTime)
  if (due && (progress || !date)) {
    throw new ToolInputError(progress ? '締め切りのあるやること（進行中）に時刻は付けられません（画面と同じ）' : '日付なしのやることに時刻は付けられません', 'dueTime・endTime を外して呼び直す')
  }
  const end = 'endTime' in a ? planTime(a.endTime, 'endTime') : (due ? e.cur.endTime : null)
  if (end && (!due || end <= due)) throw new ToolInputError('endTime は始まりの時刻より後にしてください', 'endTime を直すか外して呼び直す')
  if (due !== e.cur.dueTime) e.f.dueTime = due
  if ((end ?? null) !== (e.cur.endTime ?? null)) e.f.endTime = end ?? null
}

/** 状態: 進行中でないものを始める（今日から済むまで毎日・startTask と同じ）か、進行中⇔待ち。進行中かを返す */
function _editProgress(e: Edit): boolean {
  const { a, cur } = e
  if (a.progress === undefined) return !!cur.progress
  if (a.progress !== 'doing' && a.progress !== 'waiting') throw new ToolInputError('progress は doing（進行中）か waiting（待ち）です')
  if (!cur.progress) {
    if (a.progress !== 'doing') throw new ToolInputError('進行中でないやることを始めるときは progress: "doing" にしてください')
    Object.assign(e.f, { progress: 'doing', waitNote: null, ...(cur.date > e.today ? {} : { date: e.today }) })
  } else if (a.progress !== cur.progress) e.f.progress = a.progress
  return true
}

/** 進行中の「待っているもの」と締め切り（null・"undecided" で未定） */
function _editWaitDeadline(e: Edit, progress: boolean): void {
  const { a } = e
  if (!('waitNote' in a) && !('deadline' in a)) return
  if (!progress) throw new ToolInputError('waitNote・deadline は進行中のやることだけです', '始めるなら progress: "doing" も入れる（今日から済むまで毎日出る）')
  if ('waitNote' in a) {
    const w = isNone(a.waitNote) ? null : _str(a.waitNote).trim()
    if (w !== null && (!w || w.length > WAIT_NOTE_MAX || hasControl(w))) throw new ToolInputError(`waitNote は${WAIT_NOTE_MAX}字までの文字にしてください`)
    e.f.waitNote = w
  }
  if ('deadline' in a) {
    const d = isNone(a.deadline) || a.deadline === 'undecided' ? null : _date(a.deadline, 'deadline')
    const start = _str(_next(e, 'date')) || e.today
    if (d && d < start) throw new ToolInputError(`deadline は始める日（${start}）以降にしてください`)
    e.f.deadline = d
  }
}

/** イベントの終わりの日（endDate・保存は deadline） */
function _editEndDate(e: Edit): void {
  if (!('endDate' in e.a)) return
  const d = isNone(e.a.endDate) ? null : _date(e.a.endDate, 'endDate')
  const start = _str(_next(e, 'date'))
  if (d && d <= start) throw new ToolInputError(`endDate は date（${start}）より後の日にしてください（1日だけなら null）`)
  e.f.deadline = d
}

const _EVENT_NO = ['progress', 'waitNote', 'deadline', 'addSteps', 'renameSteps', 'category', 'timeMode']

/** 種類で持てない項目を断る（イベントは状態・締め切り・子タスク・色を持たない。endDate はイベントだけ） */
function _kindGuard(e: Edit, ev: boolean): void {
  if (e.cur.doneAt) throw new ToolInputError('済んだものは直せません（済みの取り消しはアプリで人がする）')
  if (ev && _EVENT_NO.some(k => k in e.a)) throw new ToolInputError('イベントは progress・waitNote・deadline・子タスク・category・timeMode を持てません', 'イベントの終わりの日は endDate')
  if (!ev && 'endDate' in e.a) throw new ToolInputError('endDate はイベントだけです', 'やることの締め切りは deadline（進行中）')
}

/** 文面・メモ・管理者だけ・色（予定ボードの種類） */
function _editPlain(e: Edit): void {
  const { a, f } = e
  if ('text' in a) f.text = planText(a.text, 'text', TASK_TEXT_MAX)
  if ('note' in a) f.note = planNote(a.note)
  if ('adminsOnly' in a) f.visibility = a.adminsOnly === true ? 'admins' : null
  if ('timeMode' in a) f.timeMode = planTimeMode(a.timeMode)
  if (!('category' in a)) return
  const k = TASK_CATEGORY.find(x => x === a.category) ?? null
  if (!isNone(a.category) && !k) throw new ToolInputError('category は prep（仕込み）・clean（掃除）・order（発注）か null です')
  f.category = k
}

/** update_task の入力 → 変える項目（mergeTaskPatch に渡す changed と値）。cur は今の1件 */
export function planTaskEdit(a: Record<string, unknown>, cur: TaskBody, today: string, assign: TaskAssign | null): { changed: string[], fields: Record<string, unknown> } {
  const ev = cur.category === 'event'
  const e: Edit = { a, cur, today, f: {} }
  _kindGuard(e, ev)
  _editPlain(e)
  const progress = ev ? false : _editProgress(e)
  _editDate(e, ev, progress)
  _editTimes(e, progress)
  if (ev) _editEndDate(e)
  else _editWaitDeadline(e, progress)
  if (assign) Object.assign(e.f, { assign: assign.assign, assigneeId: assign.assigneeId ?? null, assigneeName: assign.assigneeName ?? null })
  const steps = editParts(_steps(cur.steps), a.addSteps, a.renameSteps, { name: 'Steps', max: TASK_STEPS_MAX, prefix: 's_', make: p => ({ ...p, done: false }) })
  if (steps) e.f.steps = steps
  const changed = Object.keys(e.f)
  if (!changed.length) throw new ToolInputError('変えるものがありません', '直したい項目（text・date など）を入れて呼び直す')
  return { changed, fields: e.f }
}

/** 繰り返し（種類・曜日・日）。変えたら予定を数え始める日を今日にする（過去の「手つかず」を作り直さない・saveChecklist と同じ） */
function _editRepeat(a: Record<string, unknown>, cur: ChecklistView, today: string, next: Record<string, unknown>): void {
  if (!('repeat' in a) && !('weekdays' in a) && !('monthDays' in a)) return
  const repeat = 'repeat' in a ? ROUTINE_REPEATS.find(r => r === a.repeat) : cur.repeat
  if (!repeat || repeat === 'none') throw new ToolInputError('repeat は daily・weekly・monthly のどれかです')
  const same = repeat === cur.repeat && !('weekdays' in a) && !('monthDays' in a)
  const days = same ? cur.repeatDays : planRepeatDays(repeat, a)
  if (repeat !== cur.repeat || days !== cur.repeatDays) Object.assign(next, { repeat, repeatDays: days, startDate: cur.startDate > today ? cur.startDate : today })
}

const _ROUTINE_ONLY = ['repeat', 'weekdays', 'monthDays', 'paused', 'carryOver']

/** update_checklist の入力 → 保存する1件（今の表に重ねる・前に見ていた版を付ける） */
export function planChecklistEdit(a: Record<string, unknown>, cur: ChecklistView, today: string, assign: TaskAssign | null): Record<string, unknown> {
  const routine = cur.repeat !== 'none'
  if (!routine && _ROUTINE_ONLY.some(k => k in a)) throw new ToolInputError('その日1回のチェック表は繰り返し・お休み・持ち越しを持てません（画面と同じ）', '繰り返すなら add_routine で新しく作る')
  if (assign && assign.assign !== 'person' && assign.assign !== 'anyone') throw new ToolInputError('チェック表・繰り返しの担当は、人（assignee）か誰でも（anyone）だけです')
  const next: Record<string, unknown> = { ...cur, baseUpdatedAt: cur.updatedAt }
  if ('name' in a) next.name = planText(a.name, 'name', CL_NAME_MAX)
  const items = editParts(cur.items, a.addItems, a.renameItems, { name: 'Items', max: CL_ITEMS_MAX, prefix: 'i_', make: p => p })
  if (items) next.items = items
  if ('times' in a) next.dueTimes = planTimes(a.times)
  if (routine) _editRepeat(a, cur, today, next)
  if ('startDate' in a) {
    const d = _date(a.startDate, 'startDate')
    if (!d || d < today) throw new ToolInputError('startDate は今日以降の YYYY-MM-DD にしてください')
    next.startDate = d
  }
  if ('paused' in a) next.paused = a.paused === true
  if ('carryOver' in a) next.carryOver = a.carryOver === true
  if (assign) Object.assign(next, { assign: assign.assign, assigneeId: assign.assigneeId ?? null, assigneeName: assign.assigneeName ?? null })
  return next
}
