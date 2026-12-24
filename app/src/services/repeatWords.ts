// 繰り返しの言葉（自分のみ・全員完了で同じ言い方にする）
import { monthLabel, type Frequency } from '../../../shared/monthRules.js'

const WEEK = '日月火水木金土'
export function repeatWords(start: string, repeat: Frequency): string {
  if (repeat === 'once') return start.replaceAll('-', '/')
  if (repeat === 'daily') return '毎日'
  if (repeat.startsWith('monthly:')) return '毎月 ' + repeat.slice(8).split(',').map(monthLabel).join('・')
  if (repeat.startsWith('weekly:')) return '毎週 ' + repeat.slice(7).split(',').map(n => WEEK[Number(n)]).join('・')
  return '毎週' + WEEK[new Date(start).getUTCDay()] + '曜'
}
