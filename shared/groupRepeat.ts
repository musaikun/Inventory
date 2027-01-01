import { closedOn } from './closedDays.js'
import { personalOn, type Frequency } from './monthRules.js'

/** 全員完了の繰り返しの決まり（UX-001・migration 0069） */
export interface GroupSpan { start: string, repeat: Frequency, end: string | null }

/** その日に回があるか。店の休業日には出さない */
export function groupOn(r: GroupSpan, closed: unknown, date: string): boolean {
  return (!r.end || date <= r.end) && personalOn(r.start, r.repeat, date) && !closedOn(closed, date)
}
/** 終わった繰り返しか（終わる日を決めてあるだけなら、その日までは続いている） */
export const groupEnded = (r: Pick<GroupSpan, 'end'>, today: string): boolean => !!r.end && r.end < today
