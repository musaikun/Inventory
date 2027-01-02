// 登録した業務の早い操作（日付を変える・定期にする・コピー・削除）。長押しのメニューと詳細の画面が同じものを使う（UX-001・User 2026-12-28）
import { addTask, canEditTask, canRemoveTask, editTask, finishProgress, reopenProgress, undoDone, isAutoTask, isEvent, removeTask, restoreTask, taskById, toggleTask, type Task } from './useTasks.js'
import { canEditChecklists, removeChecklist, saveChecklist, CL_NAME_MAX } from './useChecklists.js'
import { can, staffNames } from './useAuth.js'
import { isMeId } from './useDeviceId.js'
import { reminderOk, taskOptions } from './taskFeatures.js'
import { askConfirm, askText, notify } from './askConfirm.js'
import { offerUndoBar } from './undoBar.js'
import { dayWords, whoOfTask } from './taskFormState'
import { WEEK } from './useTaskRepeat.js'
import { localDateKey } from '../utils/localDate.js'

const _at = (day: string) => { const [y = 0, m = 1, d = 1] = day.split('-').map(Number); return new Date(y, m - 1, d) }
const _plain = (t: Task) => !t.kind && !t.doneAt && !t.deletedAt && !isEvent(t) && !isAutoTask(t)
/** 長押しのメニューを出す業務か（アプリが作ったもの・参加申請・予定・済みは出さない） */
export const hasTaskMenu = (t: Task | null | undefined): boolean => !!t && _plain(t)

/** 日付を変えられるか（進行中は期限で持つので、編集で直す） */
export const canMoveDay = (t: Task): boolean => _plain(t) && !t.progress && canEditTask(t)
/** 日付を変える（'' はいつか）。できなければ理由を返す */
export function moveDay(t: Task, day: string): string {
  const { date, dueTime, endTime, timeMode } = t
  if (day === date) return ''
  if (day && t.deadline && day > t.deadline) return `終わる日（${dayWords(localDateKey(), t.deadline)}）より後にはできません。期間は「編集」で変えられます`
  if (!canMoveDay(t) || !editTask(t.id, { date: day })) return '日付を変えられませんでした'
  offerUndoBar(`${dayWords(localDateKey(), day)}にしました`, () => editTask(t.id, { date, dueTime, endTime, timeMode }))
  return ''
}
/** 済みにする前に、サブタスクが残っていれば確かめる（User 2026-12-07）。「全員」は自分の分だけなので訊かない */
export async function okToFinish(t: { text: string, assign?: string | null, steps?: readonly { done: boolean }[] | null }): Promise<boolean> {
  const left = t.assign === 'all' ? 0 : (t.steps ?? []).filter(s => !s.done).length
  return !left || askConfirm({ title: 'サブタスクが終わっていません', body: `「${t.text}」のサブタスクが ${left}件 残っています。このまま済みにしますか？`, ok: '済みにする' })
}
/** 詳細から済みにする */
export async function finishWork(t: Task): Promise<boolean> {
  if (!await okToFinish(t)) return false
  if (!t.progress) return !!toggleTask(t.id)
  if (!finishProgress(t.id)) return false
  offerUndoBar('済みにしました', () => reopenProgress(t.id))
  return true
}
/** 済みを取り消す（理由は任意・済みの記録は消さず「取り消した」を足す・User 2026-12-07） */
export async function undoDoneWork(t: Task): Promise<void> {
  const v = await askText({
    title: '済みを戻しますか？', body: `「${t.text}」を${t.progress ? '進行中' : 'まだの業務'}に戻します。済みにした記録と取り消した記録は、変更の履歴に残ります。`,
    placeholder: '理由（書かなくてもかまいません）', maxLength: 100, allowEmpty: true, ok: '済みを戻す',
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
  for (const d of dates) addTask(d, x.text, assign, x.dueTime || null, { visibility: x.visibility || null, note: x.note || '', endTime: x.endTime, steps: (x.steps ?? []).map(s => ({ text: s.text })), ...(taskOptions.value ? { timeMode: x.timeMode ?? null, notifyDone: !!x.notifyDone && isMeId(x.createdById) } : {}) })
  return dates.length
}
