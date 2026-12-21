// 理論在庫（帳簿在庫）の導出。責務: 直近棚卸の残高を基準点に、それ以降の
// 入出庫を加減算した「今あるはずの数」を返す。純関数・書き込みなし。
//
// 理論在庫 = 直近棚卸残高 + その後の入庫合計 − その後の出庫合計
// 棚卸実績が無い品目は 0 起点で入出庫のみ加減算する（個人利用の入出庫先行に対応）。
// 記録されない消費（営業中の使用等）は含まれないため、値は「参考値」であり
// 実地の入力（棚卸・発注時在庫）とのズレ検出に使う。

import { linesOf } from '../utils/lineIndex.js'
import { isRecord } from '../composables/configShape.js'

export interface CountMoment { date: string; savedAt: string }
export interface TheoreticalStock {
  qty: number; baseQty: number | null; baseDate: string | null
  inQty: number; outQty: number; moveCount: number
}

const _rec = (v: unknown): Record<string, unknown> => (isRecord(v) ? v : {})
// 日付・時刻は文字だけ読む（文字でない値は空として扱う）
const _str = (v: unknown): string => (typeof v === 'string' ? v : '')

function _round(v: number): number { return Math.round(v * 1000) / 1000 }

// 基準点の日付と時刻。明細の行が「数えた時刻」（at・ms）を持てばそれを使う。
// 日をまたいだ棚卸では、棚卸日（始めた日）と完了の時刻ではなく、その品目を数えた時点から入出庫を数える
// （1日目に数えた品目に2日目の納品を足し、2日目に数えた品目には足さない・User決定 2026-11-05）
function _pad(n: number): string { return String(n).padStart(2, '0') }
export function countMoment(snap: unknown, line: unknown): CountMoment {
  const s = _rec(snap), it = _rec(line)
  const ms = Number(it.at)
  if (it.at != null && Number.isFinite(ms) && ms > 0) {
    const t = new Date(ms)
    return { date: `${t.getFullYear()}-${_pad(t.getMonth() + 1)}-${_pad(t.getDate())}`, savedAt: t.toISOString() }
  }
  return { date: _str(s.date), savedAt: _str(s.savedAt) }
}

/**
 * snapshots は useHistory.getSnapshots()、movements は useMovements.getMovements() の配列（どちらも順不同でよい）。
 * asOf: 'YYYY-MM-DD' この日までの入出庫のみ反映
 * before: { date, savedAt } この時点より前に記録した入出庫だけ（棚卸で数えた時点の帳簿を出す）
 * 基準点も入出庫も無い品目は null（理論在庫を語れない）
 */
export function theoreticalStock(
  item: string | readonly string[],
  snapshots: readonly unknown[] = [],
  movements: readonly unknown[] = [],
  { asOf = null, before = null }: { asOf?: string | null; before?: { date: string; savedAt?: string } | null } = {},
): TheoreticalStock | null {
  // item は品目名、または品目名の配列（統合する前の見込み・ITEM-001 I-5）。
  // 同じ棚卸に同じ品目の行が2つ以上あれば（統合した2品目を両方数えていた日）足す
  const names: readonly string[] = typeof item === 'string' ? [item] : item
  const _lines = (arr: unknown): Record<string, unknown>[] => { const out: Record<string, unknown>[] = []; const seen = new Set<unknown>(); if (!Array.isArray(arr)) return out; for (const n of names) for (const l of linesOf(arr, n)) if (isRecord(l) && !seen.has(l)) { seen.add(l); out.push(l) } return out }
  let base: { date: string; savedAt: string; qty: number } | null = null
  for (const s of snapshots) {
    const its = _lines(_rec(s).items).filter(i => i.qty != null)
    if (!its.length) continue
    const { date: d, savedAt: at } = countMoment(s, its[0])
    if (!base || d.localeCompare(base.date) > 0 || (d === base.date && at.localeCompare(base.savedAt) > 0)) {
      base = { date: d, savedAt: at, qty: its.reduce((t, i) => t + Number(i.qty), 0) }
    }
  }

  let inQty = 0
  let outQty = 0
  let moveCount = 0
  for (const mv of movements) {
    if (!isRecord(mv) || !Array.isArray(mv.lines)) continue
    const m = mv
    const d = _str(m.date)
    if (asOf && d.localeCompare(asOf) > 0) continue
    if (before) {
      const cmp = d.localeCompare(before.date)
      if (cmp > 0 || (cmp === 0 && _str(m.savedAt).localeCompare(before.savedAt || '') >= 0)) continue
    }
    if (base) {
      const cmp = d.localeCompare(base.date)
      if (cmp < 0) continue
      // 棚卸と同日の入出庫は、棚卸カウントより後に記録されたものだけ反映
      if (cmp === 0 && _str(m.savedAt).localeCompare(base.savedAt) <= 0) continue
    }
    let touched = false
    for (const l of _lines(m.lines)) {
      const q = Number(l.qty)
      if (!Number.isFinite(q) || q <= 0) continue
      if (m.type === 'out') outQty += q
      else inQty += q
      touched = true
    }
    if (touched) moveCount++
  }

  if (!base && moveCount === 0) return null
  return {
    qty:       _round((base ? base.qty : 0) + inQty - outQty),
    baseQty:   base ? base.qty : null,
    baseDate:  base ? base.date : null,
    inQty:     _round(inQty),
    outQty:    _round(outQty),
    moveCount,
  }
}
