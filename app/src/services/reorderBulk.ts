// 発注点のモード（品目・在庫・User決定 2026-12-03・モック https://claude.ai/artifact/ERVVWA7oyY5iDQEtbYrzrT）。純粋関数。
// - テンキーの候補: 使う量の3日分・1週分（使う量が分かる品目だけ）、1ケース（ケース入数があれば）
// - まとめて: 同じ数 か 使う量の◯日分。対象は まだ決めていない品目だけ（既定）か すべて。入れる前に変化を並べて見せる

const _up = (n: number): number => Math.max(1, Math.ceil(n - 1e-9))

export interface ReorderChoice { label: string, value: number }
export interface ReorderPlanRow { item: string, from: number | null, to: number | null, why?: string }
export interface ReorderPlanOpt {
  current?: Record<string, number | null | undefined>, how?: 'same' | 'days', value?: number | string | null, days?: number,
  dailyOf?: (item: string) => number | null, onlyUnset?: boolean,
}

/** テンキーの候補 [{ label, value }] */
export function reorderChoices(daily: number, caseSize = 0): ReorderChoice[] {
  const out: ReorderChoice[] = []
  if (daily > 0) {
    out.push({ label: '3日分', value: _up(daily * 3) })
    out.push({ label: '1週分', value: _up(daily * 7) })
  }
  if (caseSize > 1) out.push({ label: '1ケース', value: caseSize })
  return out
}

/**
 * まとめて入れる計画。to が null の行は変えない（理由は why）
 * @param {string[]} items
 * @param {{ current?: object, how: 'same'|'days', value?: number, days?: number, dailyOf?: (item)=>number|null, onlyUnset?: boolean }} opt
 * @returns {Array<{ item: string, from: number|null, to: number|null, why?: string }>}
 */
export function bulkReorderPlan(items: readonly string[], { current = {}, how = 'same', value = 0, days = 3, dailyOf = () => null, onlyUnset = true }: ReorderPlanOpt = {}): ReorderPlanRow[] {
  return items.map((item): ReorderPlanRow => {
    const from = current[item] ?? null
    if (onlyUnset && from != null) return { item, from, to: null, why: 'set' }
    let to: number | null = null
    if (how === 'same') to = Number(value) >= 0 && value !== '' && value != null ? Number(value) : null
    else { const d = dailyOf(item); to = d != null && d > 0 && days > 0 ? _up(d * days) : null }
    if (to == null) return { item, from, to: null, why: how === 'days' ? 'noUse' : 'noValue' }
    if (to === from) return { item, from, to: null, why: 'same' }
    return { item, from, to }
  })
}
