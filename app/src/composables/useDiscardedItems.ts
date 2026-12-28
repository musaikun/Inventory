// 破棄したセッションの最中に手で足した品目は残さない（破棄だから・User決定 2026-10-27）。
// 24時間は元に戻せるので、外した品目はこの端末に取っておき、戻したときに入れ直す（SessionListPage から分けた）
import { onMounted } from 'vue'
import { useConfig } from './useConfig'
import { isRecord, names } from './configShape'
import type { AddedItemBackup } from './configItemEdit'
import { STORAGE_KEYS } from '../utils/storageKeys.js'

const _key = (id: string) => `${STORAGE_KEYS.discardedItemsPrefix}${id}`

// 端末に取っておいた1品目を読む（名前の無いものは外す。タグは文字の並びだけ。ほかの値はそのまま渡す）
const _tags = (v: unknown) => (Array.isArray(v) ? names(v) : null)
function _backup(v: unknown): AddedItemBackup | null {
  if (!isRecord(v) || typeof v.name !== 'string') return null
  return {
    name: v.name, added: isRecord(v.added) ? v.added : undefined,
    unit: v.unit, price: v.price, category: v.category, code: v.code, lot: v.lot, image: v.image,
    tagsA: _tags(v.tagsA), tagsB: _tags(v.tagsB), tagsR: _tags(v.tagsR),
  }
}

export function useDiscardedItems() {
  const { removeItemsAddedIn, restoreAddedItems } = useConfig()
  function dropItemsOf(id: string) {
    const out = removeItemsAddedIn(id)
    if (!out.length) return
    try { localStorage.setItem(_key(id), JSON.stringify({ at: Date.now(), items: out })) } catch { /* 端末に保存できない・読めないときは諦める */ }
  }
  // 元に戻せる期間（24時間）を過ぎた取り置きは捨てる
  onMounted(() => {
    try {
      for (let i = localStorage.length - 1; i >= 0; i--) {
        const k = localStorage.key(i)
        if (!k?.startsWith(STORAGE_KEYS.discardedItemsPrefix)) continue
        const v: unknown = JSON.parse(localStorage.getItem(k) || '{}')
        const at = (isRecord(v) ? v.at : undefined) ?? 0
        if (Date.now() - Number(at) > 26 * 3600_000) localStorage.removeItem(k)
      }
    } catch { /* 端末に保存できない・読めないときは諦める */ }
  })
  function bringItemsBack(id: string) {
    try {
      const raw = localStorage.getItem(_key(id))
      if (!raw) return
      localStorage.removeItem(_key(id))
      const v: unknown = JSON.parse(raw)
      const items = isRecord(v) && Array.isArray(v.items) ? v.items : []
      restoreAddedItems(items.map(_backup))
    } catch { /* 端末に保存できない・読めないときは諦める */ }
  }
  return { dropItemsOf, bringItemsBack }
}
