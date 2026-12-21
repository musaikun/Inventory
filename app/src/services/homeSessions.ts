// ホームの棚卸・発注の数と、ルームの状態の読み方（SessionListPage から分けた）
import { dayLabel } from '../utils/sessionDay'
import { isRecord } from '../composables/configShape'

/** 品目の数を読むセッション（サーバーの一覧の1件。使うところだけ） */
export interface CountedSession { id: string, itemCount?: number | null }
/** 今つないでいる棚卸の数（App が持つ） */
export interface LiveCount { sessionId: string | null, itemCount: number | null }

/**
 * セッションの品目の数。つないでいる棚卸なら手元の数、ルームが開いていればルームの数、
 * どちらも無ければ一覧の数
 */
export function sessionItemCount(session: CountedSession | null | undefined, live: LiveCount, room: unknown): number {
  if (!session) return 0
  if (session.id === live.sessionId && (live.itemCount ?? 0) > 0) return live.itemCount ?? 0
  if (isRecord(room) && room.isActive && session.id === room.sessionId && typeof room.itemCount === 'number' && room.itemCount > 0) return room.itemCount
  return session.itemCount ?? 0
}

/** トップの進行中のカード: そのセッションのルームが開いているときだけ、ルームの状態（人・最近の変更）を渡す */
export function liveFor<R>(room: R | null | undefined, session: { id: string } | null | undefined): R | null {
  return isRecord(room) && room.isActive && session && room.sessionId === session.id ? room : null
}

/** いちばん新しい日（前回の棚卸）を「11/20（金）」に。読める日が無ければ null */
export function latestDayLabel(dates: Iterable<unknown>): string | null {
  let best: Date | null = null
  for (const v of dates) {
    const t = new Date(typeof v === 'string' || typeof v === 'number' ? v : v instanceof Date ? v.getTime() : NaN)
    if (!Number.isNaN(t.getTime()) && (!best || t > best)) best = t
  }
  return best ? dayLabel(best) : null
}
