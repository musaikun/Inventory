// 繰り返しの言葉（自分のみ・全員完了で同じ言い方にする）
import { monthLabel, type Frequency } from '../../../shared/monthRules.js'

const WEEK = '日月火水木金土'
const date = (day: string) => day.replaceAll('-', '/')
/** 1回だけなら日付（期間なら「始まり 〜 終わり」）、繰り返しなら「毎日」など（終わる日があれば「・ …まで」） */
export function repeatWords(start: string, repeat: Frequency, end?: string | null): string {
  if (repeat === 'once') return date(start) + (end && end > start ? ` 〜 ${date(end)}` : '')
  return _rule(start, repeat) + (end ? ` ・ ${date(end)}まで` : '')
}
function _rule(start: string, repeat: Frequency): string {
  if (repeat === 'daily') return '毎日'
  if (repeat.startsWith('monthly:')) return '毎月 ' + repeat.slice(8).split(',').map(monthLabel).join('・')
  if (repeat.startsWith('weekly:')) return '毎週 ' + repeat.slice(7).split(',').map(n => WEEK[Number(n)]).join('・')
  return '毎週' + WEEK[new Date(start).getUTCDay()] + '曜'
}
