// 品目・在庫の絞り込み（User決定 2026-10-03：管理の「整える・確認」を在庫タブへ）。
// 要補充（発注点を手で入れた品目だけ。1つも無ければ出さない）/ 期限 / 情報不足 / 重複かも（絞り込みではなく候補の一覧を開く）。
// 何も選んでいない状態が「すべて」で、選んだものをもう一度選ぶと外れる（User決定 2026-10-04）。
import { ref, computed, type Ref } from 'vue'
import { findDuplicatePairs } from '../services/duplicateItems.js'
import { itemCheckRows, ITEM_CHECKS } from '../utils/itemCheck.js'
import { stockDatesOf, expiryOf, expiryLabel, type Expiry } from '../services/stockDates.js'
import { itemIdOf } from './useConfig'
import { can } from './useAuth.js'

export interface StockChip { key: string; label: string; n: number; warn: boolean }
interface CheckRow { item: string; missing: string[] }

interface Options {
  config: Parameters<typeof itemCheckRows>[0] & {
    order: string[]; units?: Record<string, unknown>; codes?: Record<string, unknown>; hiddenItems?: string[]
    notDuplicates?: unknown; reorderPoints?: Record<string, unknown>
  }
  allItems: Ref<string[]>
  moves: Ref<unknown[]>
  snaps: Ref<unknown[]>
  remainForDatesOf: (item: string) => number | null
  needsReorder: (item: string) => boolean
  reorderCount: Ref<number>
  reorderSetCount: Ref<number>
  mode: () => string
  openDuplicates: () => void
}

const CHECK_CHIP: Record<string, string> = Object.fromEntries(ITEM_CHECKS.map((c: { key: string; chip: string }) => [c.key, c.chip]))

const strings = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

export function useStockFilter(o: Options) {
  const { config } = o
  const filter = ref('')   // '' | 'unset' | 'low' | 'exp' | 'check'
  // 期限: 残っている束のいちばん近い期限が3日以内・切れた品目（期限を入れた入庫が無ければ出さない）
  const expiryMap = computed(() => {
    const out = new Map<string, Expiry>()
    for (const item of o.allItems.value) {
      const e: Expiry | null = expiryOf(stockDatesOf(item, o.moves.value, o.remainForDatesOf(item)))
      if (e && e.level !== 'ok') out.set(item, e)
    }
    return out
  })
  function expiryText(item: string): string { return expiryLabel(expiryMap.value.get(item)) }
  const checkMap = computed(() => new Map<string, CheckRow>(itemCheckRows(config, { snapshots: o.snaps.value }).map((r: CheckRow) => [r.item, r])))
  const dupCount = computed(() => findDuplicatePairs({
    order: config.order, units: config.units, codes: config.codes, hidden: config.hiddenItems,
    notDuplicates: strings(config.notDuplicates), idOf: itemIdOf,
  }).length)
  const chips = computed(() => {
    const out: StockChip[] = []
    if (o.mode() === 'reorder') {
      const unset = o.allItems.value.filter(i => config.reorderPoints?.[i] == null).length
      out.push({ key: 'unset', label: '未設定だけ', n: unset, warn: false })
    }
    if (o.reorderSetCount.value) out.push({ key: 'low', label: '要補充', n: o.reorderCount.value, warn: o.reorderCount.value > 0 })
    if (expiryMap.value.size) out.push({ key: 'exp', label: '期限', n: expiryMap.value.size, warn: true })
    out.push({ key: 'check', label: '情報不足', n: checkMap.value.size, warn: checkMap.value.size > 0 })
    // 同じ品目らしい組があるときだけ（ITEM-001 I-5）。押すと候補の一覧（絞り込みではない）
    if (dupCount.value && can('item.admin')) out.push({ key: 'dup', label: '重複かも', n: dupCount.value, warn: false })
    return out
  })
  // チップが消えた（発注点を全部外した等）ら絞り込みを外す
  const activeFilter = computed(() => (chips.value.some(c => c.key === filter.value) ? filter.value : ''))
  // 絞り込みのプルダウン（チップから替えた・User 2026-12-04）。「重複かも」は絞り込みではなく候補の一覧を開く
  const filterSel = computed({
    get: () => activeFilter.value,
    set: (v: string) => { if (v === 'dup') { o.openDuplicates(); return } filter.value = v || '' },
  })
  const itemFilter = computed(() => {
    if (activeFilter.value === 'unset') return (item: string) => config.reorderPoints?.[item] == null
    if (activeFilter.value === 'low') return (item: string) => o.needsReorder(item)
    if (activeFilter.value === 'exp') return (item: string) => expiryMap.value.has(item)
    if (activeFilter.value === 'check') return (item: string) => checkMap.value.has(item)
    return null
  })
  function checkLabel(item: string): string {
    const r = checkMap.value.get(item)
    return r ? r.missing.map(k => CHECK_CHIP[k]).filter(Boolean).join('・') : ''
  }

  return { filter, expiryMap, expiryText, chips, activeFilter, filterSel, itemFilter, checkLabel }
}
