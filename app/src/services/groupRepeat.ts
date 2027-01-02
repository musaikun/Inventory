// 全員完了の繰り返し（UX-001・0069）: 受け取った決まりの確かめと、これまでの回・先の回
import { isRecord } from '../composables/configShape.js'
import { frequency } from '../../../shared/monthRules.js'
import { groupOn, type GroupSpan } from '../../../shared/groupRepeat.js'
import { hasDetails, type DetailFields } from './ownDetails.js'
import { utcDateKey } from '../../../shared/dateKey.js'

export interface GroupRule extends GroupSpan, DetailFields { id: string, text: string, version: number, editable: boolean, ids?: string[] }

export function isRule(v: unknown): v is GroupRule {
  return isRecord(v) && typeof v.id === 'string' && typeof v.text === 'string' && typeof v.start === 'string' && frequency(v.repeat) &&
    (v.end === null || typeof v.end === 'string') && typeof v.version === 'number' && typeof v.editable === 'boolean' && hasDetails(v) &&
    (v.ids === undefined || (Array.isArray(v.ids) && v.ids.every((x: unknown) => typeof x === 'string')))
}

const shift = (day: string, n: number) => utcDateKey(Date.parse(day) + n * 86400_000)
/** 今日までの30日にあった回（新しい順）。誰も付けなかった回は 0%。今日の回は全員が終えるまで入れない */
export function pastDays(rule: GroupRule, closed: unknown, items: readonly { rule?: string, day: string, percent: number }[], today: string): { day: string, percent: number }[] {
  const got = new Map(items.filter(t => t.rule === rule.id).map(t => [t.day, t.percent]))
  const out: { day: string, percent: number }[] = []
  for (let i = 0; i < 30; i++) {
    const day = shift(today, -i), percent = got.get(day)
    if (percent !== undefined && (i || percent === 100)) out.push({ day, percent })
    else if (i && percent === undefined && groupOn(rule, closed, day)) out.push({ day, percent: 0 })
  }
  return out
}
