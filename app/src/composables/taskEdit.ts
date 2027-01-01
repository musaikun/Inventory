// やることを直すときに、渡された値から直す欄を作る（useTasks の editTask から分けた）
import { isAdmin } from './useAuth.js'
import { timeModeOf } from '../../../shared/taskTime.js'
import { TASK_TEXT_MAX, TASK_CATEGORIES, dateOk as _dateOk, timeOrNull as _time } from '../services/taskFields'
import type { Task } from './taskShape'

export type TaskEdit = { text?: unknown, date?: unknown, dueTime?: unknown, visibility?: unknown, endTime?: unknown, category?: unknown, timeMode?: unknown, notifyDone?: unknown }
/** 文面・日付・時刻（直せない値なら null） */
export function editBasics({ text, date, dueTime }: TaskEdit): Partial<Task> | null {
  const fields: Partial<Task> = {}
  if (text !== undefined) {
    const body = String(text ?? '').trim().slice(0, TASK_TEXT_MAX)
    if (!body) return null
    fields.text = body
  }
  if (date !== undefined) {
    if (!_dateOk(date) || typeof date !== 'string') return null
    fields.date = date
    if (date === '') fields.dueTime = null   // いつかに時刻は持たせない
  }
  if (dueTime !== undefined && fields.date !== '') fields.dueTime = _time(dueTime)
  return fields
}
/** 見せる相手・種類・終わりの時刻・時刻の形・済んだら知らせる */
export function editExtras(t: Task, fields: Partial<Task>, { visibility, endTime, category, timeMode, notifyDone }: TaskEdit): void {
  if (visibility !== undefined && isAdmin.value) fields.visibility = visibility === 'admins' ? 'admins' : null
  if (category !== undefined) fields.category = typeof category === 'string' && TASK_CATEGORIES.includes(category) ? category : null
  // 終わりの時刻は始まりより後のときだけ。時刻を外したら終わりも外す
  const start = 'dueTime' in fields ? fields.dueTime : t.dueTime
  const end = endTime !== undefined ? _time(endTime) : (t.endTime ?? null)
  fields.endTime = start && end && end > start ? end : null
  if (timeMode !== undefined) fields.timeMode = timeModeOf(timeMode, start, fields.endTime)
  if (notifyDone !== undefined) fields.notifyDone = notifyDone === true
}
