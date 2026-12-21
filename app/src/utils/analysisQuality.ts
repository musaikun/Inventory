// 分析の精度ガード
// - null（未入力）と 0（在庫ゼロ）を厳格に区別する
// - 単位変更・異常な増減を検知（消さずにフラグ）

export interface QtyItem { item?: unknown; qty?: unknown; unit?: unknown }

export type SafeDelta =
  | { comparable: false }
  | { comparable: true; delta: number; direction: 'increase' | 'decrease' | 'flat'; unitChanged: boolean }

export type Anomaly =
  | { item: unknown; type: 'unit_changed'; prevUnit: unknown; curUnit: unknown }
  | { item: unknown; type: 'unexpected_increase'; prev: unknown; cur: unknown; delta: number }
  | { item: unknown; type: 'extreme_ratio'; prev: unknown; cur: unknown; ratio: number }

interface SnapLike { items?: readonly QtyItem[] | null }

/** 未入力(null/undefined)でなく、実数が入っているか */
export function isEntered(item: QtyItem | null | undefined): item is QtyItem {
  return !!item && item.qty !== null && item.qty !== undefined && !Number.isNaN(item.qty)
}

/**
 * 2時点の差分を安全に計算。未入力があれば比較不能として除外。
 */
export function safeDelta(curItem: QtyItem | null | undefined, prevItem: QtyItem | null | undefined): SafeDelta {
  if (!isEntered(curItem) || !isEntered(prevItem)) return { comparable: false }
  const delta = Number(curItem.qty) - Number(prevItem.qty)
  return {
    comparable:  true,
    delta,
    direction:   delta > 0 ? 'increase' : delta < 0 ? 'decrease' : 'flat',
    unitChanged: (curItem.unit || '') !== (prevItem.unit || ''),
  }
}

/**
 * 前回→今回の異常検知（データ掃除＋盗難/廃棄/誤カウント発見）。
 * cur は今回・prev は前回のスナップショット（{ items:[{item,qty,unit,...}] }。無ければ null）
 */
export function detectAnomalies(
  cur: SnapLike | null | undefined,
  prev: SnapLike | null | undefined,
  opts: { ratioThreshold?: number; deliveryExpected?: boolean } = {},
): Anomaly[] {
  const ratioThreshold  = opts.ratioThreshold ?? 10
  const deliveryExpected = !!opts.deliveryExpected
  const prevMap = new Map<unknown, QtyItem>()
  for (const it of prev?.items || []) prevMap.set(it.item, it)

  const flags: Anomaly[] = []
  for (const it of cur?.items || []) {
    const p = prevMap.get(it.item)
    const d = safeDelta(it, p)
    if (!d.comparable || !p) continue

    if (d.unitChanged) {
      flags.push({ item: it.item, type: 'unit_changed', prevUnit: p.unit || '', curUnit: it.unit || '' })
    }
    // 納品が無い前提なのに在庫が増えた → 物理的に不自然
    if (!deliveryExpected && d.direction === 'increase') {
      flags.push({ item: it.item, type: 'unexpected_increase', prev: p.qty, cur: it.qty, delta: d.delta })
    }
    // 桁違いの増減（誤入力の典型）
    if (Number(p.qty) > 0 && Number(it.qty) > 0) {
      const ratio = Number(it.qty) / Number(p.qty)
      if (ratio >= ratioThreshold || ratio <= 1 / ratioThreshold) {
        flags.push({ item: it.item, type: 'extreme_ratio', prev: p.qty, cur: it.qty, ratio: Math.round(ratio * 10) / 10 })
      }
    }
  }
  return flags
}
