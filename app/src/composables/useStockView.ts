// 在庫（理論在庫＝直近の棚卸＋その後の入庫−出庫）・発注基準・要補充の判定（User 2026-11-09・D-035・PROD-001）。
// 仕入れの「在庫」タブと「品目・在庫」ページで同じ数字を出すために共通化した。
// 呼ぶたびに computed を作るので、ページ（コンポーネント）の setup で1回だけ呼ぶ。
import { findLine } from '../utils/lineIndex.js'
import { computed } from 'vue'
import { useConfig } from './useConfig.js'
import { useHistory } from './useHistory.js'
import { useMovements } from './useMovements.js'
import { useOrders } from './useOrders.js'
import { allOrderDays, orderIntervalDays } from '../services/orderScheduleUtil.js'
import { theoreticalStock } from '../services/theoreticalStock.js'
import { suggestReorderPoint } from '../services/reorderSuggestion.js'
import { avgDailyConsumption } from '../services/impliedConsumption.js'
import { orderBaseFor, type OrderBase } from '../services/orderBase.js'
import { itemConsumptionAvailability, storeConsumptionReadiness } from '../services/analysisCapability.js'
import { parseLot } from '../services/lot.js'
import { normalizeAssumptions } from '../services/assumedOrderBase.js'
import type { TheoreticalStock } from '../services/theoreticalStock.js'
import { isRecord } from './configShape.js'

/** 品目シートに出す直近の入出庫1件（記録の値をそのまま渡す） */
export interface ItemMovement { id: unknown, date: unknown, type: unknown, qty: unknown, unit: unknown, note: unknown }

/** 状態と、使う他の composable */
function _stockViewSetup() {
  const { config } = useConfig()
  const { getSnapshots } = useHistory()
  const { getMovements } = useMovements()
  const { getOrders } = useOrders()

  const hiddenSet = computed(() => new Set(config.hiddenItems || []))
  const allItems = computed(() => (config.order || []).filter(n => !hiddenSet.value.has(n)))

  const storeReadiness = computed(() => storeConsumptionReadiness({ snapshots: _snaps.value }))
  // 消費推定・補充目標は「店舗としていつ発注が入るか」で決まる。スケジュールが複数あっても
  // 品目とスケジュールの紐付けはまだ無いので、全スケジュールの曜日の和集合で扱う。
  const schedOrderDays = computed(() => allOrderDays(config.orderSchedules))
  const reorderHorizon = computed(() => orderIntervalDays(config.orderSchedules))
  // 発注基準（発注点・補充目標）。手動 → 学習/消費 → 仮 の順は services/orderBase に集約。
  // 仮定（config.orderAssumptions）が無い店は従来どおり手動の発注点だけで決まる。
  // 仮定は読み込みのときに normalizeAssumptions を通してある（同じ形に戻るだけ）
  const _assumptions = computed(() => normalizeAssumptions(config.orderAssumptions))
  const _categoryOf = (item: string): string => { const c = config.categories?.[item]; return c ? String(c) : '' }
  const baseMap = computed(() => {
    const ctx = {
      reorderPoints: config.reorderPoints ?? {}, replenishTargets: config.replenishTargets ?? {},
      assumptions: _assumptions.value,
      snapshots: _snaps.value, orders: getOrders(), movements: _moves.value,
      orderDays: schedOrderDays.value, horizonDays: reorderHorizon.value,
    }
    const m: Record<string, OrderBase> = {}
    for (const item of allItems.value) m[item] = orderBaseFor(item, { ...ctx, category: _categoryOf(item) })
    return m
  })
  // ── 在庫＝理論在庫（全品目を一括）─────────────────────────────
  // 直近の棚卸を基準に、その後の入庫を足し出庫を引く。在庫タブはこの数を正にする（User 2026-11-09・D-035・PROD-001）。
  // 使った分は出庫で記録したときだけ減る。棚卸で数えた数との差は棚卸の結果に出す（services/stockGap.js）
  const _snaps = computed((): unknown[] => getSnapshots())
  const _moves = computed((): unknown[] => getMovements())
  const stockMap = computed(() => {
    const snaps = _snaps.value, moves = _moves.value
    const m: Record<string, TheoreticalStock | null> = {}
    for (const item of allItems.value) m[item] = theoreticalStock(item, snaps, moves)
    return m
  })
  const _n = (v: number | null): string => String(Math.round((v ?? 0) * 1000) / 1000)
  return {
    config, getSnapshots, getMovements, getOrders, hiddenSet, allItems, storeReadiness, schedOrderDays, reorderHorizon, _assumptions,
    _categoryOf, baseMap, _snaps, _moves, stockMap, _n,
  }
}
type StockViewBaseAx = ReturnType<typeof _stockViewSetup>

/** 中の関数を使って作る状態（状態が揃ってから作る） */
function _stockViewLate(ax: StockViewBaseAx) {
  // 要補充の件数 — 進捗表示用
  const reorderCount = computed(() => ax.allItems.value.reduce((n, item) => n + (needsReorder(ax, item) ? 1 : 0), 0))
  // 発注点を手で入れた品目の数。0なら在庫タブに要補充のチップを出さない
  const reorderSetCount = computed(() => ax.allItems.value.reduce((n, item) => n + (reorderOf(ax, item) != null ? 1 : 0), 0))
  return { reorderCount, reorderSetCount }
}
type StockViewAx = StockViewBaseAx & ReturnType<typeof _stockViewLate>

// 発注点（手動設定）。未設定は null。
function reorderOf(ax: StockViewBaseAx, item: string): number | null {
  const v = Number(ax.config.reorderPoints?.[item])
  return Number.isFinite(v) && v >= 0 ? v : null
}

// 要補充判定: 発注点を手で入れた品目だけ「在庫（理論在庫） ≤ 発注点」（User決定 2026-10-03・PROD-001 2026-11-25）。
// 発注点の無い品目は、見込みが0でも要補充にしない（自動の仮・実績は発注点の画面の目安で、ここでは数えない）
function needsReorder(ax: StockViewBaseAx, item: string): boolean {
  const rp = reorderOf(ax, item)
  if (rp == null) return false
  const t = stockOf(ax, item)
  return t != null && t <= rp
}

// その品目に関わる直近の入出庫（新しい順・最大6件）
function itemMovements(ax: StockViewBaseAx, item: string): ItemMovement[] {
  const out: ItemMovement[] = []
  const moves: unknown[] = ax.getMovements()
  for (const mv of moves.filter(isRecord)) {   // 既に date 降順
    const lines: unknown[] = Array.isArray(mv.lines) ? mv.lines : []
    const line = findLine(lines.filter(isRecord), item)
    if (line) out.push({ id: mv.id, date: mv.date, type: mv.type, qty: line.qty, unit: line.unit, note: mv.note })
    if (out.length >= 6) break
  }
  return out
}

// ゲート表示: 算出に必要なデータが揃わない場合のヒント（過去棚卸の取込を促す）
function consumptionHintOf(ax: StockViewBaseAx, item: string): string {
  return itemConsumptionAvailability(item, {
    snapshots: ax._snaps.value, orders: ax.getOrders(), movements: ax._moves.value,
    orderDays: ax.schedOrderDays.value,
  }).hint
}

function baseOf(ax: StockViewBaseAx, item: string): OrderBase | { reorder: null, target: null } {
  return ax.baseMap.value[item] ?? { reorder: null, target: null }
}

// 補充目標（発注してここまで戻す）。発注点はトリガーなので目標は別に決める。
function replenishOf(ax: StockViewBaseAx, item: string): OrderBase['target'] { return baseOf(ax, item).target }

// 発注点の目安（詳細シートの「目安」）。仮定がある店では仮も出す。
function reorderSuggestionOf(ax: StockViewBaseAx, item: string) {
  return suggestReorderPoint(item, {
    snapshots: ax._snaps.value, orders: ax.getOrders(), movements: ax._moves.value,
    orderDays: ax.schedOrderDays.value, horizonDays: ax.reorderHorizon.value,
    assumptions: ax._assumptions.value, category: ax._categoryOf(item),
  })
}

function suggestedReorder(ax: StockViewBaseAx, item: string): number | null { return reorderSuggestionOf(ax, item)?.value ?? null }

function suggestBasisLabel(ax: StockViewBaseAx, item: string): string { return reorderSuggestionOf(ax, item)?.basis ?? '' }

// 1日あたりの使う量（推定・直近30日）。発注点のモードの候補（3日分・1週分）に使う。出せなければ null
function dailyUseOf(ax: StockViewBaseAx, item: string): number | null {
  const v = avgDailyConsumption(item, { windowDays: 30, snapshots: ax._snaps.value, orders: ax.getOrders(), movements: ax._moves.value, orderDays: ax.schedOrderDays.value })
  return v != null && v > 0 ? v : null
}

function stockOf(ax: StockViewBaseAx, item: string): number | null { return ax.stockMap.value[item]?.qty ?? null }

// 期限の束（どの入庫が残っているか）の割り当てにも同じ数を使う
function remainForDatesOf(ax: StockViewBaseAx, item: string): number | null { return stockOf(ax, item) }

function unitOf(ax: StockViewBaseAx, item: string): string { const u = ax.config.units?.[item]; return u == null ? '' : String(u) }

function _md(d: unknown): string {
  const [, mo, dd] = String(d || '').split('-').map(Number)
  return mo && dd ? `${mo}/${dd}` : ''
}

// 数の内訳。例: 「11/20 棚卸 10 ＋入庫 5 −出庫 3」
function basisLabel(ax: StockViewBaseAx, item: string): string {
  const t = ax.stockMap.value[item]
  if (!t) return '棚卸・入出庫の記録なし'
  const parts = [t.baseDate ? `${_md(t.baseDate)} 棚卸 ${ax._n(t.baseQty)}` : '棚卸なし']
  if (t.inQty) parts.push(`＋入庫 ${ax._n(t.inQty)}`)
  if (t.outQty) parts.push(`−出庫 ${ax._n(t.outQty)}`)
  return parts.join(' ')
}

// ── 入数（ケース）─────────────────────────────
function lotOf(ax: StockViewBaseAx, item: string): number | null { return parseLot(ax.config.lotSizes?.[item]) }

// 一覧の数字に添える根拠（短く）。例: 「9/20 棚卸」「9/20 棚卸から」（その後に入出庫あり）「入出庫のみ」。記録が無ければ null
function baseShort(ax: StockViewBaseAx, item: string): string | null {
  const t = ax.stockMap.value[item]
  if (!t) return null
  if (!t.baseDate) return '入出庫のみ'
  return `${_md(t.baseDate)} 棚卸${t.moveCount ? 'から' : ''}`
}

export function useStockView() {
  const base = _stockViewSetup()
  const ax = { ...base, ..._stockViewLate(base) }
  const bind = <A extends unknown[], R>(f: (ax: StockViewAx, ...a: A) => R) => (...a: A): R => f(ax, ...a)
  return {
    allItems: ax.allItems, reorderOf: bind(reorderOf), needsReorder: bind(needsReorder), reorderCount: ax.reorderCount,
    reorderSetCount: ax.reorderSetCount, itemMovements: bind(itemMovements), consumptionHintOf: bind(consumptionHintOf),
    storeReadiness: ax.storeReadiness, schedOrderDays: ax.schedOrderDays, reorderHorizon: ax.reorderHorizon, baseOf: bind(baseOf),
    replenishOf: bind(replenishOf), suggestedReorder: bind(suggestedReorder), suggestBasisLabel: bind(suggestBasisLabel),
    dailyUseOf: bind(dailyUseOf), _snaps: ax._snaps, _moves: ax._moves, stockMap: ax.stockMap, stockOf: bind(stockOf),
    remainForDatesOf: bind(remainForDatesOf), unitOf: bind(unitOf), basisLabel: bind(basisLabel), baseShort: bind(baseShort),
    lotOf: bind(lotOf),
  }
}
