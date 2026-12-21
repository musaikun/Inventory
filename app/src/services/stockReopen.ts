// 完了した棚卸を続きから再開する（User決定 2026-11-30）。画面側の決まりごと（純粋関数）。
// - 再開した棚卸は「最初に完了した時点（reopenAsOf）の在庫」を直すもの。数えた時刻（items[].at）はその時点より後にしない。
//   論理在庫は「この棚卸＋それより後の入出庫」になる（services/theoreticalStock.js は品目の at を起点にする）
// - その時点より後に入出庫の記録があれば、再開の確認と再開中の帯で知らせる（今の数を入れると二重になるため）
import { localDateKey } from '../utils/localDate.js'
import { isRecord } from '../composables/configShape.js'

/** 再開の判定で読む入出庫（useMovements の記録） */
export interface MoveLike { date?: unknown; savedAt?: unknown; deletedAt?: unknown; type?: unknown }

/** この棚卸を「いつの時点」として直すか（ISO）。再開中ならサーバーの reopenAsOf、まだなら完了した時刻 */
export function reopenAsOfOf(session: { reopenAsOf?: unknown, endedAt?: unknown } | null | undefined, snapshot: { savedAt?: unknown } | null = null): string {
  return String(session?.reopenAsOf || session?.endedAt || snapshot?.savedAt || '')
}

/** asOf（ISO）より後に記録した入出庫（消したものは除く）。日付が後、または同じ日でそれより後に保存したもの */
export function movesSince<M extends MoveLike>(movements: readonly (M | null | undefined)[] = [], asOfIso = ''): M[] {
  const t = Date.parse(asOfIso)
  if (!Number.isFinite(t)) return []
  const day = localDateKey(new Date(t))
  const iso = new Date(t).toISOString()
  return movements.filter((m): m is M => !!m && !m.deletedAt && typeof m.date === 'string' && m.date !== '' &&
    (m.date > day || (m.date === day && String(m.savedAt || '') > iso)))
}

/** 入庫・出庫の件数 */
export function moveCounts(list: readonly MoveLike[] = []): { in: number, out: number, all: number } {
  return { in: list.filter(m => m.type !== 'out').length, out: list.filter(m => m.type === 'out').length, all: list.length }
}

/** 完了し直すときの記録の品目の時刻を、その時点より後にしない（参加者別の「いつ」は実際の時刻のまま） */
export function clampItemsAt<S extends { items?: unknown } | null | undefined>(snapshot: S, asOfIso: string | null | undefined): S {
  const t = Date.parse(asOfIso || '')
  if (!snapshot?.items || !Array.isArray(snapshot.items) || !Number.isFinite(t)) return snapshot
  return { ...snapshot, items: snapshot.items.map((it: unknown) => (isRecord(it) && it.at != null && Number(it.at) > t ? { ...it, at: t } : it)) }
}

/** 'M/D' */
export const mdOf = (iso: string | number | Date): string => { const d = new Date(iso); return Number.isFinite(d.getTime()) ? `${d.getMonth() + 1}/${d.getDate()}` : '' }
