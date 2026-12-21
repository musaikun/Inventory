// 棚卸で数えた数と、そのときの帳簿（理論在庫）の差（User決定 2026-11-25・PROD-001）。
// 帳簿 = この棚卸より前の直近の棚卸 ＋ その後、その品目を数えた時点までの入庫 − 出庫。
// 差 = 数えた数 − 帳簿。マイナスは「使った分・ロス」、プラスは「記録していない入庫・数え違い」。
// 帳簿を語れない品目（前の棚卸も入出庫も無い）は比べない。純関数。

import { theoreticalStock, countMoment } from './theoreticalStock.js'
import { isRecord } from '../composables/configShape.js'

export interface StockGapRow { item: string; unit: string; book: number; counted: number; gap: number }
export interface StockGap { compared: number; diffCount: number; list: StockGapRow[] }

const _rec = (v: unknown): Record<string, unknown> => (isRecord(v) ? v : {})
const _r = (v: number): number => Math.round(v * 1000) / 1000
const _key = (snap: unknown): string => { const s = _rec(snap); return `${s.date || ''}\u0000${s.savedAt || ''}` }

/**
 * snapshot は比べる棚卸（完了したもの）、snapshots は全部の棚卸（この棚卸を含んでいてもよい）、movements は全部の入出庫。
 * list は差のある品目だけ、差の大きい順
 */
export function stockGap(snapshot: unknown, snapshots: readonly unknown[] = [], movements: readonly unknown[] = []): StockGap {
  const snapItems = _rec(snapshot).items
  const items: readonly unknown[] = Array.isArray(snapItems) ? snapItems : []
  const me = _key(snapshot)
  const prior = snapshots.filter(s => s && s !== snapshot && _key(s) < me)
  let compared = 0
  const list: StockGapRow[] = []
  for (const line of items) {
    const it = _rec(line)
    if (it.qty == null || typeof it.item !== 'string' || !it.item) continue
    const counted = Number(it.qty)
    if (!Number.isFinite(counted)) continue
    const book = theoreticalStock(it.item, prior, movements, { before: countMoment(snapshot, it) })
    if (!book) continue
    compared++
    const gap = _r(counted - book.qty)
    if (gap !== 0) list.push({ item: it.item, unit: it.unit ? String(it.unit) : '', book: book.qty, counted, gap })
  }
  list.sort((a, b) => Math.abs(b.gap) - Math.abs(a.gap) || a.item.localeCompare(b.item))
  return { compared, diffCount: list.length, list }
}
