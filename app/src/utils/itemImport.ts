/**
 * 品目マスタ取込のロジック（状態を持たない純粋関数）。
 *
 * 取込は「解析 → 計画 → 適用」の3段に分かれる。
 *   parse*  … ファイルを行の中間表現へ。取り込めない行は行番号・列・理由を残す
 *   buildImportPlan … 現在の品目マスタ＋解析結果から「取込後の状態」と「差分」を組み立てる
 *   （適用は composables/configImport.ts。ここでは何も書き換えない）
 *
 * 計画が状態を書き換えないので、取込前プレビューと実際の取込で必ず同じ結果になる。
 * プレビューで作った計画をそのまま適用する（同じ入力から2回組み立て直さない）。
 *
 * CSV の字句解析と数値の読み方は utils/csvParse.ts に一本化してある。
 */

import { parseCSVLine as _parseCSVLine } from './csvParse.js'
import { parsePackSpec } from '../services/packSpec.js'
import { noValidRowsError } from './itemImportParse.js'
import type { ImportRow, ParsedImport } from './itemImportParse.js'
import type { AliasConflict, ImportChange, ImportPlan, ImportSummary } from './importPlan.js'
// 解析（parse*）は itemImportParse.ts（REF-001）。画面・useConfig は今までどおりここから読む
export {
  ITEM_NAME_MAX, IMPORT_ERROR_NO_HEADER, IMPORT_ERROR_NO_VALID_ROWS,
  SKIP_NO_NAME, SKIP_DUPLICATE, SKIP_SAME_NAME_OTHER_CODE,
  looksLikeHeaderRow, parseItemCSV, OWN_ITEM_HEADERS, ownItemMapping, parseMappedCSV,
} from './itemImportParse.js'
const _halfNum = (v: unknown): string => String(v ?? '').trim().replace(/[０-９．]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))

export const IMPORT_MODE_MERGE   = 'merge'    // 追加・更新（既定）。ファイルに無い既存品目は残す
export const IMPORT_MODE_REPLACE = 'replace'  // 全入れ替え。ファイルに無い既存品目は削除する

// エイリアス衝突の解決方法。既定は「既存を守る」＝黙って奪わない。
export const ALIAS_KEEP_EXISTING = 'keep'      // 既存品目のエイリアスをそのまま残す
export const ALIAS_TAKEOVER      = 'takeover'  // ファイルの指定を優先して付け替える

type Tags = Record<string, string[]>
/** 差分に出す表の名前 */
type DiffMap = 'units' | 'prices' | 'categories' | 'codes' | 'prevMonths' | 'lotSizes' | 'reorderPoints'
/** 計画が作る表 */
type PlanMaps = Record<DiffMap | 'categoryCodes', Record<string, unknown>>

/** 計画が読む今の品目リスト（useConfig の config と同じ形。表の中の値は確かめない） */
export interface ImportCurrent extends Partial<PlanMaps> {
  order?: readonly string[] | null
  deletedItems?: readonly string[] | null
  dictionary?: Record<string, unknown> | null
  tagsA?: Tags
  tagsB?: Tags
  tagsArchiveA?: Tags
  tagsArchiveB?: Tags
  hiddenItems?: readonly string[] | null
  axisNames?: readonly string[] | null
  manualItems?: readonly string[] | null
}

// 差分表示の対象フィールド（label は画面表示、map は config のマップ名）
export const DIFF_FIELDS: readonly { key: string, label: string, map: DiffMap }[] = [
  { key: 'unit',         label: '単位',       map: 'units' },
  { key: 'price',        label: '単価',       map: 'prices' },
  { key: 'category',     label: '分類',   map: 'categories' },
  { key: 'code',         label: '商品コード', map: 'codes' },
  { key: 'prevMonth',    label: '前月実績',   map: 'prevMonths' },
  { key: 'lotSize',      label: '入数',       map: 'lotSizes' },
  { key: 'reorderPoint', label: '発注点',     map: 'reorderPoints' },
]

/** 1行だけをセルへ分解する（csvParse の再公開。既存の呼び出し元との互換のため残す） */
export const parseCSVLine = _parseCSVLine

// ── 割り当て（並び替え軸）の復元 ──────────────────────────────────────────────
// 優先度: ファイルの軸列 > 現在の割り当て > アーカイブ。返すだけで書き換えない。
/** ファイル > 今 > アーカイブの順で1つ選んで out へ入れる（配列は写す）。アーカイブから戻したら true */
function _pickTag(out: Tags, nm: string, file: Tags[string] | undefined, live: Tags[string] | undefined, archived: Tags[string] | undefined): boolean {
  const v = file !== undefined ? file : live !== undefined ? live : archived
  if (v !== undefined) out[nm] = Array.isArray(v) ? [...v] : v
  return file === undefined && live === undefined && archived !== undefined
}

function _planAssignments(order: readonly string[], current: ImportCurrent, fileTagsA: Tags, fileTagsB: Tags): { tagsA: Tags, tagsB: Tags, restoredTags: number } {
  const a: Tags = {}, b: Tags = {}
  const restored = new Set<string>()
  for (const nm of order) {
    const ra = _pickTag(a, nm, fileTagsA?.[nm], current.tagsA?.[nm], current.tagsArchiveA?.[nm])
    const rb = _pickTag(b, nm, fileTagsB?.[nm], current.tagsB?.[nm], current.tagsArchiveB?.[nm])
    if (ra || rb) restored.add(nm)
  }
  return { tagsA: a, tagsB: b, restoredTags: restored.size }
}

// ── 差分 ──────────────────────────────────────────────────────────────────────
// dictionary は「別名 → 品目名」なので、品目名から別名を引く索引を1回だけ作る。
function _aliasIndex(dictionary: Record<string, unknown> | null | undefined): Map<unknown, string[]> {
  const idx = new Map<unknown, string[]>()
  for (const [alias, target] of Object.entries(dictionary ?? {})) {
    if (!idx.has(target)) idx.set(target, [])
    idx.get(target)!.push(alias)   // 上で入れた
  }
  for (const list of idx.values()) list.sort()
  return idx
}

function _fmt(v: unknown): string {
  if (v === undefined || v === null || v === '') return ''
  if (Array.isArray(v)) return v.join('・')
  return String(v)
}

const TAG_FIELDS: readonly ['tagsA' | 'tagsB', string][] = [['tagsA', '並び替え①'], ['tagsB', '並び替え②']]

function _diffItem(
  name: string, current: ImportCurrent, next: PlanMaps & { tagsA: Tags, tagsB: Tags },
  beforeAliases: Map<unknown, string[]>, afterAliases: Map<unknown, string[]>,
): ImportChange[] {
  const changes: ImportChange[] = []
  for (const f of DIFF_FIELDS) {
    const before = _fmt(current[f.map]?.[name])
    const after  = _fmt(next[f.map]?.[name])
    if (before !== after) changes.push({ field: f.label, before, after })
  }
  const ba = (beforeAliases.get(name) ?? []).join(',')
  const aa = (afterAliases.get(name)  ?? []).join(',')
  if (ba !== aa) changes.push({ field: 'エイリアス', before: ba, after: aa })
  for (const [key, label] of TAG_FIELDS) {
    const before = _fmt(current[key]?.[name])
    const after  = _fmt(next[key]?.[name])
    if (before !== after) changes.push({ field: label, before, after })
  }
  return changes
}

/**
 * エイリアスの割り当てを決める。
 *
 * 既存の別名が別の品目を指している場合、取込側が黙って奪うと「別名で検索したら
 * 知らない品目が出る」状態になる。既定（ALIAS_KEEP_EXISTING）では奪わず、
 * 衝突として返して画面に出す。ALIAS_TAKEOVER が明示されたときだけ付け替える。
 *
 * 品目名そのものと同じ別名（既存品目を隠してしまう）も衝突として扱う。
 *
 * 現在、取込は別名を1件も持ち込まない（parseItemCSV が読まない）ため、この関数は
 * 既存の別名をそのまま次の状態へ引き継ぐだけになる。衝突解決の規則は、別名の取込を
 * 復活させるときのために残してある。
 *
 * 衝突は3種で、**どちらの選択でも「画面の文言どおり」の結果**にする。
 *   existing … 既存の別名が別品目を指す。keep=既存を維持 / takeover=ファイルへ付け替え
 *   item     … 別名が既存の品目名と同じ。keep=品目を隠さない / takeover=ファイルへ付け替え
 *   file     … ファイル内で2品目が同じ別名を取り合う。
 *              keep=ファイルの**先頭行**を維持 / takeover=**あとの行**へ付け替える
 *              （「ファイルの指定を優先する」を選んだのに先頭行だけが残ると、
 *                画面の説明と結果がずれるため、ファイル内衝突も同じ規則で動かす）
 */
function _planAliases({ rows, orderSet, baseDictionary, removedSet, policy }: {
  rows: readonly ImportRow[], orderSet: ReadonlySet<string>, baseDictionary: Record<string, unknown>,
  removedSet: ReadonlySet<unknown>, policy: string,
}): { dictionary: Record<string, unknown>, aliasConflicts: AliasConflict[] } {
  const dictionary = { ...baseDictionary }
  const conflicts: AliasConflict[] = []
  const claimed    = new Map<string, string>()   // alias -> 今回のファイルで採用済みの品目
  const takeover   = policy === ALIAS_TAKEOVER

  for (const row of rows) {
    if (!orderSet.has(row.name)) continue
    for (const alias of row.aliases) {
      const currentOwner = baseDictionary[alias]
      const fileOwner    = claimed.get(alias)

      // 同じ別名をファイル内の2品目が取り合っている
      if (fileOwner && fileOwner !== row.name) {
        conflicts.push({ alias, from: fileOwner, to: row.name, line: row.line, kind: 'file' })
        if (!takeover) continue
      } else if (orderSet.has(alias) && alias !== row.name) {
        // 既存品目の名前を別名にすると、その品目が検索から隠れる
        conflicts.push({ alias, from: alias, to: row.name, line: row.line, kind: 'item' })
        if (!takeover) continue
      } else if (currentOwner && currentOwner !== row.name && !removedSet.has(currentOwner)) {
        // 既存の別名が別の品目を指している
        conflicts.push({ alias, from: currentOwner, to: row.name, line: row.line, kind: 'existing' })
        if (!takeover) continue
      }

      dictionary[alias] = row.name
      claimed.set(alias, row.name)
    }
  }

  return { dictionary, aliasConflicts: conflicts }
}

/**
 * 解析結果と現在の品目マスタから「取込後の状態」と「差分」を組み立てる。
 * current は useConfig の config と同じ形（この関数は current を書き換えない）。
 *
 * @param {object}  parsed   parseItemCSV / parseMappedCSV の返り値
 * @param {object}  current  現在の品目マスタ
 * @param {object}  opts     { mode, itemLimit, axisNameMax, aliasPolicy }
 * @returns {object} 適用に必要な全マップ＋summary（件数と差分）
 */
function _mergeOrder(existingOrder: readonly string[], incoming: readonly string[], acceptedNew: ReadonlySet<string>): string[] {
  const existingSet = new Set(existingOrder)
  const file = [...new Set(incoming)].filter(n => existingSet.has(n) || acceptedNew.has(n))
  const fileExisting = file.filter(n => existingSet.has(n))
  const fileExistingSet = new Set(fileExisting)
  // 1. 既存品目の並べ直し
  let k = 0
  // fileExisting は既存の並びにある品目だけなので、k はその数を超えない
  const out = existingOrder.map(n => fileExistingSet.has(n) ? fileExisting[k++]! : n)
  // 2. 新しい品目を差し込む
  for (const [i, n] of file.entries()) {
    if (!acceptedNew.has(n)) continue
    if (i > 0) { out.splice(out.indexOf(file[i - 1]!) + 1, 0, n); continue }
    const next = file.find(x => existingSet.has(x))
    if (next) out.splice(out.indexOf(next), 0, n)
    else out.push(n)
  }
  return out
}
/** 計画の選び方 */
export interface ImportPlanOpts {
  mode?: string
  itemLimit?: number
  axisNameMax?: number
  aliasPolicy?: string
  restoreDeleted?: boolean
}

/** 取込計画（形は importPlan.ts） */
export function buildImportPlan(parsed: ParsedImport, current: ImportCurrent, opts: ImportPlanOpts = {}): ImportPlan {
  const {
    mode        = IMPORT_MODE_MERGE,
    itemLimit   = Infinity,     // Free プランの品目上限（Pro は Infinity）
    axisNameMax = 10,
    aliasPolicy = ALIAS_KEEP_EXISTING,
    // 前に削除した品目（config.deletedItems）を入れ直すか。既定は入れない（User決定 2026-10-07）。
    // 削除は取込元ファイルとは別に決めたことなので、黙って復活させない。プレビューで選び直せる
    restoreDeleted = false,
  } = opts

  const isMerge = mode !== IMPORT_MODE_REPLACE
  const rows    = parsed.rows
  if (!rows.length) throw noValidRowsError(parsed)

  const existingOrder = Array.isArray(current.order) ? [...current.order] : []
  const existingSet   = new Set(existingOrder)

  // 追加候補。マージでは既存に無い品目だけが「追加」になる。
  const deletedSet = new Set(Array.isArray(current.deletedItems) ? current.deletedItems : [])
  const deletedSkipped = restoreDeleted ? [] : rows.map(r => r.name).filter(n => deletedSet.has(n) && !existingSet.has(n))
  const skipSet = new Set(deletedSkipped)
  const incoming = rows.map(r => r.name).filter(n => !skipSet.has(n))
  const newNames = isMerge ? incoming.filter(n => !existingSet.has(n)) : incoming

  // Free 上限。マージでは既存品目を絶対に削らず、入り切らない分だけを truncated として返す。
  const room = Number.isFinite(itemLimit)
    ? Math.max(0, itemLimit - (isMerge ? existingOrder.length : 0))
    : Infinity
  const acceptedNew   = newNames.length > room ? newNames.slice(0, room) : newNames
  const truncated     = newNames.length > room ? newNames.slice(room)    : []

  // 並びは**ファイルの並びを再現する**（User指示 2026-10-02）。以前はマージで既存品目の位置を
  // 動かさず、最初に別の順で入った品目リストの並び（逆順など）がそのまま残っていた。
  //   1. ファイルにある既存品目は、いま居る位置の集合の中でファイルの順に並べ直す
  //   2. 新しい品目は、ファイルで直前にある品目のすぐ後ろへ（先頭なら次の既存品目の前、無ければ末尾）
  //   3. ファイルに無い既存品目は動かさない
  const order = isMerge ? _mergeOrder(existingOrder, incoming, new Set(acceptedNew)) : acceptedNew
  const orderSet = new Set(order)
  const removed  = isMerge ? [] : existingOrder.filter(n => !orderSet.has(n))

  // マージは既存値から始め、ファイルにある値だけを上書きする（空欄は既存を消さない）。
  // 全入れ替えは空から組み立て直すので、ファイルに無い品目の属性は残らない。
  const next: PlanMaps = isMerge
    ? {
        units:         { ...current.units },
        prices:        { ...current.prices },
        categories:    { ...current.categories },
        codes:         { ...current.codes },
        categoryCodes: { ...current.categoryCodes },
        prevMonths:    { ...current.prevMonths },
        lotSizes:      { ...current.lotSizes },
        reorderPoints: { ...current.reorderPoints },
      }
    : {
        units: {}, prices: {}, categories: {}, codes: {}, categoryCodes: {},
        prevMonths: {}, lotSizes: {},
        // 発注点列を持たないファイルでは既存の発注点を消さない（非破壊）
        reorderPoints: parsed.hasReorderColumn ? {} : { ...current.reorderPoints },
      }

  // 全入れ替えでも、消える品目を指していた別名は落とす。残す別名を土台にして衝突を判定する。
  const baseDictionary = isMerge
    ? { ...current.dictionary }
    : Object.fromEntries(
        // 並びは文字だけなので、文字でない指し先は Set.has と同じく残らない
        Object.entries(current.dictionary ?? {}).filter(([, target]) => typeof target === 'string' && orderSet.has(target)),
      )

  const fileTagsA: Tags = {}, fileTagsB: Tags = {}
  const packHints: unknown[] = []   // 規格から読んだ入数の候補（取り込みの確認画面で人が確かめる・D-050④）
  const categoryCodeChanges: ImportSummary['categoryCodeChanges'] = []
  for (const row of rows) {
    if (!orderSet.has(row.name)) continue      // 上限を超えて入らなかった品目
    if (row.unit      !== undefined) next.units[row.name]      = row.unit
    if (row.price     !== undefined) next.prices[row.name]     = row.price
    if (row.category  !== undefined) next.categories[row.name] = row.category
    if (row.code      !== undefined) next.codes[row.name]      = row.code
    if (row.prevMonth !== undefined) next.prevMonths[row.name] = row.prevMonth
    // 入数の欄が「50×10」のような規格の書き方なら、数としては入れず候補にする（D-050④）
    if (row.lotSize   !== undefined && !(String(row.lotSize).trim() && !/^\d+(\.\d+)?$/.test(_halfNum(row.lotSize)) && parsePackSpec(row.lotSize))) next.lotSizes[row.name] = row.lotSize
    {
      const src = [row.spec, row.lotSize].find(v => v !== undefined && String(v).trim() && !/^\d+(\.\d+)?$/.test(_halfNum(v)) && parsePackSpec(v))
      const p = src !== undefined ? parsePackSpec(src) : null
      if (p) packHints.push({ name: row.name, text: String(src).trim(), ...p })
    }
    if (row.categoryCode !== undefined && row.category) next.categoryCodes[row.category] = row.categoryCode
    if (parsed.hasReorderColumn) {
      if (row.reorderPointUnreadable) {
        // 読めなかった欄は変えない。この列を持つファイルは発注点を置き直すので、
        // 何もしないと「読めなかった」が「解除」に化ける。
        const prev = current.reorderPoints?.[row.name]
        if (prev !== undefined) next.reorderPoints[row.name] = prev
      }
      else if (row.reorderPoint === null) delete next.reorderPoints[row.name]
      else if (row.reorderPoint !== undefined) next.reorderPoints[row.name] = row.reorderPoint
    }
    if (row.tagsA !== undefined) fileTagsA[row.name] = row.tagsA
    if (row.tagsB !== undefined) fileTagsB[row.name] = row.tagsB
  }

  // 非表示の列があるファイルだけ、非表示を置き直す（○ で非表示・空欄で表示。ファイルに無い品目はそのまま）
  const hiddenNow = new Set(current.hiddenItems ?? [])
  const hide: string[] = [], unhide: string[] = []
  if (parsed.hasHiddenColumn) {
    for (const row of rows) {
      if (!orderSet.has(row.name) || row.hidden === undefined) continue
      if (row.hidden && !hiddenNow.has(row.name)) hide.push(row.name)
      if (!row.hidden && hiddenNow.has(row.name)) unhide.push(row.name)
    }
  }

  // 分類コードはカテゴリ単位（品目単位の差分に出ないので、別立てで見せる）
  for (const [category, code] of Object.entries(next.categoryCodes)) {
    const before = current.categoryCodes?.[category]
    if (before !== code) categoryCodeChanges.push({ category, before: before ?? null, after: code })
  }
  for (const category of Object.keys(current.categoryCodes ?? {})) {
    if (!(category in next.categoryCodes)) {
      categoryCodeChanges.push({ category, before: current.categoryCodes?.[category], after: null })   // この表の鍵を回している
    }
  }

  const { dictionary, aliasConflicts } = _planAliases({
    rows, orderSet, baseDictionary, removedSet: new Set(removed), policy: aliasPolicy,
  })
  const { tagsA, tagsB, restoredTags } = _planAssignments(order, current, fileTagsA, fileTagsB)
  // 今までどおり next に足す（差分も返す計画も同じ表を見る。項目の並びは units … reorderPoints, dictionary, tagsA, tagsB）
  const planned = Object.assign(next, { dictionary, tagsA, tagsB })

  // 軸名が未設定なら、ファイルの列名を軸名に採用する
  const axisNames = [...(Array.isArray(current.axisNames) ? current.axisNames : ['', ''])]
  const axisNameChanges: ImportSummary['axisNameChanges'] = []
  for (const i of [0, 1]) {
    const header = parsed.axisHeaders?.[i]
    if (header && !axisNames[i]) {
      const adopted = String(header).trim().slice(0, axisNameMax)
      axisNames[i] = adopted
      axisNameChanges.push({ index: i, before: '', after: adopted, source: String(header).trim() })
    }
  }

  // 差分。全入れ替えでも「取込後の値 vs 現在の値」で判定するので、
  // 値が消える品目も「更新」として現れる。
  const beforeAliases = _aliasIndex(current.dictionary)
  const afterAliases  = _aliasIndex(planned.dictionary)
  const added: string[] = [], updated: ImportSummary['updated'] = [], unchanged: string[] = []
  for (const row of rows) {
    if (!orderSet.has(row.name)) continue
    if (!existingSet.has(row.name)) { added.push(row.name); continue }
    const changes = _diffItem(row.name, current, planned, beforeAliases, afterAliases)
    if (changes.length) updated.push({ name: row.name, changes })
    else unchanged.push(row.name)
  }

  return {
    mode: isMerge ? IMPORT_MODE_MERGE : IMPORT_MODE_REPLACE,
    aliasPolicy,
    order,
    ...planned,
    axisNames,
    restoredTags,
    manualItems: (current.manualItems ?? []).filter(n => orderSet.has(n)),
    hasReorderColumn: parsed.hasReorderColumn,
    hide, unhide,
    packHints,
    summary: {
      hiddenChanges: { hide: hide.length, unhide: unhide.length },
      added, updated, unchanged, removed, truncated,
      skipped:        parsed.skipped,
      errors:         parsed.errors ?? [],
      // 読めなくてその欄だけ触らなかったもの／列数が合わなかった行。
      // どちらも行は入っている。件数を出さないと「黙って」に戻る。
      unreadable:     parsed.unreadable ?? [],
      columnMismatch: parsed.columnMismatch ?? [],
      // 品目に見えないので外した行。件数だけでなく理由も渡す（戻す判断ができるように）
      metaRows:       parsed.metaRows ?? [],
      // 同名・別コード。「重複」に混ぜると、別商品が消えたことに気づけない
      codeCollisions: parsed.codeCollisions ?? [],
      // 前に削除したので入れなかった品目（restoreDeleted で入れ直せる）
      deletedSkipped,
      truncatedNames: parsed.truncatedNames ?? [],
      aliasConflicts,
      categoryCodeChanges,
      axisNameChanges,
      duplicates: parsed.duplicates,
      rows:       rows.length,
      total:      order.length,
      // 発注点列を持つファイルだけが発注点を書き換える。持たなければ既存を保持する。
      reorderPointsFromFile: parsed.hasReorderColumn,
      reorderPointsCleared:  parsed.hasReorderColumn
        ? rows.filter(r => orderSet.has(r.name) && r.reorderPoint === null
            && current.reorderPoints?.[r.name] !== undefined).map(r => r.name)
        : [],
    },
  }
}

/** プレビュー用に件数だけを取り出す（UIが毎回数え直さないため） */
export function summaryCounts(summary: ImportSummary): Record<string, number> {
  return {
    added:          summary.added.length,
    updated:        summary.updated.length,
    unchanged:      summary.unchanged.length,
    removed:        summary.removed.length,
    truncated:      summary.truncated.length,
    skipped:        summary.skipped.length,
    errors:         (summary.errors ?? []).length,
    unreadable:     (summary.unreadable ?? []).length,
    metaRows:       (summary.metaRows ?? []).length,
    codeCollisions: (summary.codeCollisions ?? []).length,
    columnMismatch: (summary.columnMismatch ?? []).length,
    aliasConflicts: (summary.aliasConflicts ?? []).length,
    truncatedNames: (summary.truncatedNames ?? []).length,
    duplicates:     summary.duplicates,
    total:          summary.total,
  }
}

export const IMPORT_EXCLUDED_MAX = 300
export const EXCLUDED_BY_LIMIT = '品目数の上限で入りませんでした'

/**
 * 取込で品目にならなかった行を、あとから一覧で確かめられる形にする（直近1回分だけ残す）。
 * 名前の無い行（空行）は数えない。見せても何の行か分からず、戻しようもない。
 */
export function importExcludedRecord(
  summary: ImportSummary | null | undefined, at: string = new Date().toISOString(),
): { at: string, total: number, rows: { name: string, reason: string }[] } {
  const rows: { name: string, reason: string }[] = []
  const push = (name: unknown, reason: string): void => { if (name) rows.push({ name: String(name), reason }) }
  for (const r of summary?.metaRows ?? [])       push(r.name, r.reason)
  for (const r of summary?.skipped ?? [])        push(r.name, r.reason)
  for (const r of summary?.codeCollisions ?? []) push(r.code ? `${r.name}（${r.code}）` : r.name, r.reason)
  for (const n of summary?.truncated ?? [])      push(n, EXCLUDED_BY_LIMIT)
  return { at, total: rows.length, rows: rows.slice(0, IMPORT_EXCLUDED_MAX) }
}
