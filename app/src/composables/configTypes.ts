// 品目リスト（useConfig の config）の形（REF-001）。
// 読み込み（端末に保存した設定・同期で届いた設定）は useConfig の _assignConfigData が形だけ揃える（configShape.ts）。
// 古いデータの値を落とさないため、表の中の値は確かめない（User 2026-12-14 案 A）。その表の値はここでも unknown にする。
import type { AxisConfig } from './configAxis.js'

/** 包装（D-050）: ケースと1個の間の単位・ケースの名前・＋−の増え方 */
export interface ItemPack {
  inner?: { name: string, size: number }
  caseName?: string
  step?: 'case' | 'inner' | 'unit'
}

/** 手で足した品目の印（棚卸・発注の最中ならそのセッション ID） */
export interface ItemAdded {
  at: string
  session?: string
}

/** 非表示の候補（D-067） */
export interface HideCandidate {
  by: string
  at: string
}

/** 直近の取込で品目にならなかった行 */
export interface ImportExcluded {
  at?: unknown
  total?: unknown
  rows: unknown[]
  [k: string]: unknown
}

export interface ItemConfig extends AxisConfig {
  units: Record<string, unknown>
  prices: Record<string, unknown>
  codes: Record<string, unknown>
  prevMonths: Record<string, unknown>
  /** ケース入数（在庫の単位で）。文字で持つ */
  lotSizes: Record<string, unknown>
  packs: Record<string, unknown>
  reorderPoints: Record<string, unknown>
  replenishTargets: Record<string, unknown>
  /** 品目 → 画像の参照 '<店舗コード>/<id>' */
  images: Record<string, unknown>
  /** 呼び名 → 品目 */
  dictionary: Record<string, unknown>
  isCustom: boolean
  /** 書くだけで読まない。端末に保存した値は確かめない */
  savedAt: unknown
  manualItems: string[]
  /** 統合で消した品目の ID → 残した品目の ID */
  itemAliases: Record<string, unknown>
  notDuplicates: string[]
  /** 品目名 → 変わらない ID */
  itemIds: Record<string, string>
  /** 中は確かめない（オブジェクトであることだけ） */
  itemAdded: Record<string, Record<string, unknown>>
  deletedItems: string[]
  hiddenItems: string[]
  hiddenAuto: string[]
  hiddenAt: Record<string, unknown>
  hideCandidates: Record<string, unknown>
  orderSchedules: unknown[]
  orderAssumptions: unknown
  importExcluded: ImportExcluded | null
}
