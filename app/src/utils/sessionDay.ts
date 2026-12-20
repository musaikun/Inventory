// ホームの開始シート・設定の下で使う、日時の短い書き方と今日の発注日（SessionListPage から分けた）
import { hasSchedule, scheduleName } from '../services/orderScheduleUtil.js'
import { isRecord } from '../composables/configShape'

const WEEK = ['日', '月', '火', '水', '木', '金', '土']

/** 開始時刻を「11/3 07:04」に。読めなければ空（null は Date と同じく 0 として読む） */
export function startedLabel(iso: unknown): string {
  const d = new Date(typeof iso === 'string' || typeof iso === 'number' ? iso : iso === null ? 0 : NaN)
  return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

/** 日付を「11/20（金）」に */
export function dayLabel(d: Date): string { return `${d.getMonth() + 1}/${d.getDate()}（${WEEK[d.getDay()]}）` }

/** 発注日の1件（店の設定 orderSchedules。中は確かめないので、使うところだけ読む） */
interface Schedule { days: unknown[], deadline?: unknown }
function _today(schedules: readonly unknown[], dow: number): { s: Schedule & Record<string, unknown>, i: number }[] {
  const out: { s: Schedule & Record<string, unknown>, i: number }[] = []
  schedules.forEach((s, i) => {
    if (isRecord(s) && hasSchedule(s) && Array.isArray(s.days) && s.days.includes(dow)) out.push({ s: { ...s, days: s.days }, i })
  })
  return out
}

/** 今日が発注日か・いちばん早い締切（ホームの発注のボタン） */
export function todayOrderOf(schedules: readonly unknown[], dow: number): { isDay: boolean, deadline: string } {
  const list = _today(schedules, dow)
  const deadlines = list.map(({ s }) => s.deadline).filter((x): x is string => typeof x === 'string' && !!x).sort()
  return { isDay: list.length > 0, deadline: deadlines[0] || '' }
}

/** 今日の発注日の名前（締切つき）。発注の開始シート */
export function todaySchedulesOf(schedules: readonly unknown[], dow: number): string[] {
  return _today(schedules, dow).map(({ s, i }) => `${scheduleName(s, i)}${s.deadline ? `（${s.deadline}締切）` : ''}`)
}

/** 棚卸・発注のセッションの1行（サーバーの sessions。画面が読むところだけ） */
export interface SessionRow {
  id: string
  type?: string
  status?: string
  startedAt?: string | null
  itemCount?: number
  [k: string]: unknown
}
