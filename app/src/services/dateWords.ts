/**
 * 業務名に入った日付の言葉を1つ見つける（UX-001・User 2026-12-26）。
 * 「明日の仕込み」のように名前の一部のこともあるので、ここでは見つけるだけ。使うかは画面の候補ボタンで人が決める。
 * 時刻は timeWord。担当者の名前は、お客さんの名前と紛れるので見ない。端末の状態に依らない純粋な関数
 */
import { localDateKey } from '../utils/localDate.js'

export type DateWord = ({ kind: 'day', day: string } | { kind: 'daily' } | { kind: 'weekly', weekdays: number[] }) & { rest: string }
type Hit = { kind: 'day', day: string } | { kind: 'daily' } | { kind: 'weekly', weekdays: number[] }

const WEEK = '日月火水木金土'
const D = `[${WEEK}]`
const at = (key: string) => new Date(`${key}T12:00:00`)
const add = (key: string, n: number) => { const d = at(key); d.setDate(d.getDate() + n); return localDateKey(d) }
/** 実在する日だけ（2/30 などは null） */
function ymd(y: number, m: number, d: number): string | null {
  const x = new Date(y, m - 1, d, 12)
  return x.getFullYear() === y && x.getMonth() === m - 1 && x.getDate() === d ? localDateKey(x) : null
}
const day = (key: string | null, today: string): Hit | null => (key && key >= today ? { kind: 'day', day: key } : null)
const NEAR: Record<string, number> = { 今日: 0, 本日: 0, 明日: 1, あした: 1, 明後日: 2, あさって: 2, 明々後日: 3, 明明後日: 3, しあさって: 3 }

interface Rule { re: RegExp, not?: RegExp, read: (m: RegExpExecArray, today: string) => Hit | null }   // not: 直前がこれなら日付ではない
const RULES: readonly Rule[] = [
  { re: /毎日(?!新聞)/g, read: () => ({ kind: 'daily' }) },
  // 「毎週月・木曜」「毎週月曜・木曜」「毎週土日」。「毎週火曜水やり」の水、「毎週金庫の確認」の金は拾わない
  { re: new RegExp(`毎週の?((?:${D}[・、,と]?)*${D}曜日?(?:[・、,と](?:${D}[・、,と]?)*${D}曜日?)*|${D}(?:[・、,]?${D})+(?=$|[\\sにはの、,]))`, 'g'),
    read: m => ({ kind: 'weekly', weekdays: [...new Set([...(m[1] ?? '').replace(/曜日?/g, '')].map(c => WEEK.indexOf(c)).filter(i => i >= 0))].sort() }) },
  { re: /明々後日|明明後日|しあさって|明後日|あさって|明日(?!葉)|あした(?!ば)|今日|本日/g, read: (m, today) => { const n = NEAR[m[0]]; return n === undefined ? null : day(add(today, n), today) } },
  { re: /(\d{1,3})(日|週間)後/g, not: /\d$/, read: (m, today) => day(add(today, Number(m[1]) * (m[2] === '日' ? 1 : 7)), today) },
  // 週は月曜から数える（「来週の日曜」は来週の終わり）
  { re: new RegExp(`(今週|来週|再来週)の?(${D})曜日?`, 'g'), not: /再$/, read: (m, today) => {
    const week = m[1] === '今週' ? 0 : m[1] === '来週' ? 1 : 2, mon = add(today, -((at(today).getDay() + 6) % 7))
    return day(add(mon, week * 7 + (WEEK.indexOf(m[2] ?? '') + 6) % 7), today)
  } },
  // 曜日だけ: 次に来る日。今日と同じ曜日なら来週（今日は初めから選ばれている）
  { re: new RegExp(`(?:今度の|次の)?(${D})曜日?(?![〜~・、,と]${D}|から${D}曜)`, 'g'), not: new RegExp(`(?:第[\\d一二三四五]|最終|隔週の?|毎週の?|毎月の?|先週の?|今週の?|前の|定休|[〜~・、,と]|${D})$`),
    read: (m, today) => day(add(today, (WEEK.indexOf(m[1] ?? '') - at(today).getDay() + 6) % 7 + 1), today) },
  { re: /(?:(\d{4})[/年])?(\d{1,2})(?:\/(\d{1,2})(?![\d/個本枚缶玉量カ])|月(\d{1,2})日)(?:[（(][日月火水木金土][)）])?/g, not: /[\d/.]$/, read: (m, today) => {
    const slash = m[3] !== undefined, mo = Number(m[2]), d = Number(slash ? m[3] : m[4]), y = Number(today.slice(0, 4))
    if (m[1]) return day(ymd(Number(m[1]), mo, d), today)
    const now = ymd(y, mo, d)
    return day(now && now >= today ? now : ymd(y + 1, mo, d), today)
  } },
  // 「5日」。「3日分」「5日間」「1日3回」「3日目」は日付ではない
  { re: /(\d{1,2})日(?!後|間|前|分|目|以|中|おき|ごと|毎|に?[\d一二三四五])(?:[（(][日月火水木金土][)）])?/g, not: /[\d月/第中.]$/, read: (m, today) => {
    const t = at(today)
    for (let i = 0; i < 3; i++) {   // 今月に無い・過ぎた日は、次にある月
      const x = new Date(t.getFullYear(), t.getMonth() + i, 1), key = ymd(x.getFullYear(), x.getMonth() + 1, Number(m[1]))
      if (key && key >= today) return day(key, today)
    }
    return null
  } },
]
// 言葉と一緒に消すつなぎ。「明日にんじん」「明日のり」「明日中華」を壊さないよう、後ろがひらがな・別の語なら残す
const TAIL = /^(?:までに|まで|中に|中(?=$|\s)|[にはの、](?=$|[^ぁ-ん])|の(?=[おご]))/

/** 言葉（i〜end）と、後ろのつなぎを除いた名前 */
export const cutWord = (text: string, i: number, end: number): string =>
  `${text.slice(0, i).trimEnd()} ${text.slice(end).replace(TAIL, '').trimStart()}`.trim()

/** 一番前にある日付の言葉。rest はその言葉を除いた名前（「から」が続くときは意味が変わるので除かない） */
export function findDateWord(text: string, today: string): DateWord | null {
  const s = text.replace(/[０-９／]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0))   // 長さは変わらない
  let best: { i: number, end: number, hit: Hit } | null = null
  for (const r of RULES) {
    for (const m of s.matchAll(r.re)) {
      if (r.not?.test(s.slice(0, m.index))) continue
      const hit = r.read(m, today)
      if (!hit) continue
      const end = m.index + m[0].length
      if (!best || m.index < best.i || (m.index === best.i && end > best.end)) best = { i: m.index, end, hit }
      break
    }
  }
  if (!best) return null
  const rest = /^から/.test(text.slice(best.end)) ? text : cutWord(text, best.i, best.end)
  return { ...best.hit, rest }
}

/** 候補ボタンの文字。日付はいつも添える（「金曜」が今週か来週かで迷わせない）。遠い日は年も */
export function dateWordLabel(w: DateWord, today: string): string {
  if (w.kind === 'daily') return '毎日にする'
  if (w.kind === 'weekly') return `毎週 ${w.weekdays.map(i => WEEK[i]).join('・')}にする`
  const d = at(w.day), far = w.day.slice(0, 4) !== today.slice(0, 4) && d.getTime() - at(today).getTime() > 90 * 86400_000
  return `${far ? `${d.getFullYear()}/` : ''}${d.getMonth() + 1}/${d.getDate()}（${WEEK[d.getDay()]}）にする`
}
