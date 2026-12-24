import { validBreaks, onBreak } from './routineBreaks.js'

/**
 * 店の休業日（UX-001）。
 * - week: [この日から, 休む曜日 '0,3'（無しは ''）] を古い順に。曜日を変えても、過ぎた日は前の決まりのまま
 * - dates: 臨時の休み [開始, 終了]
 */
export interface ClosedDays { week: [string, string][], dates: [string, string][] }
export const CLOSED_MAX = 100

function _week(v: unknown): v is [string, string][] {
  if (!Array.isArray(v) || v.length > CLOSED_MAX) return false
  let last = ''
  return v.every((x: unknown) => {
    if (!Array.isArray(x) || x.length !== 2) return false
    const from: unknown = x[0], days: unknown = x[1]
    if (typeof from !== 'string' || !validBreaks([[from, from]]) || from <= last) return false
    last = from
    return typeof days === 'string' && /^([0-6](,[0-6])*)?$/.test(days)
  })
}

export function validClosed(v: unknown): v is ClosedDays {
  return typeof v === 'object' && v !== null && 'week' in v && 'dates' in v && _week(v.week) && validBreaks(v.dates)
}
/** その日に効いている休みの曜日（'0,3'） */
export function closedWeek(v: unknown, date: string): string {
  return validClosed(v) ? v.week.filter(([from]) => from <= date).at(-1)?.[1] ?? '' : ''
}
export function closedOn(v: unknown, date: string): boolean {
  if (!validClosed(v)) return false
  return onBreak(v.dates, date) || closedWeek(v, date).split(',').includes(String(new Date(`${date}T00:00:00Z`).getUTCDay()))
}
/** 今日からの休みの曜日を変える（今日より後に始まる決まりは置き換える） */
export function withWeek(v: ClosedDays, today: string, days: string): ClosedDays {
  return { ...v, week: [...v.week.filter(([from]) => from < today), [today, days]] }
}
