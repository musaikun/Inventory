/**
 * 業務名に入った時刻の言葉を1つ見つける（UX-001・User 2026-12-26）。日付（dateWords）と同じく、見つけるだけで決めない。
 * 「3時」のように午前か午後か分からないものは、両方を返して人が選ぶ
 */
import { cutWord } from './dateWords.js'

export interface TimeWord { time: string, end: string, from: boolean, rest: string }   // from = 「から」。それ以外は「までに」

const HM = '(午前|午後|お昼|昼|朝|夕方|夜)?の?(?:(\\d{1,2})時(?:(半)|(\\d{1,2})分)?|(\\d{1,2}):(\\d{2}))'
const NOT_AFTER = '(?!\\d|間|点|短|期|代|給|差|制|刻|限|計|前|過ぎ|すぎ|おき|ごと|毎|希釈)'
const WORD = new RegExp(`${HM}${NOT_AFTER}(?:(?:から|[〜~ー-])\\s*${HM}${NOT_AFTER}(?:までに|まで)?)?`, 'g')
const NOON = /正午(?!過ぎ|すぎ|前)/

const hm = (h: number, m: number) => `${String(h).padStart(2, '0')}:${String(m).padStart(2, '0')}`
/** 時刻の候補（24時間）。言い方で決まれば1つ、決まらなければ2つ。昼間にありそうな方を先に。成り立たなければ空 */
function options(g: readonly (string | undefined)[]): string[] {
  const part = g[0], raw = g[1] ?? g[4] ?? '', h = Number(raw), m = g[2] ? 30 : Number(g[3] ?? g[5] ?? 0)
  if (!raw || h > 23 || m > 59) return []
  const byPart = part ? PARTS.get(part) : undefined
  if (byPart) return byPart(h, m)
  if (h === 0 || h >= 12 || raw.startsWith('0')) return [hm(h, m)]
  return h < 6 ? [hm(h + 12, m), hm(h, m)] : [hm(h, m), hm(h + 12, m)]
}

/** from〜to 時なら午後、12 時より後ならそのまま */
const _pm = (from: number, to: number) => (h: number, m: number): string[] => (h >= from && h <= to ? [hm(h % 12 + 12, m)] : h > 12 ? [hm(h, m)] : [])
/** 昼・お昼: 11 時はそのまま、12〜4 時は午後、13〜16 時はそのまま */
const _noon = (h: number, m: number): string[] => (h === 11 ? [hm(h, m)] : [12, 1, 2, 3, 4].includes(h) ? [hm(h % 12 + 12, m)] : h > 12 && h < 17 ? [hm(h, m)] : [])
/** 午前・午後などの言葉ごとの読み方 */
const PARTS = new Map<string, (h: number, m: number) => string[]>([
  ['午前', (h, m) => (h <= 12 ? [hm(h % 12, m)] : [])],
  ['午後', _pm(0, 12)],
  ['朝', (h, m) => (h >= 3 && h <= 11 ? [hm(h, m)] : [])],
  ['昼', _noon], ['お昼', _noon],
  ['夕方', _pm(3, 7)],
  ['夜', _pm(5, 11)],
])

export function findTimeWord(text: string): TimeWord[] {
  const s = text.replace(/[０-９：]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xfee0))   // 長さは変わらない
  for (const m of s.matchAll(WORD)) {
    if (/[\d:/.第]$/.test(s.slice(0, m.index))) continue
    const starts = options(m.slice(1, 7)), ends = options(m.slice(7, 13)), ranged = !!(m[8] ?? m[11])
    const at = m.index + m[0].length
    const mark = ranged ? null : /^(?:頃|ごろ|ころ)?(までに|まで|から)?/.exec(s.slice(at))
    const rest = cutWord(text, m.index, at + (mark?.[0].length ?? 0))
    const out = starts.flatMap((time): TimeWord[] => {
      if (!ranged) return [{ time, end: '', from: mark?.[1] === 'から', rest }]
      const end = [...ends].sort().find(e => e > time)
      return end ? [{ time, end, from: true, rest }] : []
    })
    if (out.length) return out
  }
  const n = NOON.exec(s)
  if (!n) return []
  const mark = /^(までに|まで|から)?/.exec(s.slice(n.index + 2))
  return [{ time: '12:00', end: '', from: mark?.[1] === 'から', rest: cutWord(text, n.index, n.index + 2 + (mark?.[0].length ?? 0)) }]
}

/** 候補ボタンの文字。意味（までに・から）を持てない登録では時刻だけ */
export function timeWordLabel(w: TimeWord, meaning: boolean): string {
  const f = (t: string) => t.replace(/^0/, '')
  return `${f(w.time)}${w.end ? `〜${f(w.end)}` : !meaning ? '' : w.from ? 'から' : 'まで'}にする`
}
