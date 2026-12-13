// 発注の支え: 前回の棚卸の在庫の繰り越し・「発注なし」の印・まだ決めていない品目・補充の目標・発注の下書きの復元
// （App.vue から移した・TS-001 段階A）
import { ref } from 'vue'
import { useConfig } from './useConfig.js'
import { useHistory } from './useHistory.js'
import { useOrders } from './useOrders.js'
import { useMovements } from './useMovements.js'
import { useSession } from './useSession.js'
import { shopCode } from './useStore.js'
import { orderDraft, orderNone } from './sessionScreenState.js'
import { ORDER_DRAFT_PREFIX } from './useOrderSync.js'
import { localDateKey } from '../utils/localDate.js'
import { toEpochMs } from '../services/participantStats.js'
import { parLevel as calcParLevel, weekdayOf } from '../services/orderLearning.js'
import { orderBaseFor } from '../services/orderBase.js'
import { allOrderDays, orderIntervalDays } from '../services/orderScheduleUtil.js'
import { dropHeldLines } from '../services/orderSync.js'

export function useOrderSupport({ _ask }) {
  const { config } = useConfig()
  const { getSnapshots } = useHistory()
  const { getOrders, getLearningEvents } = useOrders()
  const { getMovements } = useMovements()
  const { pendingSession } = useSession()

  // 進行中の発注の下書き（orderDraft）と「発注なしで確定」した品目（orderNone）は composables/sessionScreenState.js
  const _ORDER_NONE_PREFIX = 'order_none_'

  /**
   * 発注に参考として持ち込んだ前回の棚卸の在庫（User決定 2026-11-01）。
   * { date, savedAt, items: { [item]: { qty, unit } } } | null
   *
   * 棚卸の数は日が経つほど当てにならないので、完了から2日以内の棚卸だけ、
   * 発注を始めるときに入れるか訊く。入れた数は一覧に「前回」として薄く出し、推奨の計算に使う。
   * この発注で数えた在庫（inventory）とは分けて持つ。混ぜると、始めた瞬間に全品目が
   * 「確認済み」に数えられてしまう。
   */
  const carriedStock = ref(null)
  const _ORDER_CARRY_PREFIX = 'order_carry_'
  const CARRY_MAX_MS = 2 * 24 * 60 * 60 * 1000
  function _persistCarry() {
    try {
      if (carriedStock.value) localStorage.setItem(_ORDER_CARRY_PREFIX + _orderId(), JSON.stringify(carriedStock.value))
      else localStorage.removeItem(_ORDER_CARRY_PREFIX + _orderId())
    } catch (_) {}
  }
  // 完了した棚卸のうち、いちばん新しいもの（破棄した棚卸は履歴に残らないので入らない）
  function _latestStockSnapshot() {
    let best = null, bestMs = 0
    for (const snap of getSnapshots()) {
      const ms = toEpochMs(snap?.savedAt) ?? (snap?.date ? new Date(snap.date + 'T00:00:00').getTime() : null)
      if (ms != null && ms > bestMs) { best = snap; bestMs = ms }
    }
    return best ? { snap: best, ms: bestMs } : null
  }
  async function _offerCarryStock() {
    const latest = _latestStockSnapshot()
    if (!latest || Date.now() - latest.ms > CARRY_MAX_MS) return
    const items = {}
    for (const it of latest.snap.items ?? []) {
      if (it?.qty == null) continue
      items[it.item] = { qty: it.qty, unit: it.unit ?? '' }
    }
    if (!Object.keys(items).length) return
    const d = new Date(latest.ms)
    const when = `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
    if (!await _ask({
      title: `${when} の棚卸の在庫（${Object.keys(items).length}品目）を、この発注の参考に入れますか？`,
      body: '一覧に「前回」として出し、推奨の数の計算に使います。数え直した品目はその数を使います。',
      ok: '参考に入れる', cancel: '入れない',
    })) return
    if (carriedStock.value) return
    carriedStock.value = { date: localDateKey(d), savedAt: latest.ms, items }
    _persistCarry()
  }
  /**
   * 発注: 発注数も「発注なし」も決めていない品目（完了時に「すべて発注なし（0）で保存しますか？」と訊く・User決定 2026-10-19）。
   * 在庫だけ入れた品目（＝あとで決める）も、まだ開いていない品目も入る。非表示の品目は入れない
   */
  function _orderUndecided() {
    const none = new Set(orderNone.value)
    const hidden = new Set(config.hiddenItems ?? [])
    return (config.order ?? []).filter(item => !hidden.has(item) && !(Number(orderDraft.value[item]?.orderQty) > 0) && !none.has(item))
  }
  function _setOrderNone(item, on) {
    const has = orderNone.value.includes(item)
    if (on === has) return
    orderNone.value = on ? [...orderNone.value, item] : orderNone.value.filter(n => n !== item)
    try { localStorage.setItem(_ORDER_NONE_PREFIX + _orderId(), JSON.stringify(orderNone.value)) } catch (_) {}
  }
  function _orderId() { return pendingSession.value?.id ? `ord_${pendingSession.value.id}` : `ord_${shopCode.value || 'local'}` }
  // 発注の日付・曜日学習の「今日」。UTC だと日本時間の朝9時まで前日になり、完了した発注が昨日のマスに入っていた
  function _todayStr() { return localDateKey() }

  // この品目・今日の曜日の適正在庫（学習不足なら null）。
  // 日ごとに「発注の見込みから外す」機能はやめた（User決定 2026-11-11・D-041）。発注の行ごとの除外（excluded）はそのまま
  function _parLevelFor(item) {
    const events = getLearningEvents()
    return calcParLevel(events, item, weekdayOf(_todayStr()))
  }
  // 理論在庫は発注の入力画面に出さない（消費が入らず、日をまたぐと当てにならない・User決定 2026-11-02）
  // 補充目標（発注してここまで戻す水準）と、その根拠。
  // 発注点はトリガーであって目標ではないので、目標は別に決める（services/orderBase）。
  // 学習（適正在庫）が貯まらない部分利用でも、発注点さえ入っていれば推奨が出る。
  // 発注間隔・発注曜日は「店舗としていつ発注が入るか」で決まる。スケジュールが複数あっても
  // 品目とスケジュールの紐付けはまだ無いので、全スケジュールの曜日の和集合で扱う。
  function _orderHorizonDays() {
    return orderIntervalDays(config.orderSchedules)
  }
  function _replenishFor(item) {
    return orderBaseFor(item, {
      reorderPoints: config.reorderPoints ?? {}, replenishTargets: config.replenishTargets ?? {},
      assumptions: config.orderAssumptions ?? null, category: config.categories?.[item] ?? '',
      snapshots: getSnapshots(), orders: getOrders(), movements: getMovements(),
      orderDays: allOrderDays(config.orderSchedules), horizonDays: _orderHorizonDays(),
      parLevel: _parLevelFor(item),
    }).target
  }

  // ── 発注の下書きの復元 ──────────────────────────────────────────────────────────
  // 発注下書きを localStorage から復元（発注セッション再開時）
  function _restoreOrderDraft() {
    try {
      const raw = localStorage.getItem(_ORDER_CARRY_PREFIX + _orderId())
      carriedStock.value = raw ? JSON.parse(raw) : null
    } catch (_) { carriedStock.value = null }
    try {
      const raw = localStorage.getItem(ORDER_DRAFT_PREFIX + _orderId())
      orderDraft.value = raw ? dropHeldLines(JSON.parse(raw) || {}) : {}
    } catch (_) { orderDraft.value = {} }
    try {
      const none = JSON.parse(localStorage.getItem(_ORDER_NONE_PREFIX + _orderId()) || '[]')
      orderNone.value = Array.isArray(none) ? none.filter(n => !orderDraft.value[n]) : []
    } catch (_) { orderNone.value = [] }
  }

  return {
    _ORDER_NONE_PREFIX, carriedStock, _offerCarryStock, _orderUndecided, _setOrderNone, _orderId, _todayStr, _replenishFor,
    _restoreOrderDraft,
  }
}
