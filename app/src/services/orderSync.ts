// 発注数のルーム同期にまつわる純関数（副作用なし・テスト容易化のため App.vue から分離）。
// orderDraft の1エントリ = { orderQty, stock, unit, lot }。DO 側の orders エントリ =
// { orderQty, unit, lot, enteredBy, enteredById, updatedAt }。stock は在庫チャネル側で
// 保持するため同期ペイロードには含めない（ローカル下書きの stock は保全する）。
//
// 下書きに載るのは発注数>0 の品目だけ。「保留」（在庫だけ・発注数0）は廃止した
// （User判断 2026-09-28）。保留のまま完了すると発注が1件も記録されず、履歴にも残らなかった。
import { isRecord } from '../composables/configShape.js'

/** 下書きの1品目。発注数のほかは届いた値をそのまま持つ */
export interface OrderDraftEntry { orderQty: number; stock: unknown; unit: unknown; lot: unknown; by: unknown }
/** DO へ送る1品目 */
export interface OrderPayloadEntry { orderQty: number; unit: unknown; lot: unknown; enteredBy: string }
/** 届いた1品目の更新 */
export interface OrderLineUpdate { orderQty?: unknown; unit?: unknown; lot?: unknown; by?: unknown }

const recOf = (v: unknown): Record<string, unknown> | null => isRecord(v) ? v : null

/** 発注数が入っている行だけにする（以前の版が端末に残した保留を落とす） */
export function dropHeldLines<T>(draft: Record<string, T> | null = {}): Record<string, T> {
  const out: Record<string, T> = {}
  for (const [item, d] of Object.entries(draft || {})) if (d && Number(recOf(d)?.orderQty) > 0) out[item] = d
  return out
}

// DO の orders スナップショットを下書きへ揃える。発注数>0 の品目だけ残し、
// ローカルに持っていた stock は品目ごとに引き継ぐ（在庫は別ルートで同期されるため）。
export function mergeOrderSnapshot(prevDraft: Record<string, unknown> | null = {}, serverOrders: unknown = {}): Record<string, OrderDraftEntry> {
  const next: Record<string, OrderDraftEntry> = {}
  if (isRecord(serverOrders)) {
    for (const [item, raw] of Object.entries(serverOrders)) {
      const d = recOf(raw)
      if (d && Number(d.orderQty) > 0) {
        next[item] = {
          orderQty: Number(d.orderQty),
          stock:    recOf(prevDraft?.[item])?.stock ?? null,
          unit:     d.unit || '',
          lot:      d.lot ?? 1,
          by:       d.enteredBy || '',
        }
      }
    }
  }
  return next
}

// リモートの1品目更新を下書きへ反映（他フィールドは既存値を引き継ぐ）。
// orderQty<=0 は取り消し（該当品目を落とす）。
export function applyOrderLine(prevDraft: Record<string, unknown> = {}, ingredient: string, { orderQty, unit, lot, by }: OrderLineUpdate = {}): Record<string, unknown> {
  const next = { ...prevDraft }
  const prev = recOf(prevDraft[ingredient])
  if (Number(orderQty) > 0) {
    next[ingredient] = {
      orderQty: Number(orderQty),
      stock:    prev?.stock ?? null,
      unit:     unit || prev?.unit || '',
      lot:      lot ?? prev?.lot ?? 1,
      by:       by ?? prev?.by ?? '',
    }
  } else {
    delete next[ingredient]
  }
  return next
}

// 下書き → session_start で DO へ送る orders ペイロード。発注数>0 のみ。
export function orderDraftToPayload(draft: Record<string, unknown> | null = {}, enteredBy = ''): Record<string, OrderPayloadEntry> {
  const out: Record<string, OrderPayloadEntry> = {}
  for (const [item, raw] of Object.entries(draft || {})) {
    const d = recOf(raw)
    if (d && Number(d.orderQty) > 0) {
      out[item] = { orderQty: Number(d.orderQty), unit: d.unit || '', lot: d.lot ?? 1, enteredBy }
    }
  }
  return out
}
