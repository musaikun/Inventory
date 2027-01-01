// 品目リストの取込: 計画を組む（品目リストは変えない）→ 画面で見せた同じ計画を当てる → 直前の1回だけ取り消す。
// 状態は useConfig の品目リスト（config）。保存・設定の読み書きは useConfig から受け取る（REF-001 で useConfig から移した）。
// 計画の形は utils/importPlan.ts（作るのは utils/itemImport.js の buildImportPlan）。
import { ref } from 'vue'
import { serverIso } from '../utils/clock.js'
import { itemLimit } from '../utils/planLimits.js'
import { configUsage } from '../utils/configSize.js'
import {
  parseItemCSV,
  parseMappedCSV,
  buildImportPlan,
  importExcludedRecord,
  IMPORT_MODE_MERGE,
  ALIAS_KEEP_EXISTING,
} from '../utils/itemImport.js'
import { AXIS_NAME_MAX } from './configAxis.js'
import { validateLearnedAliases } from './configDictionary.js'
import type { ItemConfig } from './configTypes.js'
import type { ImportPlan } from '../utils/importPlan.js'

export interface ImportOptions {
  mode?: string
  aliasPolicy?: string
  keepMeta?: boolean
  splitByCode?: boolean
  restoreDeleted?: boolean
}
export interface MappedImportOptions extends ImportOptions {
  hasHeader?: boolean
  headerRow?: number
  headerNamed?: boolean
}

/** 取込の取り消しに退避した品目リスト（保存した形と手で足した品目） */
interface ImportBackup {
  manualItems?: string[]
}

// 直前の取込を1回だけ元に戻すための退避。メモリのみで、再読込・アカウント切替では消える。
// 「取り込んだ直後に間違いに気づく」ケースを救うためのもので、履歴ではない。
// 品目マスタが他の理由で1回でも変わったら（_save 経由）失効する。
let _importBackup: ImportBackup | null = null
export const importUndoAvailable = ref(false)

/** 取込の取り消しを失効させる（品目リストを保存したとき・アカウント切替） */
export function dropImportBackup(): void {
  _importBackup = null
  importUndoAvailable.value = false
}

// 取込計画の共通オプション（Free は品目上限つき、Pro は無制限）
function _planOptions(mode: string, aliasPolicy: string = ALIAS_KEEP_EXISTING, restoreDeleted = false) {
  return {
    mode,
    aliasPolicy,
    restoreDeleted,
    itemLimit:   itemLimit(),
    axisNameMax: AXIS_NAME_MAX,
  }
}

export interface ImportDeps {
  config: ItemConfig
  save: () => void
  /** 保存・同期する品目リストの項目 */
  serialize: () => object
  /** 保存した形の品目リストを読み込む */
  assign: (src: unknown) => void
  /** 割り当ての記憶を上限まで減らす */
  pruneArchive: () => void
  /** 品目ごとの表を行へ分けた店か（保存できる量の測り方が変わる） */
  configSplit: () => boolean
}

function _snapshotForUndo(ax: ImportDeps): ImportBackup | null {
  try {
    return JSON.parse(JSON.stringify({
      ...ax.serialize(),
      manualItems: ax.config.manualItems,
    }))
  } catch {
    return null
  }
}

// 取込計画を config へ適用する。ここだけが状態を書き換える。
/** 取り込んだ後の設定が保存できる量を超えるなら、書き換える前に止める（CAP-001 段1） */
function _checkSize(ax: ImportDeps, plan: ImportPlan): void {
  const { summary: _s, hide: _h, unhide: _u, restoredTags: _r, packHints: _p, hasReorderColumn: _c, aliasPolicy: _a, mode: _m, ...planData } = plan
  const after = configUsage({ ...ax.serialize(), ...planData }, { split: ax.configSplit() })
  if (after.over) {
    const e = Object.assign(
      new Error(`品目の情報が多すぎて取り込めません（保存できる量の${Math.round(after.ratio * 100)}%）。品目を分けるか、列を減らして取り込んでください`),
      { code: 'config_too_large' },
    )
    throw e
  }
}

/** このアプリの品目リスト（非表示の列あり）を取り込んだときだけ、非表示を置き直す（2026-10-17） */
function _applyHidden(ax: ImportDeps, plan: ImportPlan): void {
  if (!plan.hide?.length && !plan.unhide?.length) return
  const now = serverIso()
  const drop = new Set(plan.unhide ?? [])
  ax.config.hiddenItems = (ax.config.hiddenItems ?? []).filter(n => !drop.has(n))
  ax.config.hiddenAuto = (ax.config.hiddenAuto ?? []).filter(n => !drop.has(n))
  for (const n of drop) delete ax.config.hiddenAt[n]
  for (const n of plan.hide ?? []) { if (!ax.config.hiddenItems.includes(n)) ax.config.hiddenItems.push(n); ax.config.hiddenAt[n] = now }
}

/** 割り当ての記憶と導線を、取込後の品目にそろえる */
function _applyTagsAfter(ax: ImportDeps, plan: ImportPlan, inPlan: ReadonlySet<string>): void {
  // 復元した割り当てを再びアーカイブへ記憶（取込をまたいで復元できるように）
  for (const nm of plan.order) {
    const a = plan.tagsA[nm], b = plan.tagsB[nm]
    if (a?.length) ax.config.tagsArchiveA[nm] = [...a]
    if (b?.length) ax.config.tagsArchiveB[nm] = [...b]
  }
  // 導線は取込では変えない。リストから消えた品目は外し、戻ってきた品目は記憶から戻す
  for (const nm of Object.keys(ax.config.tagsR)) if (!inPlan.has(nm)) delete ax.config.tagsR[nm]
  for (const nm of plan.order) {
    const arch = ax.config.tagsArchiveR[nm]
    if (ax.config.tagsR[nm] === undefined && Array.isArray(arch)) ax.config.tagsR[nm] = [...arch]
  }
  ax.config.routeMore = (ax.config.routeMore ?? []).filter(n => inPlan.has(n))
}

function _applyImportPlan(ax: ImportDeps, plan: ImportPlan) {
  _checkSize(ax, plan)
  const backup = _snapshotForUndo(ax)   // 取込前の品目マスタ
  validateLearnedAliases(plan.order)

  ax.config.order         = plan.order
  ax.config.units         = plan.units
  ax.config.prices        = plan.prices
  ax.config.categories    = plan.categories
  ax.config.codes         = plan.codes
  ax.config.categoryCodes = plan.categoryCodes
  ax.config.prevMonths    = plan.prevMonths
  ax.config.lotSizes      = plan.lotSizes
  ax.config.reorderPoints = plan.reorderPoints
  ax.config.dictionary    = plan.dictionary
  ax.config.tagsA         = plan.tagsA
  ax.config.tagsB         = plan.tagsB
  ax.config.axisNames     = [plan.axisNames[0] ?? '', plan.axisNames[1] ?? '']
  ax.config.manualItems   = plan.manualItems
  ax.config.importExcluded = importExcludedRecord(plan.summary)
  _applyHidden(ax, plan)
  // 取り込んで戻した品目は「削除した」から外す
  const inPlan = new Set(plan.order)
  ax.config.deletedItems = (ax.config.deletedItems ?? []).filter(n => !inPlan.has(n))
  _applyTagsAfter(ax, plan, inPlan)
  ax.pruneArchive()
  ax.save()   // ここで前回の退避が失効する

  // 退避は保存のあとに立てる。以降、取込以外の変更が入るまで取り消せる。
  _importBackup = backup
  importUndoAvailable.value = !!backup

  return _importResult(ax, plan)
}

// 取込結果のサマリー（count / truncated / merged は従来の呼び出し元との互換のため維持）
function _importResult(ax: ImportDeps, plan: ImportPlan) {
  const s = plan.summary
  return {
    mode:         plan.mode,
    count:        plan.order.length,    // 取込後の総品目数
    added:        s.added.length,
    updated:      s.updated.length,
    unchanged:    s.unchanged.length,
    removed:      s.removed.length,     // 全入れ替えで消えた品目数
    skipped:      s.skipped.length,     // 取り込めなかった行数
    truncated:    s.truncated.length,   // Free上限で入らなかった品目数
    merged:       s.duplicates,         // ファイル内の同名重複行
    unreadable:   (s.unreadable ?? []).length,      // 読めなくて、その欄だけ変えなかった数
    metaRows:     (s.metaRows ?? []).length,        // 品目に見えないので外した行（小計・区分見出し）
    codeCollisions: (s.codeCollisions ?? []).length, // 同名・別コードで入らなかった行

    restoredTags: plan.restoredTags,
  }
}

/**
 * 棚卸品目 CSV 読み込み（品目名,単位,単価,カテゴリ,エイリアス,…）
 * 旧フォーマット（2/3/4列）も互換。
 *
 * 既定は「追加・更新」（IMPORT_MODE_MERGE）。ファイルに無い既存品目は消さず、
 * 同名品目はファイルにある列だけを上書きする。全入れ替えは呼び出し側が
 * { mode: IMPORT_MODE_REPLACE } を明示したときだけ行う（S5 / 2026-08-08）。
 */
function loadFromCSV(ax: ImportDeps, csvText: string, { mode = IMPORT_MODE_MERGE, aliasPolicy }: ImportOptions = {}) {
  return applyImportPlan(ax, planCSVImport(ax, csvText, { mode, aliasPolicy }))
}

/**
 * 取込計画を組み立てる（config は変更しない）。
 * 画面はこの計画をプレビューへ出し、**同じ計画オブジェクト**を applyImportPlan へ渡す。
 * プレビューと取込で解析・計画を2回作らないので、両者がずれる余地が無い。
 */
function planCSVImport(ax: ImportDeps, csvText: string, { mode = IMPORT_MODE_MERGE, aliasPolicy, keepMeta = false, splitByCode = false, restoreDeleted = false }: ImportOptions = {}): ImportPlan {
  return buildImportPlan(parseItemCSV(csvText, { keepMeta, splitByCode }), ax.config, _planOptions(mode, aliasPolicy, restoreDeleted))
}

/** loadFromCSV の取込前プレビュー（件数と差分だけ必要な呼び出し元向け） */
function previewCSVImport(ax: ImportDeps, csvText: string, opts: ImportOptions = {}) {
  return planCSVImport(ax, csvText, opts).summary
}

/**
 * 任意CSVをフィールドマッピング指定でインポート
 * mapping = { name, unit, price, category, code, lotSize, prevMonth, axisA, axisB }
 *   — 各フィールドの列インデックス（null=使用しない）
 * loadFromCSV と同じく既定は「追加・更新」。
 */
function loadFromCSVMapped(ax: ImportDeps, csvText: string, mapping: object, opts: MappedImportOptions = {}) {
  return applyImportPlan(ax, planMappedImport(ax, csvText, mapping, opts))
}

/** loadFromCSVMapped の取込計画（config は変更しない） */
function planMappedImport(ax: ImportDeps, csvText: string, mapping: object, opts: MappedImportOptions = {}): ImportPlan {
  const { mode = IMPORT_MODE_MERGE, aliasPolicy, hasHeader, headerRow, headerNamed,
          keepMeta = false, splitByCode = false, restoreDeleted = false } = opts
  const parsed = parseMappedCSV(csvText, mapping, {
    keepMeta, splitByCode,
    ...(hasHeader   !== undefined ? { hasHeader }   : {}),
    ...(headerRow   !== undefined ? { headerRow }   : {}),
    ...(headerNamed !== undefined ? { headerNamed } : {}),
  })
  return buildImportPlan(parsed, ax.config, _planOptions(mode, aliasPolicy, restoreDeleted))
}

/** loadFromCSVMapped の取込前プレビュー（件数と差分だけ必要な呼び出し元向け） */
function previewMappedImport(ax: ImportDeps, csvText: string, mapping: object, opts: MappedImportOptions = {}) {
  return planMappedImport(ax, csvText, mapping, opts).summary
}

/** プレビューで見せた計画をそのまま適用する（唯一の書き換え地点） */
function applyImportPlan(ax: ImportDeps, plan: ImportPlan) {
  return _applyImportPlan(ax, plan)
}

/**
 * 直前の取込を取り消して、取込前の品目マスタへ戻す。1回だけ・メモリ上のみ。
 * 取り消せる状態かは importUndoAvailable で判定する。
 */
function undoLastImport(ax: ImportDeps): boolean {
  if (!_importBackup) return false
  const snap = _importBackup
  ax.assign(snap)
  ax.config.manualItems = snap.manualItems ?? []
  validateLearnedAliases(ax.config.order)
  ax.save()   // 退避はここで失効する（取り消しは1回だけ）
  return true
}

export function createImportOps(deps: ImportDeps) {
  const bind = <A extends unknown[], R>(f: (ax: ImportDeps, ...a: A) => R) => (...a: A): R => f(deps, ...a)
  return {
    loadFromCSV: bind(loadFromCSV), planCSVImport: bind(planCSVImport), previewCSVImport: bind(previewCSVImport),
    loadFromCSVMapped: bind(loadFromCSVMapped), planMappedImport: bind(planMappedImport), previewMappedImport: bind(previewMappedImport),
    applyImportPlan: bind(applyImportPlan), undoLastImport: bind(undoLastImport),
  }
}
