// 適正在庫の推定器（estimator）。交換可能なインターフェース:
//   { id, estimate(samples:number[]) => number|null }
// 将来は trimmed / weighted / ai などを同じ形で差し替える。

export function median(values: readonly unknown[] | null | undefined): number | null {
  const nums = (values || []).filter((v): v is number => Number.isFinite(v)).slice().sort((a, b) => a - b)
  const n = nums.length
  if (n === 0) return null
  const at = (i: number): number => nums[i] ?? NaN   // n > 0 なので範囲の中
  const mid = n >> 1
  return n % 2 ? at(mid) : (at(mid - 1) + at(mid)) / 2
}

export const medianEstimator = {
  id: 'median',
  estimate: median,
}
