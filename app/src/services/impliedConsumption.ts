// 論理出庫（推定消費）の逆算。責務: 在庫の観測点（棚卸・発注時の在庫入力）の間で、
// 入庫を足し・記録済み出庫を引いて「消費量」を逆算する。純関数・副作用なし。
//
//   消費 = 前回在庫 ＋ 期間中の入庫 − 記録済み出庫 − 今回在庫
//
// 飲食店は出庫をほぼ記録しないが、発注のたびに在庫を入力すれば消費が1点ずつ取れる。
// 記録の抜けは flagged=true にして統計から除外する。2種類ある:
//   negative       … マイナス消費（入庫の記録漏れ・計数ミス）
//   missing_inflow … 発注したはず/発注日をまたいだのに入庫が1件も無い区間。
//                    アプリ外で発注・納品された分が「消費」に化けるのを塞ぐ。
//                    在庫が減ってさえいればマイナスにならないため、negative だけでは
//                    通ってしまう（前回10・未記録入庫20・今回5 → 消費5と誤認）。
//                    過小評価は適正在庫を低くし、欠品につながる。
// あくまで推定値。棚卸で定期的に基準点をリセットして精度を保つ前提。

import { findLine } from '../utils/lineIndex.js'
import { utcDateKey } from '../../../shared/dateKey.js'
import { isRecord } from '../composables/configShape.js'

/** 記録（棚卸・発注・入出庫）は外から来るので、配列の中身は unknown で受けて絞る */
export interface FlowSources {
  snapshots?: readonly unknown[]
  orders?: readonly unknown[]
  movements?: readonly unknown[]
  orderDays?: readonly unknown[]
}
export interface StockObservation { date: string; qty: number; src: 'stocktake' | 'order' }
export interface ConsumptionInterval {
  fromDate: string; toDate: string; days: number
  fromQty: number; toQty: number; inflow: number; outflow: number
  consumed: number; perDay: number | null
  flagged: boolean; flagReason: 'negative' | 'missing_inflow' | null
}

const _rec = (v: unknown): Record<string, unknown> => (isRecord(v) ? v : {})
const _list = (v: unknown): unknown[] | null => (Array.isArray(v) ? v : null)

function _ymd(s: unknown): string { return typeof s === 'string' ? s.slice(0, 10) : '' }
function _countedDay(line: unknown): string {
  const it = _rec(line)
  const ms = Number(it.at)
  if (it.at == null || !Number.isFinite(ms) || ms <= 0) return ''
  const t = new Date(ms)
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
}

/**
 * 品目の在庫観測点を日付昇順で返す。
 * snapshots は useHistory.getSnapshots() 形式 [{ date, items:[{item,qty}] }]、
 * orders は useOrders.getOrders() 形式 [{ date, lines:[{item,stock}] }]
 */
export function stockObservations(item: unknown, snapshots: readonly unknown[] = [], orders: readonly unknown[] = []): StockObservation[] {
  const obs: StockObservation[] = []
  for (const snap of snapshots) {
    const s = _rec(snap)
    const it = findLine(_list(s.items), item, i => _rec(i).qty != null)
    // 日をまたいだ棚卸は、品目ごとに数えた日で区切る（行の at・ms。無ければ棚卸日・User決定 2026-11-05）
    if (it) obs.push({ date: _countedDay(it) || _ymd(s.date), qty: Number(_rec(it).qty), src: 'stocktake' })
  }
  for (const ord of orders) {
    const o = _rec(ord)
    const line = findLine(_list(o.lines), item, l => _rec(l).stock != null && _rec(l).stock !== '')
    if (line) obs.push({ date: _ymd(o.date), qty: Number(_rec(line).stock), src: 'order' })
  }
  return obs
    .filter(o => o.date && Number.isFinite(o.qty))
    .sort((a, b) => a.date.localeCompare(b.date))
}

// 品目の入庫 or 出庫を日付キー→数量合計に集計
function _flowByDate(item: unknown, movements: readonly unknown[] | null | undefined, type: 'in' | 'out'): Record<string, number> {
  const map: Record<string, number> = {}
  for (const m of movements || []) {
    const mv = _rec(m)
    if (mv.type !== type) continue
    const line = findLine(_list(mv.lines), item)
    if (!line) continue
    const k = _ymd(mv.date)
    const q = Number(_rec(line).qty)
    if (k && Number.isFinite(q)) map[k] = (map[k] || 0) + q
  }
  return map
}

// (afterDate, throughDate] の合計（観測点をまたぐフローは後の観測日側の区間に含める）
function _sumBetween(map: Record<string, number>, afterDate: string, throughDate: string): number {
  let t = 0
  for (const [k, v] of Object.entries(map)) if (k > afterDate && k <= throughDate) t += v
  return t
}

// (afterDate, throughDate] に「発注が起きたはずの日」が含まれるか。
// 判定材料は2つ。どちらか一方でも当てはまれば「発注があったはず」とみなす。
//   ・発注レコードがその区間にある（スケジュール未設定の店舗でも効く）
//   ・発注スケジュールの曜日がその区間に含まれる（アプリ外で発注していても効く）
function _orderExpectedBetween(
  afterDate: string, throughDate: string,
  { orders = [], orderDays = [] }: { orders?: readonly unknown[]; orderDays?: readonly unknown[] | null } = {},
): boolean {
  // 両端は含めない。開始日の発注は前の区間のもの、終端日の発注は納品が次の区間に来るため、
  // どちらもこの区間の在庫差には効かない（含めると誤検出になる）。
  for (const o of orders) {
    const d = _ymd(_rec(o).date)
    if (d && d > afterDate && d < throughDate) return true
  }
  const days = [...new Set((orderDays || []).map(Number))].filter(n => n >= 0 && n <= 6)
  if (!days.length) return false
  // 区間の内側が7日ぶんあれば、どの曜日も必ず1回は含まれる
  if (_daysBetween(afterDate, throughDate) >= 8) return true
  const cur = new Date(afterDate + 'T00:00:00Z')
  const end = new Date(throughDate + 'T00:00:00Z')
  cur.setUTCDate(cur.getUTCDate() + 1)
  while (cur < end) {
    if (days.includes(cur.getUTCDay())) return true
    cur.setUTCDate(cur.getUTCDate() + 1)
  }
  return false
}

function _daysBetween(d1: string, d2: string): number {
  const a = new Date(d1 + 'T00:00:00Z').getTime()
  const b = new Date(d2 + 'T00:00:00Z').getTime()
  const days = Math.round((b - a) / 86400000)
  return days > 0 ? days : 0
}

function _round(v: number): number { return Math.round(v * 1000) / 1000 }

/**
 * 連続する在庫観測の間で消費を逆算した区間の配列を返す（古い順）。
 */
export function consumptionIntervals(
  item: unknown,
  { snapshots = [], orders = [], movements = [], orderDays = [] }: FlowSources = {},
): ConsumptionInterval[] {
  const obs = stockObservations(item, snapshots, orders)
  if (obs.length < 2) return []
  const inMap  = _flowByDate(item, movements, 'in')
  const outMap = _flowByDate(item, movements, 'out')
  const out: ConsumptionInterval[] = []
  for (let i = 1; i < obs.length; i++) {
    const p = obs[i - 1], c = obs[i]
    if (!p || !c) continue              // 範囲の中なので無いことはない（型のため）
    if (p.date === c.date) continue     // 同日観測は区間にならない
    const inflow  = _round(_sumBetween(inMap,  p.date, c.date))
    const outflow = _round(_sumBetween(outMap, p.date, c.date))
    const consumed = _round(p.qty + inflow - outflow - c.qty)
    const days = _daysBetween(p.date, c.date)
    // 発注があったはずなのに入庫が1件も無い区間は、記録外の納品ぶんが消費に化けている。
    // 在庫が減っていればマイナスにならず素通りするので、ここで明示的に落とす。
    const missingInflow = inflow === 0 &&
      _orderExpectedBetween(p.date, c.date, { orders, orderDays })
    const flagReason = consumed < 0 ? 'negative' : (missingInflow ? 'missing_inflow' : null)
    out.push({
      fromDate: p.date, toDate: c.date, days,
      fromQty: p.qty, toQty: c.qty, inflow, outflow,
      consumed,
      perDay: days > 0 ? _round(consumed / days) : null,
      flagged: flagReason != null,
      flagReason,
    })
  }
  return out
}

/**
 * 直近 windowDays 日の平均日消費（マイナス消費区間は除外）。データ不足は null。
 * 出庫の記録が無くても、在庫観測＋入庫から消費を出せるのが肝。
 */
export function avgDailyConsumption(
  item: unknown,
  { windowDays = 30, snapshots = [], orders = [], movements = [], orderDays = [] }: FlowSources & { windowDays?: number } = {},
): number | null {
  const intervals = consumptionIntervals(item, { snapshots, orders, movements, orderDays })
  if (!intervals.length) return null
  const since = utcDateKey(Date.now() - windowDays * 86400000)
  let consumed = 0, days = 0
  for (const iv of intervals) {
    if (iv.flagged) continue
    if (iv.toDate < since) continue     // 窓の外
    consumed += iv.consumed
    days += iv.days
  }
  return days > 0 ? _round(consumed / days) : null
}
