// 品目の変わらない ID を設定の表に付ける・引き継ぐ（端末だけが使う分）。ID の決め方は shared/itemId.js。
import { itemIdFor, isItemId } from '../../../shared/itemId.js'
export { itemIdFor, isItemId }

/**
 * 名前 → ID の表に、まだ ID の無い品目を足す。今ある対応は変えない・消さない（消した品目の ID も残す）。
 * @returns {{ map: object, added: number }} map は新しいオブジェクト（足すものが無ければ元のまま）
 */
export function ensureItemIds(itemIds, names, shop) {
  const src = itemIds && typeof itemIds === 'object' && !Array.isArray(itemIds) ? itemIds : {}
  const map = {}
  for (const [n, id] of Object.entries(src)) if (isItemId(id)) map[n] = id
  const used = new Set(Object.values(map))
  let added = 0
  for (const n of names || []) {
    if (typeof n !== 'string' || !n || map[n]) continue
    let id = itemIdFor(shop, n)
    for (let k = 1; used.has(id); k++) id = itemIdFor(shop, `${n}#${k}`)
    map[n] = id; used.add(id); added++
  }
  return { map: added || Object.keys(map).length !== Object.keys(src).length ? map : src, added }
}

/** 名前を変えたとき、ID を新しい名前へ引き継ぐ（古い名前の対応は外す） */
export function renameItemId(itemIds, oldName, newName) {
  if (!itemIds || !itemIds[oldName] || oldName === newName) return itemIds
  const map = { ...itemIds, [newName]: itemIds[oldName] }
  delete map[oldName]
  return map
}
