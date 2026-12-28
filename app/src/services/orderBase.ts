// 品目の発注基準（発注点・補充目標）を1か所で決める。純関数・副作用なし。
//
// 手動の発注点があればそれが全て。無い品目は、店舗が仮定を保存しているときに限り
// 目安（消費推定 → 在庫の最小値 → 仮）をその場で使う。目安は保存しないので、
// 実績が貯まれば仮は自然に消え、人が入れた値は上書きされない。
// 仮定が未設定の店は従来どおり（手動の発注点だけ）。

import { avgDailyConsumption } from './impliedConsumption.js'
import { suggestReorderPoint } from './reorderSuggestion.js'
import { assumedBase } from './assumedOrderBase.js'
import { replenishTarget, targetBasisLabel } from './replenishTarget.js'
import type { ReorderInputs, ReorderSuggestion } from './reorderSuggestion.js'
import type { ReplenishTarget } from './replenishTarget.js'
import { isRecord } from '../composables/configShape.js'

export interface ManualReorder { value: number; source: 'manual'; basis: string }
export interface OrderBase {
  reorder: ReorderSuggestion | ManualReorder | null
  target: (ReplenishTarget & { basis: string }) | null
}

const _at = (table: unknown, key: string): unknown => (isRecord(table) ? table[key] : undefined)

function _manual(v: unknown): number | null {
  if (v == null || v === '') return null
  const n = Number(v)
  return Number.isFinite(n) && n >= 0 ? n : null
}

/** 発注点: 手動の値、無ければ仮の値からの推定（仮の値も無ければ null） */
function _reorderOf(item: string, man: number | null, inputs: NonNullable<Parameters<typeof suggestReorderPoint>[1]>): OrderBase['reorder'] {
  if (man != null) return { value: man, source: 'manual', basis: '手動で設定した発注点' }
  return inputs.assumptions ? suggestReorderPoint(item, inputs) : null
}

/** 補充目標に、どう決めたかの言葉を添える */
function _withBasis(t: ReturnType<typeof replenishTarget>, basis: Parameters<typeof targetBasisLabel>[1]): OrderBase['target'] {
  return t ? { ...t, basis: targetBasisLabel(t, basis) } : null
}

/** 品目の発注点と補充目標（どちらも出せなければ null） */
export function orderBaseFor(item: string, {
  reorderPoints = {}, replenishTargets = {}, assumptions = null, category = '',
  snapshots = [], orders = [], movements = [], orderDays = [], horizonDays = 7, parLevel = null,
}: ReorderInputs & { reorderPoints?: unknown; replenishTargets?: unknown; parLevel?: unknown } = {}): OrderBase {
  const reorder = _reorderOf(item, _manual(_at(reorderPoints, item)), { snapshots, orders, movements, orderDays, horizonDays, assumptions, category })

  const dailyConsumption = avgDailyConsumption(item, { windowDays: 30, snapshots, orders, movements, orderDays })
  const a = reorder?.source === 'assumed' ? assumedBase(item, { snapshots, orders, assumptions, category, intervalDays: horizonDays }) : null
  const reorderPoint = reorder?.value ?? null
  const t = replenishTarget({
    manual: _at(replenishTargets, item) ?? null,
    parLevel, reorderPoint, dailyConsumption, horizonDays,
    assumedTarget: a?.target ?? null,
  })
  return { reorder, target: _withBasis(t, { reorderPoint, dailyConsumption, horizonDays, assumedBasis: a?.targetBasis }) }
}
