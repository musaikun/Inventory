/**
 * 発注数の同期（受信・参加時の一括・送る中身）と、発注の下書きの保存。App.vue から移した（TS-001 段階A）。
 * 下書きは端末（localStorage）に置き、発注の記録（orders）をセッションに1つ組み直す。D1 へ書くのは入力した端末だけ。
 * 下書きの置き場所の名前（_orderId）・今日・「発注なし」の印は App が持つので受け取る。
 */
import { setOrderCallbacks, setOrdersSnapshotCallback, registerOrdersGetter } from './useSync.js'
import { saveOrderToD1 } from './useStore.js'
import { useOrders } from './useOrders.js'
import { deviceName } from './useDeviceId.js'
import { mergeOrderSnapshot, applyOrderLine, orderDraftToPayload } from '../services/orderSync.js'
import { sessionMode, orderDraft, type OrderDraftLine } from './sessionScreenState.js'
import { isRecord } from './configShape.js'
import type { Ref } from 'vue'

// 下書きの行のうち記録の形のもの（applyOrderLine が返す行はどれも記録）
export function draftOf(d: Record<string, unknown>): Record<string, OrderDraftLine> {
  const out: Record<string, OrderDraftLine> = {}
  for (const [k, v] of Object.entries(d)) if (isRecord(v)) out[k] = v
  return out
}

// 発注の下書きの localStorage の名前の頭（App の復元・片付けも同じ値を読む）
export const ORDER_DRAFT_PREFIX = 'order_draft_'

export function useOrderSync({ pendingSession, _orderId, _todayStr, _setOrderNone }: {
  pendingSession: Readonly<Ref<unknown>>,
  _orderId: () => string,
  _todayStr: () => string,
  _setOrderNone: (item: string, on: boolean) => void,
}) {
  const { upsertOrder } = useOrders()

  // リモートからの発注数更新: 下書きへ反映（localStorage のみ保存。D1 は発信元が書く）。
  // 品目名はルームから unknown で届く。下書きの表を引くときと同じ文字にする
  function applyRemoteOrderUpdate(item: unknown, orderQty: unknown, unit: unknown, lot: unknown, by: unknown): void {
    const ingredient = String(item)
    orderDraft.value = draftOf(applyOrderLine(orderDraft.value, ingredient, { orderQty, unit, lot, by }))
    if (Number(orderQty) > 0) _setOrderNone(ingredient, false)
    _persistOrderDraftLocal()
    _upsertOrderRecord()
  }

  function applyRemoteOrderRemove(item: unknown): void {
    const ingredient = String(item)
    _setOrderNone(ingredient, true)   // ほかの端末で「発注なしで確定」した
    if (!orderDraft.value[ingredient]) return
    orderDraft.value = draftOf(applyOrderLine(orderDraft.value, ingredient, { orderQty: 0 }))
    _persistOrderDraftLocal()
    _upsertOrderRecord()
  }

  // 参加/新セッション時の一括同期: DO の発注数を正として揃える（在庫は別ルートで保持）。
  function applyOrdersSnapshot(orders: unknown): void {
    if (!orders || typeof orders !== 'object') return
    orderDraft.value = draftOf(mergeOrderSnapshot(orderDraft.value, orders))
    _persistOrderDraftLocal()
    _upsertOrderRecord()
  }

  // session_start でホストが送る発注数ペイロード。
  function _ordersPayload() {
    return orderDraftToPayload(orderDraft.value, deviceName.value || '')
  }

  // 発注下書きを localStorage にのみ保存（リモート反映時の軽量保存・D1 書き込みなし）。
  function _persistOrderDraftLocal(): void {
    try { localStorage.setItem(ORDER_DRAFT_PREFIX + _orderId(), JSON.stringify(orderDraft.value)) } catch { /* 端末に保存できない・読めないときは諦める */ }
  }

  // 発注下書きをセッション単位で 1 レコードに集約し、localStorage + useOrders + D1 へ保存する。
  function _persistOrderDraft(): void {
    _persistOrderDraftLocal()
    const rec = _upsertOrderRecord()
    if (rec) saveOrderToD1(rec)
  }

  // 下書きから発注の記録（orders）を組み直す。D1 へは書かない（書くのは入力した端末）。
  // 他の端末が入れた発注数もここで記録に載せる。以前は自分で確定したときしか組み直さず、
  // ゲストだけが入力した発注はホストの記録（＝履歴カレンダー）に出なかった。
  function _upsertOrderRecord() {
    if (sessionMode.value !== 'order') return null
    const lines = Object.entries(orderDraft.value)
      .filter(([, d]) => Number(d['orderQty']) > 0)
      .map(([item, d]) => ({
        item, qty: d['orderQty'], unit: d['unit'] || '', stock: d['stock'], lot: d['lot'],
      }))
    const s = pendingSession.value
    return upsertOrder({ id: _orderId(), date: _todayStr(), sessionId: (isRecord(s) ? s['id'] : undefined) ?? null, lines })
  }

  setOrderCallbacks(applyRemoteOrderUpdate, applyRemoteOrderRemove)
  setOrdersSnapshotCallback(applyOrdersSnapshot)
  registerOrdersGetter(_ordersPayload)

  return { _persistOrderDraft, _upsertOrderRecord }
}
