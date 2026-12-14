// 品目リストの取込計画の形（buildImportPlan が作る・composables/configImport.ts が当てる）。
// utils/itemImport.js は JS のままなので、ここに書いた形を JSDoc で buildImportPlan の戻り値に付けている（REF-001）。
// itemImport を TS にするときは、この型を buildImportPlan の戻り値として検査する。

/** 取込の差分（画面のプレビューと結果の件数） */
export interface ImportSummary {
  added: string[]
  updated: { name: string, changes: unknown[] }[]
  unchanged: string[]
  removed: string[]
  truncated: string[]
  skipped: unknown[]
  duplicates: number
  unreadable?: unknown[]
  metaRows?: unknown[]
  codeCollisions?: unknown[]
  [field: string]: unknown
}

export interface ImportPlan {
  mode: string
  aliasPolicy: string
  order: string[]
  units: Record<string, string>
  prices: Record<string, number>
  categories: Record<string, string>
  codes: Record<string, string>
  categoryCodes: Record<string, number>
  prevMonths: Record<string, string>
  lotSizes: Record<string, string>
  reorderPoints: Record<string, number>
  dictionary: Record<string, string>
  tagsA: Record<string, string[]>
  tagsB: Record<string, string[]>
  axisNames: string[]
  /** 振り分けを記憶から戻した品目の数 */
  restoredTags: number
  manualItems: string[]
  hasReorderColumn: boolean
  hide: string[]
  unhide: string[]
  packHints: unknown[]
  summary: ImportSummary
}
