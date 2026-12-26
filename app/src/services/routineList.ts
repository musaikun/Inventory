import { onBreak, validBreaks } from '../../../shared/routineBreaks.js'
import { endedBefore, repeatKind, slotsOf, whenLabel } from './checklistSchedule.js'
import { isRecord } from '../composables/configShape.js'

/** 業務管理の「繰り返し」の分け方: 0 稼働中 / 1 停止中（お休みにしたもの）/ 2 終了済み（1回だけで、その日が過ぎたもの・終了日を過ぎたもの） */
export function routineState(cl: unknown, today: string): 0 | 1 | 2 {
  if (!isRecord(cl)) return 0
  if (repeatKind(cl) === 'none' && typeof cl.startDate === 'string' && cl.startDate < today) return 2
  if (endedBefore(cl, today)) return 2
  return cl.paused ? 1 : 0
}
/** 一覧の2行目（例「毎日 10:00 ・ 田中 ・ 3項目 ・ お休み中 12/28まで」） */
export function routineLine(cl: unknown, today: string): string {
  if (!isRecord(cl)) return ''
  const n = Array.isArray(cl.items) ? cl.items.length : 0
  const now = onBreak(cl.breaks, today) && validBreaks(cl.breaks) ? cl.breaks.find(([a, b]) => a <= today && today <= b) : null
  const md = (k: string) => `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))}`
  const from = repeatKind(cl) !== 'none' && typeof cl.startDate === 'string' && cl.startDate > today ? `${md(cl.startDate)}から` : ''
  const until = now ? `お休み中 ${Number(now[1].slice(5, 7))}/${Number(now[1].slice(8, 10))}まで` : ''
  return [from, whenLabel(cl), slotsOf(cl).length > 1 ? `1日${slotsOf(cl).length}回` : '', cl.assign === 'person' ? String(cl.assigneeName ?? '') : '誰でも', n ? `${n}項目` : '', until, typeof cl.endDate === 'string' && cl.endDate ? `${Number(cl.endDate.slice(5, 7))}/${Number(cl.endDate.slice(8, 10))}まで` : ''].filter(Boolean).join(' ・ ')
}
