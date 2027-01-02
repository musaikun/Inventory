import type { HomeBar } from './homeBars.js'

/**
 * ホームの「今日のタスク」の分け方と並べ方（UX-001・User 2026-12-28）。
 * 自分の分だけを数え、先に出す。引き受けられる・担当者未定・自分以外はその下で開閉する。並びはどれも時刻順。画面の状態に依らない純粋な関数
 */
export type TodayWho = 'me' | 'offer' | 'none' | 'others'

export interface TodayRow {
  key: string
  id: string
  src: 'shared' | 'mine' | 'team'
  title: string
  time: string
  who: TodayWho
  late: boolean
  done: boolean
  working?: boolean    // 自分の進行中（一番上の欄に出すので、下の一覧には並べない。数には入れる）
  busy?: boolean       // ほかの人が進行中
  sub?: string         // 2行目（自分のみ・全員完了だけ。共有の行の中身は HomeTaskCard）
  bars?: readonly HomeBar[]   // サブタスクの進み具合（自分のみ）
  markable?: boolean   // ○を付けられる（同上）
}

interface Assigned { assign?: string | null, kind?: string | null, visibility?: string | null }
/**
 * だれの分か。
 * - 「全員」は自分の分。「誰でも」と担当未定は、済ませたら済ませた人の分
 * - 引き受けられないもの（参加の申請・管理者だけの業務・担当の無いチェック表）は、見えている人の分
 */
export function whoOf(t: Assigned | null | undefined, x: { mine: boolean, done: boolean, doneByMe: boolean }): TodayWho {
  if (!t || t.assign === 'all') return 'me'
  if (t.assign === 'person') return x.mine ? 'me' : 'others'
  if (x.done) return x.doneByMe ? 'me' : 'others'
  if (t.assign === 'none') return 'none'
  return t.kind || t.visibility ? 'me' : 'offer'
}

/** 時刻順。時刻の無いものは後ろ、同じなら渡された順 */
export const byTime = (rows: readonly TodayRow[]): TodayRow[] => [...rows].sort((a, b) => (a.time || '99').localeCompare(b.time || '99'))
