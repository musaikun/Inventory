import { notify } from './askConfirm.js'
import { ref, computed } from 'vue'
import { runBusy, HEAVY_ROWS } from './useBusy.js'
import { useConfig } from './useConfig.js'
import { useMovements } from './useMovements.js'
import { useHistory } from './useHistory.js'
import { saveMovementToD1, importPastSessionToD1, cancelPastImportOnD1 } from './useStore.js'
import { assertSpreadsheetFile, excelToCsv, parsePdfFile } from './usePdfImporter.js'
import { deliveryImportTemplateCSV } from '../utils/deliveryImportParser.js'
import { parseResultSnapshots, type ResultRowError } from '../utils/resultCsvParser.js'
import { STOCKTAKE_FIELDS, DELIVERY_FIELDS, buildMappedCSV } from '../utils/rowMapping.js'
import { tokenizeCSV } from '../utils/csvParse.js'
import { pdfPagesToTable, rowsToCsv } from '../utils/pdfGrid.js'
import {
  fingerprintTable, fingerprintPdf, matchRecipe, matchPdfGridRecipe,
  applyRecipeColumns, saveRecipe, listRecipes, suggestRecipeName,
} from './importRecipes.js'
import {
  buildPastImportPlan, withResolution, commitPastImport, cancelPastImport,
} from '../services/pastImportPlan.js'
import type { ConflictResolution, PastImportPlan } from '../services/pastImportPlan.js'
import { toGridRecipe } from './usePdfGridSetup.js'
import type { ImportMovement } from '../services/deliveryImportCommit.js'
import type { NewRecipe, ImportRecipe } from './importRecipes.js'
import type { PdfPageTokens } from './usePdfImporter.js'

// 過去データ（納品・棚卸）の取込フローを1箇所に集約する composable。
// 入出庫画面・データ管理画面の両方から同じ動作で使う（導線が2箇所でも実装は1つ）。
// 状態（モーダル表示・CSV）は呼び出しごとに独立。

/** 過去の納品か、過去の棚卸か */
export type ImportKind = 'delivery' | 'stocktake'

type Row = Record<string, unknown>
const isRow = (v: unknown): v is Row => typeof v === 'object' && v !== null && !Array.isArray(v)

/** 紙を表にした作り方（取り込めたらレシピへ一緒に残す） */
interface PdfContext { fp: ReturnType<typeof fingerprintPdf> | null, grid: unknown }

/** 保存を訊いている読み方 */
export interface RecipeAsk { shape: Omit<NewRecipe, 'name'>, filename: string }

/** 表にする画面（PdfGridSetup）へ渡すもの */
export interface PdfSetupState {
  kind: ImportKind
  file: File
  pages: PdfPageTokens[]
  fp: ReturnType<typeof fingerprintPdf>
  initial: unknown
}

/** 列指定の画面（RowMapperModal）へ渡すもの */
export interface RowMapperState {
  kind: ImportKind
  csvText: string
  filename: string
  message: string
  title: string
  fields: typeof DELIVERY_FIELDS | typeof STOCKTAKE_FIELDS
}

/** 過去の棚卸の計画。読めなかった行も載せて確認画面へ出す */
export type StocktakePlan = PastImportPlan & { rowErrors: ResultRowError[] }

/** DeliveryImportModal が @imported で渡すもの */
export interface DeliveryImportedPayload {
  movements?: readonly ImportMovement[]
  aliasPairs?: readonly { term: string, canonical: string }[]
  newItems?: readonly { name: string, price?: number | null, category?: string | null, unit?: string | null }[]
}

const isPdf = (file: File | null | undefined): boolean => /\.pdf$/i.test(file?.name ?? '')

async function _fileToCsv(file: File): Promise<string> {
  if (/\.(xlsx|xls)$/i.test(file.name)) {
    assertSpreadsheetFile(file)
    return await excelToCsv(await file.arrayBuffer())
  }
  return await file.text()
}

/** 状態と、使う他の composable */
function _dataImportSetup() {
  const { config, dictionary, masterDict, registerAlias, addItem } = useConfig()
  const { getMovements, saveMovement } = useMovements()
  const { getSnapshots, importPastSnapshot, deleteImportBatchLocal } = useHistory()

  // ── 納品取込（ステージングモーダル経由）───────────────────────
  const showDeliveryModal = ref(false)
  const deliveryCsv       = ref('')
  const deliveryFilename  = ref('')

  const importCtx = computed(() => ({
    order:      config.order || [],
    // 辞書は外から来た値なので、文字の対応だけ渡す
    dictionary: Object.fromEntries(Object.entries(dictionary.value || {}).filter((e): e is [string, string] => typeof e[1] === 'string')),
    masterDict: masterDict || {},
    categories: config.categories || {},
  }))
  const existingMovements = () => getMovements()

  // ── レシピ（保存した読み方）──────────────────────────────────
  //
  // 仕入先の帳票は**毎月同じ形で来る**。2回目以降に答えることは本来1つも無いのに、
  // 覚える仕組みは品目リストの取込にしか繋がっていなかった。紙やExcelから過去の
  // 納品・棚卸を入れるたびに、同じ列指定をやり直すことになっていた。
  //
  // 覚えるのは「どの列が何か」と、PDFなら「紙をどう表にしたか」。訊くのは**取り込んだ後**
  // （合っていたと分かる前に名前を付けさせても、何に名前を付けているのか分からない）。
  const pdfContext    = ref<PdfContext | null>(null)      // 紙を表にした作り方
  const pendingShape  = ref<Row | null>(null)             // 列指定の結果。取り込めたら保存を訊く
  const matchedRecipe = ref<ImportRecipe | null>(null)    // 当たったレシピ（当たった回は保存を訊かない）
  const askRecipe     = ref<RecipeAsk | null>(null)       // 保存を訊いている最中
  const recipeName    = ref('')
  const savedRecipe   = ref('')     // 保存できたレシピの名前（1回だけ出す）
  const recipes       = ref(listRecipes())

  const _fieldsOf = (kind: ImportKind) => (kind === 'delivery' ? DELIVERY_FIELDS : STOCKTAKE_FIELDS)

  // ── PDF（紙の納品書・棚卸表）────────────────────────────────
  //
  // **PDFだけは、そのままCSVにできない。** 何枚の表が刷られているか・行の高さ・列の
  // 境界を人が決めて初めて表になる（`PdfGridSetup`）。そこを通したあとは、CSV・Excel と
  // まったく同じ経路へ合流する ── 納品なら `DeliveryImportModal`、棚卸なら計画づくり。
  // どちらも自動で読めなければ列指定へ落ちるので、紙の帳票でも行き止まりにならない。
  const pdfSetup = ref<PdfSetupState | null>(null)

  // ── 列指定インポート（自動で読めなかったファイルの受け皿）──────
  //
  // 過去データの取込は仕入先ごとに列名が違う。ヘッダ名で列を特定する既存パーサが
  // 弾いたファイルを「形式を確認してください」で終わらせず、ユーザーが列を指定して
  // 中間CSVへ組み直せるようにする。組み直した後は通常の取込経路をそのまま通る。
  const rowMapper = ref<RowMapperState | null>(null)

  // ── 過去棚卸取込（IMPORT-001）───────────────────────────────────
  //
  // 「解析 → 計画をプレビュー → サーバー確定 → 端末反映」の順で進める。
  // ファイルを選んだ時点では何も書き換えず、計画をモーダルへ渡すだけ。
  const showStocktakeModal = ref(false)
  const stocktakePlan      = ref<StocktakePlan | null>(null)
  const stocktakeFilename  = ref('')
  return {
    config, dictionary, masterDict, registerAlias, addItem, getMovements, saveMovement, getSnapshots, importPastSnapshot,
    deleteImportBatchLocal, showDeliveryModal, deliveryCsv, deliveryFilename, importCtx, existingMovements, pdfContext, pendingShape,
    matchedRecipe, askRecipe, recipeName, savedRecipe, recipes, _fieldsOf, pdfSetup, rowMapper, showStocktakeModal, stocktakePlan,
    stocktakeFilename,
  }
}
type DataImportAx = ReturnType<typeof _dataImportSetup>

/**
 * 保存済みレシピで、このCSVをそのまま中間フォーマットへ組み直せるか試す。
 *
 * 見出しのある形／無い形の両方で照合する（どちらで保存したかは人が覚えていない）。
 * **必須の列が1つでも欠けるレシピは使わない** ── 半端に当てると、日付の無い行が
 * まとめて捨てられて「数が合わない」だけが残る。
 */
function _tryRecipe(ax: DataImportAx, kind: ImportKind, csv: string): { csvText: string, recipe: ImportRecipe } | null {
  let records
  try { records = tokenizeCSV(csv).rows } catch { return null }
  if (!records?.length) return null
  const fields = ax._fieldsOf(kind)
  for (const r of [0, -1]) {
    const rec = matchRecipe(fingerprintTable(records, r))
    if (!rec || (rec.for ?? 'items') !== kind) continue
    const cols = applyRecipeColumns(rec, r >= 0 ? (records[r]?.cols ?? []) : [])
    if (fields.some(f => f.required && cols[f.key] === undefined)) continue
    return { csvText: buildMappedCSV(records, cols, fields, r === 0), recipe: rec }
  }
  return null
}

/** ファイルの中身を、レシピがあれば当ててから、それぞれの通常経路へ流す */
function _ingest(ax: DataImportAx, kind: ImportKind, csv: string, filename: string | undefined): boolean {
  const hit = _tryRecipe(ax, kind, csv)
  ax.matchedRecipe.value = hit?.recipe ?? null
  const text = hit ? hit.csvText : csv
  if (kind === 'delivery') {
    ax.deliveryCsv.value       = text
    ax.deliveryFilename.value  = filename ?? ''
    ax.showDeliveryModal.value = true
    return true
  }
  return _openStocktakeFromCsv(ax, text, filename ?? '')
}

/** 取り込めたので「この読み方を保存しますか」と訊く。当たった回は訊かない */
function _offerRecipe(ax: DataImportAx, kind: ImportKind, filename: string | undefined): void {
  const ctx = ax.pdfContext.value
  if (ax.matchedRecipe.value || (!ax.pendingShape.value && !ctx)) { ax.askRecipe.value = null; return }
  const shape: Omit<NewRecipe, 'name'> = {
    kind: 'table', columns: [], headerRow: 0, headerNamed: true,
    ...(ax.pendingShape.value ?? {}),
    for: kind,
    ...(ctx ? { pdfFp: ctx.fp, grid: ctx.grid } : {}),
  }
  ax.askRecipe.value  = { shape, filename: filename ?? '' }
  ax.recipeName.value = suggestRecipeName(filename ?? '')
}

function confirmSaveRecipe(ax: DataImportAx): void {
  if (!ax.askRecipe.value) return
  const rec = saveRecipe({ ...ax.askRecipe.value.shape, name: ax.recipeName.value.trim() || '無題のレシピ' })
  ax.savedRecipe.value = rec.name
  ax.askRecipe.value   = null
  ax.recipes.value     = listRecipes()
}

function dismissRecipe(ax: DataImportAx): void { ax.askRecipe.value = null }

/** PDFを開いて「表にする画面」を出す。ここでは何も取り込まない */
async function _openPdfSetup(ax: DataImportAx, kind: ImportKind, file: File): Promise<boolean> {
  let pages: PdfPageTokens[]
  try {
    pages = await runBusy('PDFを読み込み中…', async () => {
      const { pages: pg } = await parsePdfFile(await file.arrayBuffer())
      return pg ?? []
    })
  } catch (err) {
    notify((isRow(err) && typeof err.message === 'string' && err.message) || 'PDFの読み込みに失敗しました')
    return false
  }
  if (!pages.length) {
    notify('このPDFからは文字を取り出せませんでした。写真やスキャンの画像だけのPDFは読み取れません。')
    return false
  }
  // 表の作り方まで覚えているレシピが当たったら、問いを出さずにそのまま流す
  const fp  = fingerprintPdf(pages[0]?.tokens ?? [])
  const rec = matchPdfGridRecipe(fp)
  if (rec?.grid && (rec.for ?? 'items') === kind) {
    const opts = toGridRecipe(rec.grid)
    const built = pdfPagesToTable(pages, { ...opts, rowFactor: opts?.rowFactor ?? undefined })
    if (built.rows.length >= 2) {
      ax.pdfContext.value = { fp, grid: rec.grid }
      return _ingest(ax, kind, rowsToCsv(built.rows), file.name)
    }
  }
  ax.pdfContext.value = null
  ax.pdfSetup.value = { kind, file, pages, fp, initial: rec?.grid ?? null }
  return true
}

function closePdfSetup(ax: DataImportAx): void { ax.pdfSetup.value = null }

/** 表にする画面の結果（CSV）を、それぞれの通常経路へ流す */
async function applyPdfSetup(ax: DataImportAx, { csvText, grid }: { csvText?: string, grid?: unknown } = {}): Promise<boolean> {
  const kind = ax.pdfSetup.value?.kind
  const filename = ax.pdfSetup.value?.file?.name ?? ''
  const fp = ax.pdfSetup.value?.fp ?? null
  if (!kind || !csvText) return false
  ax.pdfSetup.value = null
  // 紙をどう表にしたかは、このあとレシピへ一緒に残す（翌月は問いが1つも出ない）
  ax.pdfContext.value = grid ? { fp, grid } : null
  return _ingest(ax, kind, csvText, filename)
}

function openRowMapper(ax: DataImportAx, kind: ImportKind, { csvText, filename, message }: { csvText: string, filename: string, message: string }): void {
  ax.rowMapper.value = {
    kind,
    csvText,
    filename,
    message,
    title:  kind === 'delivery' ? '過去の納品を列指定で取り込む' : '過去の棚卸を列指定で取り込む',
    fields: kind === 'delivery' ? DELIVERY_FIELDS : STOCKTAKE_FIELDS,
  }
}

function closeRowMapper(ax: DataImportAx): void { ax.rowMapper.value = null }

/** 納品取込の解析に失敗した画面から列指定へ移る */
function mapDeliveryColumns(ax: DataImportAx): void {
  const csvText  = ax.deliveryCsv.value
  const filename = ax.deliveryFilename.value
  ax.showDeliveryModal.value = false
  openRowMapper(ax, 'delivery', { csvText, filename, message: '自動では列を判別できませんでした。列を指定してください。' })
}

/**
 * 列指定の結果（中間CSV）を、それぞれの通常経路へ戻す。
 * ここでも解析に失敗したら列指定画面へ戻す（対応づけの当て直しで復帰できる）。
 * 返すのは、取込画面まで進めたか。
 */
async function applyRowMapping(ax: DataImportAx, 
  { csvText, filename, recipeShape }: { csvText?: string, filename?: string, recipeShape?: unknown } = {},
): Promise<boolean> {
  const kind = ax.rowMapper.value?.kind
  if (!kind || !csvText) return false
  closeRowMapper(ax)
  // 取り込めたら「この読み方を保存しますか」と訊くための控え
  ax.pendingShape.value = isRow(recipeShape) ? recipeShape : null
  if (kind === 'delivery') {
    ax.deliveryCsv.value       = csvText
    ax.deliveryFilename.value  = filename ?? ''
    ax.showDeliveryModal.value = true
    return true
  }
  return _openStocktakeFromCsv(ax, csvText, filename ?? '')
}

async function openDeliveryFromFile(ax: DataImportAx, file: File | null | undefined): Promise<void> {
  if (!file) return
  if (isPdf(file)) { await _openPdfSetup(ax, 'delivery', file); return }
  let csv: string
  try {
    // Excelはここで表へ変換する。大きいファイルでは数秒かかる
    csv = await runBusy('ファイルを読み込み中…', () => _fileToCsv(file))
  } catch { notify('ファイルの読み込みに失敗しました'); return }
  ax.pdfContext.value = null
  _ingest(ax, 'delivery', csv, file.name)
}

function closeDelivery(ax: DataImportAx): void { ax.showDeliveryModal.value = false; ax.deliveryCsv.value = '' }

// DeliveryImportModal の @imported ペイロードを受けて確定保存する。
// 種別が出庫の行は出庫として保存される（ペイロードの type をそのまま使う）。
// @returns 保存した入出庫レコード数
function onDeliveryImported(ax: DataImportAx, payload: DeliveryImportedPayload = {}): Promise<number> {
  // 保存件数を返す契約は変えない。待ちの表示だけ被せる。
  // 件数が多いときだけ先に描く（少ないときに待たせないため）
  const rows = (payload.movements ?? []).length
  return runBusy('取り込み中…', () => _applyDeliveryImport(ax, payload),
    { paintFirst: rows >= HEAVY_ROWS })
}

function _applyDeliveryImport(ax: DataImportAx, { movements = [], aliasPairs = [], newItems = [] }: DeliveryImportedPayload = {}): number {
  for (const it of newItems) ax.addItem(it.name, it.price, it.category, it.unit)
  for (const p of aliasPairs) ax.registerAlias(p.term, p.canonical)
  let n = 0
  for (const mv of movements) {
    const rec = ax.saveMovement(mv)
    if (rec) { saveMovementToD1(rec); n++ }
  }
  closeDelivery(ax)
  if (n > 0) _offerRecipe(ax, 'delivery', ax.deliveryFilename.value)
  return n
}

function downloadDeliveryTemplate(): void {
  const blob = new Blob(['﻿' + deliveryImportTemplateCSV()], { type: 'text/csv;charset=utf-8' })
  const a = document.createElement('a')
  a.href = URL.createObjectURL(blob)
  a.download = '納品取込テンプレート.csv'
  a.click()
  URL.revokeObjectURL(a.href)
}

/** ファイルから計画を作ってプレビューを開く。config・履歴は変更しない。 */
async function openStocktakeFromFile(ax: DataImportAx, file: File | null | undefined): Promise<boolean> {
  if (!file) return false
  if (isPdf(file)) return await _openPdfSetup(ax, 'stocktake', file)
  let csv: string
  try { csv = await runBusy('ファイルを読み込み中…', () => _fileToCsv(file)) }
  catch { notify('ファイルの読み込みに失敗しました'); return false }
  // 解析と計画づくりは同期。行が多いと数百ms止まるので、そのときだけ先に描く
  const rows = csv.split('\n').length
  ax.pdfContext.value = null
  return await runBusy('読み込んだ内容を確認中…', () => _ingest(ax, 'stocktake', csv, file.name),
    { paintFirst: rows >= HEAVY_ROWS })
}

/**
 * CSVテキストから計画を作る。ファイル選択と列指定の両方がここへ合流する。
 * 解析に失敗したら列指定画面を開く（alertで終わらせない）。
 */
function _openStocktakeFromCsv(ax: DataImportAx, csv: string, filename: string): boolean {
  try {
    const { snapshots, errors } = parseResultSnapshots(csv)
    const plan = buildPastImportPlan(snapshots, { existing: ax.getSnapshots() })
    // 読めなかった行は捨てずに計画へ載せる。確認画面が行番号つきで出し、
    // 明示的に「除いて取り込む」と選ぶまで確定させない。
    ax.stocktakePlan.value = { ...plan, rowErrors: errors ?? [] }
  } catch (err) {
    openRowMapper(ax, 'stocktake', {
      csvText: csv,
      filename,
      message: (isRow(err) && typeof err.message === 'string' && err.message) || 'このファイルは自動で読み取れませんでした。',
    })
    return false
  }
  ax.stocktakeFilename.value  = filename
  ax.showStocktakeModal.value = true
  return true
}

function closeStocktake(ax: DataImportAx): void {
  ax.showStocktakeModal.value = false
  ax.stocktakePlan.value      = null
  ax.stocktakeFilename.value  = ''
}

/** 日付ごとの「別セッションとして追加 / 上書き」の選択を反映する */
function setStocktakeResolution(ax: DataImportAx, date: string, resolution: ConflictResolution): void {
  if (!ax.stocktakePlan.value) return
  ax.stocktakePlan.value = withResolution(ax.stocktakePlan.value, date, resolution)
}

/**
 * プレビューで見せた計画を確定する。
 * サーバーが sessionId を返した日だけを端末へ反映し、成功件数を返す。
 *
 * `onlyDates` を渡すとその日だけを送る（部分再試行）。**batchId は計画のものを使い回す**ので、
 * 成功済みの日を送り直しても新しいセッションは増えない（サーバー側で冪等）。
 */
async function confirmStocktakeImport(ax: DataImportAx, onlyDates?: readonly string[] | null) {
  const plan = ax.stocktakePlan.value
  if (!plan) return { saved: [], failed: [], ok: false }
  // 日付ごとにサーバーへ往復する。件数が多いと明確に待たされる
  const filename = ax.stocktakeFilename.value
  const res = await runBusy('取り込み中…', () => commitPastImport(plan, {
    saveToServer: importPastSessionToD1,
    applyLocal:   ax.importPastSnapshot,
    onlyDates,
  }))
  if (res?.saved?.length) _offerRecipe(ax, 'stocktake', filename)
  return res
}

/** 取込バッチを取り消す（サーバー結果を確認してから端末を消す） */
async function undoStocktakeImport(ax: DataImportAx, importBatchId: string) {
  return runBusy('取り消し中…', () => cancelPastImport(importBatchId, {
    cancelOnServer: cancelPastImportOnD1,
    deleteLocal:    ax.deleteImportBatchLocal,
  }))
}

export function useDataImport() {
  const ax = _dataImportSetup()
  const bind = <A extends unknown[], R>(f: (ax: DataImportAx, ...a: A) => R) => (...a: A): R => f(ax, ...a)
  return {
    showDeliveryModal: ax.showDeliveryModal, deliveryCsv: ax.deliveryCsv, deliveryFilename: ax.deliveryFilename, importCtx: ax.importCtx,
    existingMovements: ax.existingMovements, openDeliveryFromFile: bind(openDeliveryFromFile), closeDelivery: bind(closeDelivery),
    onDeliveryImported: bind(onDeliveryImported), downloadDeliveryTemplate, rowMapper: ax.rowMapper, closeRowMapper: bind(closeRowMapper),
    applyRowMapping: bind(applyRowMapping), mapDeliveryColumns: bind(mapDeliveryColumns), pdfSetup: ax.pdfSetup,
    closePdfSetup: bind(closePdfSetup), applyPdfSetup: bind(applyPdfSetup), askRecipe: ax.askRecipe, recipeName: ax.recipeName,
    savedRecipe: ax.savedRecipe, recipes: ax.recipes, matchedRecipe: ax.matchedRecipe, confirmSaveRecipe: bind(confirmSaveRecipe),
    dismissRecipe: bind(dismissRecipe), showStocktakeModal: ax.showStocktakeModal, stocktakePlan: ax.stocktakePlan,
    stocktakeFilename: ax.stocktakeFilename, openStocktakeFromFile: bind(openStocktakeFromFile), closeStocktake: bind(closeStocktake),
    setStocktakeResolution: bind(setStocktakeResolution), confirmStocktakeImport: bind(confirmStocktakeImport),
    undoStocktakeImport: bind(undoStocktakeImport),
  }
}
