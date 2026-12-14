// 品目リストの取込計画の形（buildImportPlan が作る・composables/configImport.ts が当てる）。
// 作るのは utils/itemImport.ts の buildImportPlan で、戻り値はこの型で検査する（REF-001）。
// 表の値は、マージでは今の品目リスト（configTypes.ts の ItemConfig。中の値は確かめない）から写すので unknown にする。
import type { ImportCodeCollision, ImportIssue, ImportSkip, ParsedImport } from './itemImportParse.js'

/** 品目ごとの差分の1項目 */
export interface ImportChange { field: string, before: string, after: string }
/** 別名の衝突（file: ファイル内で取り合う・item: 既存の品目名と同じ・existing: 既存の別名が別の品目を指す） */
export interface AliasConflict { alias: string, from: unknown, to: string, line: number, kind: 'file' | 'item' | 'existing' }

/** 取込の差分（画面のプレビューと結果の件数） */
export interface ImportSummary {
  hiddenChanges: { hide: number, unhide: number }
  added: string[]
  updated: { name: string, changes: ImportChange[] }[]
  unchanged: string[]
  removed: string[]
  truncated: string[]
  skipped: ImportSkip[]
  errors: unknown[]
  unreadable: ImportIssue[]
  columnMismatch: ParsedImport['columnMismatch']
  metaRows: ImportSkip[]
  codeCollisions: ImportCodeCollision[]
  deletedSkipped: string[]
  truncatedNames: ParsedImport['truncatedNames']
  aliasConflicts: AliasConflict[]
  categoryCodeChanges: { category: string, before: unknown, after: unknown }[]
  axisNameChanges: { index: number, before: string, after: string, source: string }[]
  duplicates: number
  rows: number
  total: number
  reorderPointsFromFile: boolean
  reorderPointsCleared: string[]
}

export interface ImportPlan {
  mode: string
  aliasPolicy: string
  order: string[]
  units: Record<string, unknown>
  prices: Record<string, unknown>
  categories: Record<string, unknown>
  codes: Record<string, unknown>
  categoryCodes: Record<string, unknown>
  prevMonths: Record<string, unknown>
  lotSizes: Record<string, unknown>
  reorderPoints: Record<string, unknown>
  dictionary: Record<string, unknown>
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
