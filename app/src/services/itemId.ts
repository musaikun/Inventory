// 品目の変わらない ID を設定の表に付ける・引き継ぐ（端末だけが使う分）。ID の決め方は shared/itemId.js。
import { itemIdFor, isItemId } from '../../../shared/itemId.js'
import { isRecord } from '../composables/configShape.js'
export { itemIdFor, isItemId }

/**
 * 名前 → ID の表に、まだ ID の無い品目を足す。今ある対応は変えない・消さない（消した品目の ID も残す）。
 * @param {unknown} itemIds
 * @param {unknown[]} names
 * @param {string} shop
 * @returns {{ map: Record<string, string>, added: number }} map は新しいオブジェクト（足すものが無ければ元のまま。どちらも値は ID だけ）
 */
/** 値が全部 ID の表か */
const isIdMap = (src: Record<string, unknown>): src is Record<string, string> => Object.values(src).every(isItemId)

export function ensureItemIds(itemIds: unknown, names: readonly unknown[] | null | undefined, shop: string): { map: Record<string, string>, added: number } {
  const src: Record<string, unknown> = isRecord(itemIds) && !Array.isArray(itemIds) ? itemIds : {}
  // 名前は Map で持つ（constructor・__proto__ などの名前が Object の項目に当たらないように・BUG-003）
  const map = new Map<string, string>()
  for (const [n, id] of Object.entries(src)) if (isItemId(id)) map.set(n, id)
  const used = new Set(map.values())
  let added = 0
  for (const n of names || []) {
    if (typeof n !== 'string' || !n || map.has(n)) continue
    let id = itemIdFor(shop, n)
    for (let k = 1; used.has(id); k++) id = itemIdFor(shop, `${n}#${k}`)
    map.set(n, id); used.add(id); added++
  }
  // 足したものも外したものも無ければ元のまま（ID でない値が1つでもあれば、外した新しい表）
  return { map: added || !isIdMap(src) ? Object.fromEntries(map) : src, added }
}

/** 名前を変えたとき、ID を新しい名前へ引き継ぐ（古い名前の対応は外す） */
export function renameItemId<V>(itemIds: Record<string, V>, oldName: string, newName: string): Record<string, V>
export function renameItemId<V>(itemIds: Record<string, V> | null | undefined, oldName: string, newName: string): Record<string, V> | null | undefined
export function renameItemId<V>(itemIds: Record<string, V> | null | undefined, oldName: string, newName: string): Record<string, V> | null | undefined {
  if (!itemIds || !Object.hasOwn(itemIds, oldName) || !itemIds[oldName] || oldName === newName) return itemIds
  const id = itemIds[oldName]
  return Object.fromEntries([...Object.entries(itemIds).filter(([n]) => n !== oldName && n !== newName), [newName, id]])
}
