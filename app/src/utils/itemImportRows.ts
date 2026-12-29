/**
 * 品目の取込計画（utils/itemImport.ts の buildImportPlan）のうち、ファイルの行から表を組む部分。
 * どれも状態を持たない純粋関数で、渡された表のほかは書き換えない。
 */

import { parsePackSpec } from '../services/packSpec.js'
import type { ImportRow, ParsedImport } from './itemImportParse.js'
import type { ImportSummary } from './importPlan.js'

export type Tags = Record<string, string[]>
/** 差分に出す表の名前 */
export type DiffMap = 'units' | 'prices' | 'categories' | 'codes' | 'prevMonths' | 'lotSizes' | 'reorderPoints'
/** 計画が作る表 */
export type PlanMaps = Record<DiffMap | 'categoryCodes', Record<string, unknown>>

const _halfNum = (v: unknown): string => String(v ?? '').trim().replace(/[０-９．]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))
/** 「50×10」のような規格の書き方か（数だけの欄は規格ではない） */
const _isSpec = (v: unknown): boolean => !!(v !== undefined && String(v).trim() && !/^\d+(\.\d+)?$/.test(_halfNum(v)) && parsePackSpec(v))

/**
 * 表の出発点。マージは既存値から始め、ファイルにある値だけを上書きする（空欄は既存を消さない）。
 * 全入れ替えは空から組み立て直すので、ファイルに無い品目の属性は残らない
 */
export function startMaps(isMerge: boolean, current: Partial<PlanMaps>, hasReorderColumn: boolean): PlanMaps {
  if (isMerge) {
    return {
      units:         { ...current.units },
      prices:        { ...current.prices },
      categories:    { ...current.categories },
      codes:         { ...current.codes },
      categoryCodes: { ...current.categoryCodes },
      prevMonths:    { ...current.prevMonths },
      lotSizes:      { ...current.lotSizes },
      reorderPoints: { ...current.reorderPoints },
    }
  }
  return {
    units: {}, prices: {}, categories: {}, codes: {}, categoryCodes: {},
    prevMonths: {}, lotSizes: {},
    // 発注点列を持たないファイルでは既存の発注点を消さない（非破壊）
    reorderPoints: hasReorderColumn ? {} : { ...current.reorderPoints },
  }
}

/** 発注点（発注点の列を持つファイルだけ） */
function _reorder(row: ImportRow, next: PlanMaps, prevReorder: Record<string, unknown> | null | undefined): void {
  if (row.reorderPointUnreadable) {
    // 読めなかった欄は変えない。この列を持つファイルは発注点を置き直すので、
    // 何もしないと「読めなかった」が「解除」に化ける。
    const prev = prevReorder?.[row.name]
    if (prev !== undefined) next.reorderPoints[row.name] = prev
  }
  else if (row.reorderPoint === null) delete next.reorderPoints[row.name]
  else if (row.reorderPoint !== undefined) next.reorderPoints[row.name] = row.reorderPoint
}

/** 規格から読んだ入数の候補（取り込みの確認画面で人が確かめる・D-050④）。無ければ null */
function _packHint(row: ImportRow): Record<string, unknown> | null {
  const src = [row.spec, row.lotSize].find(_isSpec)
  const p = src !== undefined ? parsePackSpec(src) : null
  return p ? { name: row.name, text: String(src).trim(), ...p } : null
}

/** 1行の値を表へ（書いてある欄だけ） */
function _applyRow(row: ImportRow, next: PlanMaps): void {
  if (row.unit      !== undefined) next.units[row.name]      = row.unit
  if (row.price     !== undefined) next.prices[row.name]     = row.price
  if (row.category  !== undefined) next.categories[row.name] = row.category
  if (row.code      !== undefined) next.codes[row.name]      = row.code
  if (row.prevMonth !== undefined) next.prevMonths[row.name] = row.prevMonth
  // 入数の欄が「50×10」のような規格の書き方なら、数としては入れず候補にする（D-050④）
  if (row.lotSize   !== undefined && !_isSpec(row.lotSize)) next.lotSizes[row.name] = row.lotSize
  if (row.categoryCode !== undefined && row.category) next.categoryCodes[row.category] = row.categoryCode
}

/** ファイルの行を表へ重ねる（next を書き換える）。並び替えの割り当てと入数の候補を返す */
export function applyRows(
  rows: readonly ImportRow[], orderSet: ReadonlySet<string>, next: PlanMaps,
  { hasReorderColumn, prevReorder }: { hasReorderColumn: boolean, prevReorder: Record<string, unknown> | null | undefined },
): { fileTagsA: Tags, fileTagsB: Tags, packHints: unknown[] } {
  const fileTagsA: Tags = {}, fileTagsB: Tags = {}
  const packHints: unknown[] = []
  for (const row of rows) {
    if (!orderSet.has(row.name)) continue      // 上限を超えて入らなかった品目
    _applyRow(row, next)
    const hint = _packHint(row)
    if (hint) packHints.push(hint)
    if (hasReorderColumn) _reorder(row, next, prevReorder)
    if (row.tagsA !== undefined) fileTagsA[row.name] = row.tagsA
    if (row.tagsB !== undefined) fileTagsB[row.name] = row.tagsB
  }
  return { fileTagsA, fileTagsB, packHints }
}

/** 非表示の列があるファイルだけ、非表示を置き直す（○ で非表示・空欄で表示。ファイルに無い品目はそのまま） */
export function hiddenChanges(
  rows: readonly ImportRow[], orderSet: ReadonlySet<string>, hiddenItems: readonly string[] | null | undefined, hasHiddenColumn: boolean | undefined,
): { hide: string[], unhide: string[] } {
  const hiddenNow = new Set(hiddenItems ?? [])
  const hide: string[] = [], unhide: string[] = []
  if (!hasHiddenColumn) return { hide, unhide }
  for (const row of rows) {
    if (!orderSet.has(row.name) || row.hidden === undefined) continue
    if (row.hidden && !hiddenNow.has(row.name)) hide.push(row.name)
    if (!row.hidden && hiddenNow.has(row.name)) unhide.push(row.name)
  }
  return { hide, unhide }
}

/** 分類コードはカテゴリ単位（品目単位の差分に出ないので、別立てで見せる） */
export function categoryCodeChanges(next: Record<string, unknown>, before: Record<string, unknown> | null | undefined): ImportSummary['categoryCodeChanges'] {
  const out: ImportSummary['categoryCodeChanges'] = []
  for (const [category, code] of Object.entries(next)) {
    const was = before?.[category]
    if (was !== code) out.push({ category, before: was ?? null, after: code })
  }
  for (const category of Object.keys(before ?? {})) {
    if (!(category in next)) {
      out.push({ category, before: before?.[category], after: null })   // この表の鍵を回している
    }
  }
  return out
}

/** 軸名が未設定なら、ファイルの列名を軸名に採用する */
export function axisNamesOf(
  current: readonly string[] | null | undefined, axisHeaders: ParsedImport['axisHeaders'] | undefined, axisNameMax: number,
): { axisNames: string[], axisNameChanges: ImportSummary['axisNameChanges'] } {
  const axisNames = [...(Array.isArray(current) ? current : ['', ''])]
  const axisNameChanges: ImportSummary['axisNameChanges'] = []
  for (const i of [0, 1]) {
    const header = axisHeaders?.[i]
    if (header && !axisNames[i]) {
      const adopted = String(header).trim().slice(0, axisNameMax)
      axisNames[i] = adopted
      axisNameChanges.push({ index: i, before: '', after: adopted, source: String(header).trim() })
    }
  }
  return { axisNames, axisNameChanges }
}

/** 解析で残した一覧（読めなかった欄・列数の合わない行・品目でない行・同名別コード・切った名前） */
export function parsedLists(parsed: ParsedImport) {
  return {
    errors:         parsed.errors ?? [],
    // 読めなくてその欄だけ触らなかったもの／列数が合わなかった行。
    // どちらも行は入っている。件数を出さないと「黙って」に戻る。
    unreadable:     parsed.unreadable ?? [],
    columnMismatch: parsed.columnMismatch ?? [],
    // 品目に見えないので外した行。件数だけでなく理由も渡す（戻す判断ができるように）
    metaRows:       parsed.metaRows ?? [],
    // 同名・別コード。「重複」に混ぜると、別商品が消えたことに気づけない
    codeCollisions: parsed.codeCollisions ?? [],
    truncatedNames: parsed.truncatedNames ?? [],
  }
}
