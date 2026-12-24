/**
 * ホームの「今日のタスク」の並べ方（UX-001・モック docs/mocks/ux-01-home.html の arrangeJobs・renderGroup）。
 * 共有・自分のみ（非公開）・全員完了を同じ一覧に混ぜ、担当方法や担当者で区切る。画面の状態に依らない純粋な関数
 */
export const TASK_ORDERS = ['時刻順', '担当方法順', '登録順', '新着順', '担当者順', '業務名順'] as const
export const METHODS = ['自分のみ', '担当者指定', '誰でも', '全員完了', '担当未定'] as const

export interface TodayRow {
  key: string
  id: string
  src: 'shared' | 'mine' | 'team'
  title: string
  time: string
  method: number      // METHODS の番号
  owner: string       // 担当者順の見出し
  created: string     // 登録した時刻。分からなければ ''（登録順・新着順では後ろ）
  done: boolean
  offer: boolean      // まだだれも引き受けていない「誰でも」
}
export interface TodayGroup { title: string, done: number, total: number, rows: TodayRow[] }

/** 共有の業務の担当方法。引き受けた「誰でも」は「誰でも」のまま数える */
export function methodOf(t: { assign?: string | null, claimed?: boolean } | null | undefined): number {
  if (t?.assign === 'person') return t.claimed ? 2 : 1
  if (t?.assign === 'all') return 3
  return t?.assign === 'none' ? 4 : 2
}

const byTime = (a: TodayRow, b: TodayRow) => (a.time || '99').localeCompare(b.time || '99')
const byCreated = (a: TodayRow, b: TodayRow, dir: 1 | -1) => (a.created && b.created ? dir * a.created.localeCompare(b.created) : Number(!a.created) - Number(!b.created))

/** まだの行を並べる（同じなら渡された順）。担当方法順・担当者順は区切りごと、ほかは見出しの無い1つ */
export function arrangeToday(rows: readonly TodayRow[], order: number): TodayGroup[] {
  const sorted = [...rows].sort((a, b) =>
    order === 2 ? byCreated(a, b, 1) : order === 3 ? byCreated(a, b, -1) : order === 5 ? a.title.localeCompare(b.title, 'ja') : byTime(a, b))
  const group = (title: string, list: TodayRow[]): TodayGroup => ({ title, done: list.filter(r => r.done).length, total: list.length, rows: list.filter(r => !r.done) })
  const out = order === 1 ? METHODS.map((m, i) => group(m, sorted.filter(r => r.method === i)))
    : order === 4 ? [...new Set(sorted.filter(r => !r.done).map(r => r.owner))].sort((a, b) => a.localeCompare(b, 'ja')).map(o => group(o, sorted.filter(r => r.owner === o)))
      : [group('', sorted)]
  return out.filter(g => g.rows.length)
}
