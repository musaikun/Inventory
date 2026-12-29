// 発注の支え: 前回の棚卸の在庫の繰り越し・「発注なし」の印・まだ決めていない品目・補充の目標・発注の下書きの復元
// （App.vue から移した・TS-001 段階A）
import { ref, type Ref } from 'vue'
import { useConfig } from './useConfig.js'
import { useHistory } from './useHistory.js'
import { useOrders } from './useOrders.js'
import { useMovements } from './useMovements.js'
import { useSession } from './useSession.js'
import { shopCode } from './useStore.js'
import { orderDraft, orderNone } from './sessionScreenState.js'
import { ORDER_DRAFT_PREFIX, draftOf } from './useOrderSync.js'
import { localDateKey } from '../utils/localDate.js'
import { toEpochMs } from '../services/participantStats.js'
import { parLevel as calcParLevel, weekdayOf } from '../services/orderLearning.js'
import { orderBaseFor } from '../services/orderBase.js'
import { allOrderDays, orderIntervalDays } from '../services/orderScheduleUtil.js'
import { dropHeldLines } from '../services/orderSync.js'
import { normalizeAssumptions } from '../services/assumedOrderBase.js'
import { isRecord } from './configShape.js'
import type { askConfirm } from './askConfirm.js'

/** 発注に持ち込んだ前回の棚卸の在庫。端末に残した値から戻すので中身は確かめない */
export interface CarriedStock { date?: unknown, savedAt?: unknown, items?: unknown }
type Ask = (opts: Parameters<typeof askConfirm>[0]) => Promise<boolean>

// 進行中の発注の下書き（orderDraft）と「発注なしで確定」した品目（orderNone）は composables/sessionScreenState.js
const _ORDER_NONE_PREFIX = 'order_none_'
const _ORDER_CARRY_PREFIX = 'order_carry_'
const CARRY_MAX_MS = 2 * 24 * 60 * 60 * 1000

// 完了した棚卸のうち、いちばん新しいもの（破棄した棚卸は履歴に残らないので入らない）
function _latestStockSnapshot(snapshots: readonly unknown[]): { snap: Record<string, unknown>, ms: number } | null {
  let best: Record<string, unknown> | null = null, bestMs = 0
  for (const snap of snapshots.filter(isRecord)) {
    const ms = toEpochMs(snap.savedAt) ?? (snap.date ? new Date(String(snap.date) + 'T00:00:00').getTime() : null)
    if (ms != null && ms > bestMs) { best = snap; bestMs = ms }
  }
  return best ? { snap: best, ms: bestMs } : null
}
// 発注の日付・曜日学習の「今日」。UTC だと日本時間の朝9時まで前日になり、完了した発注が昨日のマスに入っていた
function _todayStr(): string { return localDateKey() }

/** 状態と、使う他の composable */
function _orderSupportSetup({ _ask }: { _ask: Ask }) {
  const { config } = useConfig()
  const { getSnapshots } = useHistory()
  const { getOrders, getLearningEvents } = useOrders()
  const { getMovements } = useMovements()
  const { pendingSession } = useSession()

  /**
   * 発注に参考として持ち込んだ前回の棚卸の在庫（User決定 2026-11-01）。
   * { date, savedAt, items: { [item]: { qty, unit } } } | null
   *
   * 棚卸の数は日が経つほど当てにならないので、完了から2日以内の棚卸だけ、
   * 発注を始めるときに入れるか訊く。入れた数は一覧に「前回」として薄く出し、推奨の計算に使う。
   * この発注で数えた在庫（inventory）とは分けて持つ。混ぜると、始めた瞬間に全品目が
   * 「確認済み」に数えられてしまう。
   */
  const carriedStock: Ref<CarriedStock | null> = ref(null)
  return {
    _ask, config, getSnapshots, getOrders, getLearningEvents, getMovements, pendingSession, carriedStock,
  }
}
type OrderSupportAx = ReturnType<typeof _orderSupportSetup>

function _persistCarry(ax: OrderSupportAx): void {
  try {
    if (ax.carriedStock.value) localStorage.setItem(_ORDER_CARRY_PREFIX + _orderId(ax), JSON.stringify(ax.carriedStock.value))
    else localStorage.removeItem(_ORDER_CARRY_PREFIX + _orderId(ax))
  } catch { /* 端末に保存できない・読めないときは諦める */ }
}

async function _offerCarryStock(ax: OrderSupportAx): Promise<void> {
  const latest = _latestStockSnapshot(ax.getSnapshots())
  if (!latest || Date.now() - latest.ms > CARRY_MAX_MS) return
  const items: Record<string, { qty: unknown, unit: unknown }> = {}
  const lines: unknown[] = Array.isArray(latest.snap.items) ? latest.snap.items : []
  for (const it of lines.filter(isRecord)) {
    if (it.qty == null) continue
    items[String(it.item)] = { qty: it.qty, unit: it.unit ?? '' }
  }
  if (!Object.keys(items).length) return
  const d = new Date(latest.ms)
  const when = `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
  if (!await ax._ask({
    title: `${when} の棚卸の在庫（${Object.keys(items).length}品目）を、この発注の参考に入れますか？`,
    body: '一覧に「前回」として出し、推奨の数の計算に使います。数え直した品目はその数を使います。',
    ok: '参考に入れる', cancel: '入れない',
  })) return
  if (ax.carriedStock.value) return
  ax.carriedStock.value = { date: localDateKey(d), savedAt: latest.ms, items }
  _persistCarry(ax)
}

/**
 * 発注: 発注数も「発注なし」も決めていない品目（完了時に「すべて発注なし（0）で保存しますか？」と訊く・User決定 2026-10-19）。
 * 在庫だけ入れた品目（＝あとで決める）も、まだ開いていない品目も入る。非表示の品目は入れない
 */
function _orderUndecided(ax: OrderSupportAx): string[] {
  const none = new Set(orderNone.value)
  const hidden = new Set(ax.config.hiddenItems ?? [])
  return (ax.config.order ?? []).filter(item => !hidden.has(item) && !(Number(orderDraft.value[item]?.orderQty) > 0) && !none.has(item))
}

function _setOrderNone(ax: OrderSupportAx, item: string, on: boolean): void {
  const has = orderNone.value.includes(item)
  if (on === has) return
  orderNone.value = on ? [...orderNone.value, item] : orderNone.value.filter(n => n !== item)
  try { localStorage.setItem(_ORDER_NONE_PREFIX + _orderId(ax), JSON.stringify(orderNone.value)) } catch { /* 端末に保存できない・読めないときは諦める */ }
}

function _orderId(ax: OrderSupportAx): string { return ax.pendingSession.value?.id ? `ord_${ax.pendingSession.value.id}` : `ord_${shopCode.value || 'local'}` }

// この品目・今日の曜日の適正在庫（学習不足なら null）。
// 日ごとに「発注の見込みから外す」機能はやめた（User決定 2026-11-11・D-041）。発注の行ごとの除外（excluded）はそのまま
function _parLevelFor(ax: OrderSupportAx, item: string) {
  const events = ax.getLearningEvents()
  return calcParLevel(events, item, weekdayOf(_todayStr()))
}

// 理論在庫は発注の入力画面に出さない（消費が入らず、日をまたぐと当てにならない・User決定 2026-11-02）
// 補充目標（発注してここまで戻す水準）と、その根拠。
// 発注点はトリガーであって目標ではないので、目標は別に決める（services/orderBase）。
// 学習（適正在庫）が貯まらない部分利用でも、発注点さえ入っていれば推奨が出る。
// 発注間隔・発注曜日は「店舗としていつ発注が入るか」で決まる。スケジュールが複数あっても
// 品目とスケジュールの紐付けはまだ無いので、全スケジュールの曜日の和集合で扱う。
function _orderHorizonDays(ax: OrderSupportAx): number {
  return orderIntervalDays(ax.config.orderSchedules)
}

function _replenishFor(ax: OrderSupportAx, item: string) {
  const category = ax.config.categories?.[item]
  return orderBaseFor(item, {
    reorderPoints: ax.config.reorderPoints ?? {}, replenishTargets: ax.config.replenishTargets ?? {},
    // 仮定は読み込みのときに normalizeAssumptions を通してある（同じ形に戻るだけ）
    assumptions: normalizeAssumptions(ax.config.orderAssumptions), category: category ? String(category) : '',
    snapshots: ax.getSnapshots(), orders: ax.getOrders(), movements: ax.getMovements(),
    orderDays: allOrderDays(ax.config.orderSchedules), horizonDays: _orderHorizonDays(ax),
    parLevel: _parLevelFor(ax, item),
  }).target
}

// ── 発注の下書きの復元 ──────────────────────────────────────────────────────────
// 発注下書きを localStorage から復元（発注セッション再開時）
function _restoreOrderDraft(ax: OrderSupportAx): void {
  try {
    const raw = localStorage.getItem(_ORDER_CARRY_PREFIX + _orderId(ax))
    const v: unknown = raw ? JSON.parse(raw) : null
    ax.carriedStock.value = isRecord(v) ? v : null
  } catch { ax.carriedStock.value = null }
  try {
    const raw = localStorage.getItem(ORDER_DRAFT_PREFIX + _orderId(ax))
    const v: unknown = raw ? JSON.parse(raw) : null
    orderDraft.value = isRecord(v) ? draftOf(dropHeldLines(v)) : {}
  } catch { orderDraft.value = {} }
  try {
    const none: unknown = JSON.parse(localStorage.getItem(_ORDER_NONE_PREFIX + _orderId(ax)) || '[]')
    const list: unknown[] = Array.isArray(none) ? none : []
    orderNone.value = list.filter((n): n is string => typeof n === 'string' && !orderDraft.value[n])
  } catch { orderNone.value = [] }
}

export function useOrderSupport(...args: Parameters<typeof _orderSupportSetup>) {
  const ax = _orderSupportSetup(...args)
  const bind = <A extends unknown[], R>(f: (ax: OrderSupportAx, ...a: A) => R) => (...a: A): R => f(ax, ...a)
  return {
    _ORDER_NONE_PREFIX, carriedStock: ax.carriedStock, _offerCarryStock: bind(_offerCarryStock), _orderUndecided: bind(_orderUndecided),
    _setOrderNone: bind(_setOrderNone), _orderId: bind(_orderId), _todayStr, _replenishFor: bind(_replenishFor),
    _restoreOrderDraft: bind(_restoreOrderDraft),
  }
}
