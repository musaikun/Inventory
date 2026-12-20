// 品目・在庫の発注点のモード: 1品目ずつテンキーで入れて次へ、今の検索・絞り込みで見えている品目にまとめて入れる。
import { ref, computed, onUnmounted, type Ref } from 'vue'

export interface ReorderGroup { key: string; label: string; items: string[] }

interface Options {
  config: { reorderPoints?: Record<string, unknown>; categories?: Record<string, unknown> }
  allItems: Ref<string[]>
  search: Ref<string>
  itemFilter: Ref<((item: string) => boolean) | null>
  canReorder: Ref<boolean>
  setReorderPoint: (item: string, v: unknown) => void
  neighbor: (item: string, d: number) => string | null
}

export function useReorderMode(o: Options) {
  const { config } = o
  const reorderOpen = ref<string | null>(null)   // テンキーを開いている品目
  const reorderFromSheet = ref(false)   // 品目の情報の「直す」から（次へは進まない）
  const bulkOpen = ref(false)
  const reorderMsg = ref('')
  let rpT: ReturnType<typeof setTimeout> | undefined
  function say(t: string): void { reorderMsg.value = t; clearTimeout(rpT); rpT = setTimeout(() => { reorderMsg.value = '' }, 3000) }
  const rpOf = (item: string): number | null => { const v = Number(config.reorderPoints?.[item]); return config.reorderPoints?.[item] != null && Number.isFinite(v) ? v : null }
  function onReorderSet(v: unknown, { next }: { next?: boolean } = {}): void {
    const item = reorderOpen.value
    if (!item || !o.canReorder.value) return
    o.setReorderPoint(item, v)
    const nx = next ? o.neighbor(item, 1) : null
    reorderOpen.value = nx || null
    if (!reorderOpen.value) reorderFromSheet.value = false
  }
  // まとめて: 今の検索・絞り込みで見えている品目（閉じた分類も含む）を、分類ごとに
  const bulkGroups = computed((): ReorderGroup[] => {
    const q = o.search.value.trim().toLowerCase(), f = o.itemFilter.value
    const items = o.allItems.value.filter(i => (!q || i.toLowerCase().includes(q)) && (!f || f(i)))
    const byCat = new Map<string, string[]>()
    for (const i of items) {
      const c = String(config.categories?.[i] || '分類なし')
      const list = byCat.get(c)
      if (list) list.push(i); else byCat.set(c, [i])
    }
    return [...[...byCat].map(([c, list]) => ({ key: `c:${c}`, label: c, items: list })), ...(byCat.size > 1 ? [{ key: '*', label: '見えている品目すべて', items }] : [])]
  })
  function onBulkApply(list: readonly { item: string; value: unknown }[]): void {
    if (!o.canReorder.value) return
    for (const r of list) o.setReorderPoint(r.item, r.value)
    bulkOpen.value = false
    say(`${list.length}品目の発注点を入れました`)
  }
  onUnmounted(() => clearTimeout(rpT))

  return { reorderOpen, reorderFromSheet, bulkOpen, reorderMsg, rpOf, onReorderSet, bulkGroups, onBulkApply }
}
