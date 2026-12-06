// 品目の変わらない ID を D1 の明細へ入れる（サーバーだけが使う分）。ID の決め方は shared/itemId.js。
import { itemIdFor, isItemId } from '../../shared/itemId.js'
export { itemIdFor, isItemId }

/**
 * D1 の明細へ ID を入れるための「名前 → ID」の表（JSON 文字列。SQL の json_each(?) で引く）。
 * 端末から正しい形の ID が届けばそれを使い、無ければ店舗コード＋名前から計算する（ITEM-001 I-2）。
 * 名前を変えた品目などで食い違った分は I-3 で設定の表に合わせる。
 */
export function itemIdMapJson(rows, shop, nameOf = r => r.item, hintOf = r => r.itemId) {
  const map = {}
  for (const r of rows) {
    const n = nameOf(r)
    if (typeof n !== 'string' || !n || map[n]) continue
    const h = hintOf(r)
    map[n] = isItemId(h) ? h : itemIdFor(shop, n)
  }
  return JSON.stringify(map)
}

/** INSERT ... SELECT の SELECT リストで、名前の列から ID を引く式（bound parameter は1個） */
export const itemIdFromMapSql = nameCol => `(SELECT j.value FROM json_each(?) j WHERE j.key = ${nameCol})`
