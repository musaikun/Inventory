// 前回差アラート: 前の月の月末在庫と比べて、急に増えた・減った・新しく出た・今回無い品目を拾う。
// 条件（金額／数量・増加率・最小差）は画面を戻っても残す。
import { ref, computed, type Ref } from 'vue'
import type { ReportSnap, ReportItem } from './useReportData'

export type DiffMode = 'value' | 'qty'
export interface DiffChange { item: string; curVal: number; prevVal: number; ratio: number; unit?: string }
export interface DiffAppeared { item: string; curVal: number; unit?: string }
export interface DiffGone { item: string; prevVal: number; unit?: string }
export interface DiffRows { increases: DiffChange[]; decreases: DiffChange[]; appeared: DiffAppeared[]; gone: DiffGone[] }

/** 前回は数えてあって今回は数えていない品目（値が下限以上のものだけ） */
function _goneItems(cur: readonly ReportItem[], prev: readonly ReportItem[], valOf: (it: ReportItem & { qty: number }) => number, floor: number): DiffGone[] {
  const counted = new Set(cur.filter(it => it.qty !== null).map(it => it.item))
  const out: DiffGone[] = []
  for (const it of prev) {
    if (it.qty === null || counted.has(it.item)) continue
    const prevVal = valOf({ ...it, qty: it.qty })
    if (prevVal >= floor) out.push({ item: it.item, prevVal, unit: it.unit })
  }
  return out
}

export function useDiffAlert(current: Ref<ReportSnap | null>, prevSnap: Ref<ReportSnap | null>, canValue: Ref<boolean>) {
  const alertMode = ref<DiffMode>('value')
  const effectiveMode = computed((): DiffMode => (canValue.value ? alertMode.value : 'qty'))
  const threshold = ref(200)          // 増加率 %（150〜500）
  const floorValue = ref(1000)        // 金額の下限（円）
  const floorQty   = ref(3)           // 数量の下限

  const diffRows = computed((): DiffRows => {
    const cur = current.value
    const pv  = prevSnap.value
    const empty: DiffRows = { increases: [], decreases: [], appeared: [], gone: [] }
    if (!cur || !pv) return empty

    const prevMap = new Map<string, ReportItem>()
    for (const it of pv.items) prevMap.set(it.item, it)

    const isValue = effectiveMode.value === 'value'
    const floor = isValue ? floorValue.value : floorQty.value
    const th = threshold.value / 100
    const valOf = (it: ReportItem & { qty: number }) => (isValue ? (it.subtotal ?? 0) : it.qty)

    const increases: DiffChange[] = [], decreases: DiffChange[] = [], appeared: DiffAppeared[] = [], gone: DiffGone[] = []

    for (const it of cur.items) {
      if (it.qty === null) continue
      const p = prevMap.get(it.item)
      const curVal = valOf({ ...it, qty: it.qty })
      const prevVal = p && p.qty !== null ? valOf({ ...p, qty: p.qty }) : null

      if (prevVal === null || prevVal === 0) {
        if (curVal >= floor) appeared.push({ item: it.item, curVal, unit: it.unit })
        continue
      }
      const ratio = curVal / prevVal
      const absDiff = Math.abs(curVal - prevVal)
      if (absDiff < floor) continue
      const row = { item: it.item, curVal, prevVal, ratio, unit: it.unit }
      if (ratio >= th) increases.push(row)
      else if (ratio <= 1 / th) decreases.push(row)
    }

    gone.push(..._goneItems(cur.items, pv.items, valOf, floor))

    increases.sort((a, b) => b.ratio - a.ratio)
    decreases.sort((a, b) => a.ratio - b.ratio)
    appeared.sort((a, b) => b.curVal - a.curVal)
    gone.sort((a, b) => b.prevVal - a.prevVal)
    return { increases, decreases, appeared, gone }
  })

  return { alertMode, effectiveMode, threshold, floorValue, floorQty, diffRows }
}
