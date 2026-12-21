// 発注数の「参考の数」（User決定 2026-10-17・モック docs/mocks/order-type-first.html）。
// 推奨を自信ありげに出して間違えさせないため、出すのは「何から出た数か」が分かる参考だけ。
// 欄へは自動で入れない（押したら入る）。データが足りないものは出さない＝「まだ分からない」がそのまま伝わる。
//
//  - 前回          : 1回でも頼んでいれば、直前の発注数
//  - 同じ曜日の平均 : 同じ曜日の発注が 3回以上
//  - 直近1週間      : 1週間に 2回以上頼んでいれば、1回あたりの平均
//  - 推奨          : 補充目標が分かるときだけ（人が決めた発注点・補充目標、または学習した適正在庫）。
//                    「仮」の目標（assumed）からは出さない
import { sameItem } from '../utils/lineIndex.js'
import { weekdayOf } from './orderLearning.js'
import { isRecord } from '../composables/configShape.js'

export interface OrderDay { date: string; qty: number }
export interface OrderRef { key: 'rec' | 'wd' | 'week' | 'last'; label: string; sub: string; qty: number }
export interface OrderRefs {
  last: OrderDay | null
  weekday: { avg: number; count: number; label: string | undefined } | null
  week: { avg: number; count: number } | null
  recommend: { qty: number; target: number; stock: number } | null
  refs: OrderRef[]
}

export const WEEKDAY_MIN = 3
export const WEEK_MIN = 2
const TRUSTED_TARGET = new Set(['manual', 'par', 'consumption', 'reorder'])
const WD = ['日', '月', '火', '水', '木', '金', '土']

const _round1 = (n: number): number => Math.round(n * 10) / 10
const _addDays = (key: string, d: number): string => {
  const [y = NaN, m = NaN, dd = NaN] = key.split('-').map(Number)
  const t = new Date(y, m - 1, dd + d)
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${t.getFullYear()}-${p(t.getMonth() + 1)}-${p(t.getDate())}`
}

/** 品目の発注数を日ごとに（同じ日の複数発注＝仕入先違いは合算）。today 以降は入れない */
function _byDate(orders: readonly unknown[] | null | undefined, item: unknown, today: string): OrderDay[] {
  const m = new Map<string, number>()
  for (const o of orders ?? []) {
    if (!isRecord(o) || typeof o.date !== 'string' || !o.date || o.deletedAt || o.date >= today) continue
    for (const l of Array.isArray(o.lines) ? o.lines : []) {
      if (!isRecord(l)) continue
      if (!sameItem(l, item)) continue
      const q = Number(l.qty)
      if (Number.isFinite(q) && q > 0) m.set(o.date, (m.get(o.date) ?? 0) + q)
    }
  }
  return [...m.entries()].map(([date, qty]) => ({ date, qty })).sort((a, b) => a.date.localeCompare(b.date))
}

/**
 * orders は発注の記録、today は 'YYYY-MM-DD'（端末の日付）
 */
export function orderRefs(
  orders: readonly unknown[] | null | undefined, item: unknown, today: string,
  { target = null, stock = null, lot = 1 }: { target?: { value: unknown; source: string } | null; stock?: unknown; lot?: unknown } = {},
): OrderRefs {
  const days = _byDate(orders, item, today)
  const last = days[days.length - 1] ?? null
  const wd = weekdayOf(today)
  const same = days.filter(d => weekdayOf(d.date) === wd)
  const weekday = same.length >= WEEKDAY_MIN
    ? { avg: _round1(same.reduce((n, d) => n + d.qty, 0) / same.length), count: same.length, label: wd == null ? undefined : WD[wd] }
    : null
  const from = _addDays(today, -7)
  const inWeek = days.filter(d => d.date >= from)
  const week = inWeek.length >= WEEK_MIN
    ? { avg: _round1(inWeek.reduce((n, d) => n + d.qty, 0) / inWeek.length), count: inWeek.length }
    : null
  let recommend: OrderRefs['recommend'] = null
  if (target && TRUSTED_TARGET.has(target.source) && stock != null && Number.isFinite(Number(stock))) {
    const need = Math.max(0, Number(target.value) - Number(stock))
    const l = Number(lot) > 1 ? Number(lot) : 1
    recommend = { qty: Math.ceil(need / l), target: Number(target.value), stock: Number(stock) }
  }
  const refs: OrderRef[] = []
  if (recommend) refs.push({ key: 'rec', label: `推奨 ${recommend.qty}`, sub: `目標 ${recommend.target} − 在庫 ${recommend.stock}`, qty: recommend.qty })
  if (weekday) refs.push({ key: 'wd', label: `${weekday.label}曜の平均 ${weekday.avg}`, sub: `${weekday.count}回`, qty: Math.round(weekday.avg) })
  if (week) refs.push({ key: 'week', label: `直近1週間 ${week.avg}`, sub: `1回あたり・${week.count}回`, qty: Math.round(week.avg) })
  if (last) refs.push({ key: 'last', label: `前回 ${last.qty}`, sub: _md(last.date), qty: last.qty })
  return { last, weekday, week, recommend, refs }
}

const _md = (d: unknown): string => { const [, m, dd] = String(d).split('-').map(Number); return m && dd ? `${m}/${dd}` : '' }

/**
 * いつもと桁が違うか（確定の前に1回だけ訊く）。同じ曜日の平均（無ければ直近1週間）と比べて
 * 3倍以上か 3分の1以下。比べる数が無ければ訊かない
 */
export function unusualOrder(qty: unknown, refs: Pick<OrderRefs, 'weekday' | 'week'> | null | undefined): { usual: number; ratio: number } | null {
  const usual = refs?.weekday?.avg ?? refs?.week?.avg ?? null
  const q = Number(qty)
  if (!usual || !(q > 0)) return null
  const ratio = q / usual
  return ratio >= 3 || ratio <= 1 / 3 ? { usual, ratio } : null
}
