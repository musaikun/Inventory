// 品目の変わらない ID を D1 の明細へ入れる（サーバーだけが使う分）。ID の決め方は shared/itemId.ts。
import { itemIdFor, isItemId } from '../../shared/itemId.js'
export { itemIdFor, isItemId }

/** 明細の1行。名前（item）と端末から届いた ID（itemId）は確かめる前 */
export interface ItemRow {
  item?: unknown
  itemId?: unknown
}

/**
 * D1 の明細へ ID を入れるための「名前 → ID」の表（JSON 文字列。SQL の json_each(?) で引く）。
 * 端末から正しい形の ID が届けばそれを使い、無ければ店舗コード＋名前から計算する（ITEM-001 I-2）。
 * 名前を変えた品目などで食い違った分は I-3 で設定の表に合わせる。
 */
export function itemIdMapJson(
  rows: Iterable<ItemRow>, shop: string,
  nameOf: (r: ItemRow) => unknown = r => r.item, hintOf: (r: ItemRow) => unknown = r => r.itemId,
): string {
  // Map で持つ（{} だと constructor・__proto__ などの名前が Object の項目に当たって表に入らない・BUG-002）
  const map = new Map<string, string>()
  for (const r of rows) {
    const n = nameOf(r)
    if (typeof n !== 'string' || !n || map.has(n)) continue
    const h = hintOf(r)
    map.set(n, isItemId(h) ? h : itemIdFor(shop, n))
  }
  return JSON.stringify(Object.fromEntries(map))
}

/** INSERT ... SELECT の SELECT リストで、名前の列から ID を引く式（bound parameter は1個） */
export const itemIdFromMapSql = (nameCol: string): string => `(SELECT j.value FROM json_each(?) j WHERE j.key = ${nameCol})`
