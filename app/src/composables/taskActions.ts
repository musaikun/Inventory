// 登録した業務の早い操作（明日にする・定期にする・コピー・削除）。長押しのメニューと詳細の画面が同じものを使う（UX-001・User 2026-12-28）
import { addTask, canEditTask, canRemoveTask, editTask, finishProgress, reopenProgress, undoDone, isAutoTask, isEvent, removeTask, restoreTask, taskById, type Task } from './useTasks.js'
import { canEditChecklists, removeChecklist, saveChecklist, CL_NAME_MAX } from './useChecklists.js'
import { can, staffNames } from './useAuth.js'
import { isMeId } from './useDeviceId.js'
import { reminderOk, taskOptions } from './taskFeatures.js'
import { askConfirm, askText, notify } from './askConfirm.js'
import { offerUndoBar } from './undoBar.js'
import { whoOfTask } from './taskFormState'
import { WEEK } from './useTaskRepeat.js'
import { localDateKey } from '../utils/localDate.js'

const _at = (day: string, add = 0) => { const [y = 0, m = 1, d = 1] = day.split('-').map(Number); return new Date(y, m - 1, d + add) }
/** 次の日 */
export const dayAfter = (day: string): string => localDateKey(_at(day, 1))
const _tomorrow = () => dayAfter(localDateKey())
const _plain = (t: Task) => !t.kind && !t.doneAt && !t.deletedAt && !isEvent(t) && !isAutoTask(t)
/** 長押しのメニューを出す業務か（アプリが作ったもの・参加申請・予定・済みは出さない） */
export const hasTaskMenu = (t: Task | null | undefined): boolean => !!t && _plain(t)

/** 明日にできるか。進行中と、締め切りを過ぎてしまうものは日付を編集で直す */
export const canTomorrow = (t: Task): boolean =>
  _plain(t) && !t.progress && t.date !== _tomorrow() && (!t.deadline || t.deadline >= _tomorrow()) && canEditTask(t)
export function toTomorrow(t: Task): boolean {
  const { date, dueTime, endTime } = t
  if (!canTomorrow(t) || !editTask(t.id, { date: _tomorrow() })) return false
  offerUndoBar('明日にしました', () => editTask(t.id, { date, dueTime, endTime }))
  return true
}

/** いつかの業務を今日にする（明日にする、の代わり） */
export const canToday = (t: Task): boolean => _plain(t) && !t.progress && t.date === '' && canEditTask(t)
export function toToday(t: Task): boolean {
  const { date, dueTime, endTime } = t
  if (!canToday(t) || !editTask(t.id, { date: localDateKey() })) return false
  offerUndoBar('今日にしました', () => editTask(t.id, { date, dueTime, endTime }))
  return true
}
/** 進行中を済みにする。子タスクが残っていれば確かめる（User 2026-12-07） */
export async function finishWork(t: Task): Promise<boolean> {
  const left = (t.steps ?? []).filter(s => !s.done).length
  if (left && !await askConfirm({ title: '子タスクが終わっていません', body: `子タスクが ${left}件 残っています。このまま済みにしますか？`, ok: '済みにする' })) return false
  if (!finishProgress(t.id)) return false
  offerUndoBar('済みにしました', () => reopenProgress(t.id))
  return true
}
/** 済みを取り消す（理由は任意・済みの記録は消さず「取り消した」を足す・User 2026-12-07） */
export async function undoDoneWork(t: Task): Promise<void> {
  const v = await askText({
    title: '済みを取り消す', body: `「${t.text}」を${t.progress ? '進行中' : 'まだの業務'}に戻します。済みにした記録と取り消した記録は、変更の履歴に残ります。`,
    placeholder: '理由（書かなくてもかまいません）', maxLength: 100, allowEmpty: true, ok: '取り消す',
  })
  if (v !== null && !undoDone(t.id, v)) void notify('この業務は取り消せません')
}

/** 定期にできるか。定期で持てないもの（進行中・締め切り・管理者だけ・全員完了・長い名前）は出さない */
export const canRepeat = (t: Task): boolean =>
  _plain(t) && !t.progress && !t.deadline && !t.visibility && ['anyone', 'person'].includes(t.assign ?? 'anyone')
  && t.text.length <= CL_NAME_MAX && canEditChecklists.value && canRemoveTask(t)
export interface RepeatChoice { repeat: 'daily' | 'weekly' | 'monthly', days: string | null, label: string }
/** 候補は業務の日付から。過ぎた日・日付なしは今日から（今日の分が消えないように） */
export function repeatChoices(t: Task): RepeatChoice[] {
  const d = _at(_first(t))
  return [
    { repeat: 'daily', days: null, label: '毎日' },
    { repeat: 'weekly', days: String(d.getDay()), label: `毎週 ${WEEK[d.getDay()]}曜` },
    { repeat: 'monthly', days: String(d.getDate()), label: `毎月 ${d.getDate()}日` },
  ]
}
const _first = (t: Task) => { const today = localDateKey(); return t.date > today ? t.date : today }
/** 定期を作ってから、元の業務を消す（二重に残さない）。made は、元の業務を消す前に新しい定期の id を受け取る。作れなければ投げ、元の業務はそのまま */
export async function makeRepeat(t: Task, c: RepeatChoice, made?: (id: string) => void): Promise<void> {
  const cl = await saveChecklist({
    name: t.text, items: (t.steps ?? []).map(s => ({ text: s.text })), repeat: c.repeat, repeatDays: c.days, startDate: _first(t), dueTimes: t.dueTime ? [t.dueTime] : [],
    ...(t.assign === 'person' ? { assign: 'person', assigneeId: t.assigneeId, assigneeName: t.assigneeName } : { assign: 'anyone', assigneeId: null, assigneeName: null }),
  })
  made?.(cl.id)
  removeTask(t.id)
  offerUndoBar(`${c.label}の繰り返しにしました`, async () => {
    restoreTask(t.id)
    try { await removeChecklist(cl.id) } catch { offerUndoBar('繰り返しを消せませんでした', () => removeChecklist(cl.id).catch(() => undefined), 'もう一度') }
  })
}

/** 自分へのリマインドを付けられるか（対応したサーバーのときだけ） */
export const canRemind = (t: Task): boolean => reminderOk.value && _plain(t)

export function deleteTask(t: Task): boolean {
  if (!removeTask(t.id)) return false
  offerUndoBar('削除しました', () => restoreTask(t.id))
  return true
}

export const canCopy = (t: Task): boolean => _plain(t) && !!t.date && !t.progress && can('task.create')
export const copyWho = (t: Task): string => whoOfTask(t)
/** 担当をそのまま写す（「誰でも」「未定」を「全員」に変えない） */
export const sameAssign = (t: Task) => (t.assign === 'person' ? { mode: 'person', id: t.assigneeId, name: t.assigneeName || '' } : { mode: whoOfTask(t) })
export const copySub = (t: Task): string => [t.dueTime, t.assign === 'person' ? t.assigneeName : ''].filter(Boolean).join(' ・ ')
export function copyTask(id: string, { dates, who }: { dates: string[], who: string }): number {
  const x = taskById(id)
  if (!x) return 0
  const pid = who.startsWith('p:') ? who.slice(2) : null
  const assign = who === copyWho(x) ? sameAssign(x) : who === 'anyone' || who === 'none' ? { mode: who } : pid ? { mode: 'person', id: pid, name: staffNames.value.find(p => p.id === pid)?.name || x.assigneeName || '' } : { mode: staffNames.value.some(p => !p.owner) ? 'all' : 'anyone' }
  for (const d of dates) addTask(d, x.text, assign, x.dueTime || null, { visibility: x.visibility || null, note: x.note || '', endTime: x.endTime, ...(taskOptions.value ? { timeMode: x.timeMode ?? null, notifyDone: !!x.notifyDone && isMeId(x.createdById) } : {}) })
  return dates.length
}
