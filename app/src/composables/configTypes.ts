// 品目リスト（useConfig の config）の形（REF-001）。
// 書く側（useConfig・configAxis・configItemEdit・取込）が入れる値の形を書く。
// 読み込み（localStorage・同期で届いた設定）は useConfig の _assignConfigData が受けるが、まだ全部の項目は確かめていない。
// useConfig が TS になるときに、読み込みで絞る（外からの入力は unknown で受ける決まり）。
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
  at?: string
  total?: number
  rows: { name?: string, reason?: string }[]
}

export interface ItemConfig extends AxisConfig {
  units: Record<string, string>
  prices: Record<string, number>
  codes: Record<string, string>
  prevMonths: Record<string, string>
  /** ケース入数（在庫の単位で）。文字で持つ */
  lotSizes: Record<string, string>
  packs: Record<string, ItemPack>
  reorderPoints: Record<string, number>
  replenishTargets: Record<string, number>
  /** 品目 → 画像の参照 '<店舗コード>/<id>' */
  images: Record<string, string>
  /** 呼び名 → 品目 */
  dictionary: Record<string, string>
  isCustom: boolean
  savedAt: string | null
  manualItems: string[]
  /** 統合で消した品目の ID → 残した品目の ID */
  itemAliases: Record<string, string>
  notDuplicates: string[]
  /** 品目名 → 変わらない ID */
  itemIds: Record<string, string>
  itemAdded: Record<string, ItemAdded>
  deletedItems: string[]
  hiddenItems: string[]
  hiddenAuto: string[]
  hiddenAt: Record<string, string>
  hideCandidates: Record<string, HideCandidate>
  orderSchedules: unknown[]
  orderAssumptions: unknown
  importExcluded: ImportExcluded | null
}
