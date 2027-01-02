/**
 * ホームの今日の一番上に出す「進行中」（UX-001・User 2027-01-01）。
 * 「作業を開始」した業務（先の日の分も）と、何日も続く業務（終わる日のあるもの）を1つの欄にまとめる。
 * 1行は「いつから → 期限や予定日 → 経過」と、サブタスク・期限のバー（homeBars）。待っているものは後ろ
 */
import type { HomeRow } from './homeStatus.js'
import type { Task } from '../composables/taskShape.js'
import { isWaiting, waitWords } from './taskFlow.js'
import { homeBars, isLong } from './homeBars.js'

export interface WorkingRow { r: HomeRow, lead: string, time: string, tone: string, sub: string, wait: boolean }

const WEEK = ['日', '月', '火', '水', '木', '金', '土']
const md = (d: string): string => `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}`

/** 先の日の業務で、もう始めたもの。時刻はその日のものなので、今日の遅れに数えないよう外す */
export const startedAhead = (tasks: readonly Task[], today: string): Task[] =>
  tasks.filter(t => t.startedAt && !t.doneAt && !t.progress && t.date > today).map(t => ({ ...t, dueTime: null, endTime: null }))

/** いつから（日付だけのものは「今日から」「3日前から」） */
export function sinceWords(at: string, now: number): string {
  const from = new Date(at.length === 10 ? `${at}T00:00:00` : at).getTime(), m = Math.floor((now - from) / 60_000)
  if (!Number.isFinite(m)) return ''
  if (at.length === 10 && m < 1440) return '今日から'
  return m < 1 ? 'たった今から' : m < 60 ? `${m}分前から` : m < 1440 ? `${Math.floor(m / 60)}時間前から` : `${Math.floor(m / 1440)}日前から`
}

/** 期限・予定の日。今日のものは時刻だけ */
function _when(r: HomeRow, t: Task, today: string): string {
  if (r.tag) return r.tag.label
  if (!t.progress && t.date > today) return `予定 ${md(t.date)}（${WEEK[new Date(`${t.date}T00:00:00`).getDay()]}）`
  return t.deadline ? `${md(t.deadline)}まで` : r.words ?? ''
}

export function workingRows(rows: readonly HomeRow[], o: { today: string, now: number, taskOf: (id: string) => Task | undefined, who: (r: HomeRow) => string }): WorkingRow[] {
  const out = rows.flatMap((r): (WorkingRow & { at: string })[] => {
    const t = 'id' in r.ref ? o.taskOf(r.ref.id) : undefined
    if (!t || !(isLong(t) || t.startedAt)) return []
    const bar = homeBars(t, o.today).some(b => b.k === 'due')   // 期限のバーがあれば、同じことを言葉で繰り返さない
    const at = t.startedAt || t.date || (t.createdAt ?? ''), wait = isWaiting(t)
    return [{
      r, at, wait, time: bar && r.tag?.k !== 'late' ? r.words ?? '' : _when(r, t, o.today), tone: bar && r.tag?.k !== 'late' ? '' : r.tag?.k ?? '', sub: r.note,
      lead: wait ? waitWords(t) : [o.who(r), bar && !t.startedAt ? '' : sinceWords(at, o.now)].filter(Boolean).join('・'),
    }]
  })
  return out.sort((a, b) => Number(a.wait) - Number(b.wait) || b.at.localeCompare(a.at)).map(({ at, ...x }) => x)
}
