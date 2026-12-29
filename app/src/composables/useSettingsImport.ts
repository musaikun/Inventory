// 設定シートの品目の取込の流れ（入口 → PDFを表に → 列指定 → 確認 → 結果・読み方の保存）。
// 画面の部品（PdfImporterModal・PdfGridSetup・ImportMapper・ItemImportPreviewModal）の
// 開け閉めと、その間で受け渡す中身をここに持つ。画面は components/SettingsModal.vue
import { ref, computed, type Ref } from 'vue'
import { assertSpreadsheetFile, excelToCsv } from './usePdfImporter.js'
import { ownItemMapping } from '../utils/itemImport.js'
import {
  listRecipes, saveRecipe, deleteRecipe, suggestRecipeName,
} from './importRecipes.js'
import { runBusy } from './useBusy'
import { FREE_ITEM_LIMIT } from '../utils/planLimits.js'
import { parseResultCSV } from '../utils/resultCsvParser.js'
import { useConfig } from './useConfig'
import type { ItemMapping } from '../utils/itemImportParse'

export interface ImportStatus { type: 'success' | 'error' | 'warning'; msg: string }

/** 確認画面（ItemImportPreviewModal）が取り込んだ後に返す件数 */
export interface ImportResult {
  mode?: string
  removed?: number
  added: number
  updated: number
  unchanged?: number
  merged?: number
  codeCollisions?: number
  metaRows?: number
  skipped?: number
  unreadable?: number
  restoredTags?: number
  truncated?: number
  count: number
}

/** PDFを表にした作り方。列の対応づけと1枚のレシピにする */
export interface PdfShape { fp?: unknown; grid?: PdfGrid }

type RecipeShape = Record<string, unknown>
/** PDFを表に均した作り方（段・行の高さ・列の境界）。中身は PdfGridSetup が決める */
type PdfGrid = Record<string, unknown>

/** 確認画面へ渡す中身 */
export interface PreviewSource {
  origin: 'mapped' | 'pdf'
  csvText: string
  mapping?: Record<string, unknown> | ItemMapping
  hasHeader?: boolean
  headerRow?: number
  headerNamed?: boolean
  filename: string
  pdfFile?: File | null
  pdf?: PdfShape | null
  recipeShape?: RecipeShape
  matchedRecipe?: Record<string, unknown> | null   // 当たらなかったときは null が来る
}

interface MapperResult {
  mapping: Record<string, unknown>
  csvText: string
  headerRow: unknown
  headerNamed?: boolean
  recipeShape?: RecipeShape
  matchedRecipe?: Record<string, unknown> | null   // 当たらなかったときは null が来る
}

interface ImporterMapPayload {
  file?: File
  csvText?: string
  filename?: string
  pdfFile?: File | null
  pdf?: PdfShape | null
  pdfPages?: unknown[]
}

export interface SettingsImportHooks {
  /** 無料プランの上限で取り込めなかった分があった */
  onUpgrade: (msg: string) => void
  /** 棚卸結果CSVから数を戻す */
  onRestore: (rows: unknown) => void
  onClose: () => void
}

const errorMessage = (err: unknown): string => (err instanceof Error ? err.message : String(err))

/** 状態と、使う他の composable */
function _settingsImportSetup(hooks: SettingsImportHooks) {
  const { undoLastImport, importUndoAvailable } = useConfig()

  const status         = ref<ImportStatus | null>(null)
  const showImporter   = ref(false)
  const importerFile   = ref<File | null>(null)  // PdfImporterModal に渡す事前ファイル
  const showMapper     = ref(false)
  const mapperCsvText  = ref('')
  const mapperFilename = ref('')
  const mapperPdfFile  = ref<File | null>(null)  // PDF由来の表のときだけ入る（列指定画面から元の紙を出す）
  const mapperPdf      = ref<PdfShape | null>(null)  // { fp, grid } PDFを表にした作り方。列の対応づけと1枚のレシピにする
  const mapperPdfPages: Ref<unknown[]> = ref([])    // 表に均す画面へ**戻る**ためのトークン（PDFを開き直さない）
  const showGridBack   = ref(false) // 列指定から戻ってきた「表にする画面」
  const mapperExpectRecipe = ref(false)   // 「保存した読み方」の入口から開いたか

  // ── 取込確認（プレビュー）─────────────────────────────────────────────────────
  // CSV / 列指定 / PDF・Excel のどの経路でも、確定前に必ずこの画面を通す。
  const previewSource = ref<PreviewSource | null>(null)

  // ── レシピ（保存した読み方）───────────────────────────────────────────────────
  // 訊くのは**取り込んだ後**。合っていたと分かる前に名前を付けさせても、
  // 何に名前を付けているのか本人にも分からない。
  const askRecipe   = ref<{ shape: RecipeShape; filename: string } | null>(null)     // 保存を訊いている最中
  const recipeName  = ref('')
  const savedRecipe = ref('')       // 保存できたレシピの名前（1回だけ出す）
  const recipes     = ref(listRecipes())
  // 入口に「何を覚えているか」を出す。名前が読めないと、どのファイルを入れる
  // 場所なのか分からず、結局はじめての入口へ戻ってしまう。
  const recipeNames = computed(() => {
    const names = recipes.value.map(r => r.name)
    return names.length <= 3 ? names.join('・') : `${names.slice(0, 3).join('・')} ほか${names.length - 3}件`
  })
  return {
    hooks, undoLastImport, importUndoAvailable, status, showImporter, importerFile, showMapper, mapperCsvText, mapperFilename, mapperPdfFile,
    mapperPdf, mapperPdfPages, showGridBack, mapperExpectRecipe, previewSource, askRecipe, recipeName, savedRecipe, recipes, recipeNames,
  }
}
type SettingsImportAx = ReturnType<typeof _settingsImportSetup>

async function onRestoreFile(ax: SettingsImportAx, file: File) {
  const isExcel = /\.(xlsx|xls)$/i.test(file.name)
  try {
    if (isExcel) assertSpreadsheetFile(file)
    // Excelは表へ変換してから読む。大きいファイルでは数秒かかる
    const csvText = await runBusy('ファイルを読み込み中…', async () =>
      isExcel ? await excelToCsv(await file.arrayBuffer()) : await file.text())
    const rows = parseResultCSV(csvText)
    ax.hooks.onRestore(rows)
    ax.hooks.onClose()
  } catch (err) {
    ax.status.value = { type: 'error', msg: errorMessage(err) }
  }
}

// 取込結果のメッセージ。何が増えて何が変わったかを件数で示す。
// Free上限で取り込めなかった分があれば必ず知らせる（黙って切らない）。
function _importResultStatus(ax: SettingsImportAx, result: ImportResult): ImportStatus {
  const parts = []
  if (result.mode === 'replace') parts.push(`全入れ替え（${result.removed}件を削除）`)
  parts.push(`追加${result.added}件・更新${result.updated}件`)
  if ((result.unchanged ?? 0)  > 0) parts.push(`変更なし${result.unchanged}件`)
  if ((result.merged ?? 0)     > 0) parts.push(`ファイル内の重複${result.merged}行を統合`)
  // 同名・別コードは「重複」と言い切れない。別商品が入らなかった可能性として別に出す。
  if ((result.codeCollisions ?? 0) > 0) parts.push(`同名・別コード${result.codeCollisions}行は未取込`)
  if ((result.metaRows ?? 0)   > 0) parts.push(`小計・見出しらしい${result.metaRows}行を除外`)
  if ((result.skipped ?? 0)    > 0) parts.push(`${result.skipped}行を除外`)
  // 読めなかった欄は行ごと捨てずに残している。黙って残すと、直したつもりの値が
  // 変わっていない理由が分からなくなるので、取込後の1行にも必ず出す。
  if ((result.unreadable ?? 0) > 0) parts.push(`${result.unreadable}件は値が読めず未変更`)
  if ((result.restoredTags ?? 0) > 0) parts.push(`分け方を${result.restoredTags}品目復元`)
  const head = `${parts.join(' / ')}。登録${result.count}件になりました`

  if ((result.truncated ?? 0) > 0) {
    ax.hooks.onUpgrade(`無料プランは${FREE_ITEM_LIMIT}品目まで登録できます。${result.truncated}件が上限を超えたため取り込まれませんでした。`)
    return { type: 'warning', msg: `${head}（${result.truncated}件は無料プラン上限超過のため未取込）` }
  }
  return { type: 'success', msg: head }
}

function openPreview(ax: SettingsImportAx, src: PreviewSource) {
  ax.status.value        = null
  ax.previewSource.value = src
}

function onPreviewImported(ax: SettingsImportAx, result: ImportResult) {
  const src = ax.previewSource.value
  ax.previewSource.value = null
  ax.status.value = _importResultStatus(ax, result)
  ax.savedRecipe.value = ''
  // レシピで読んだファイルは訊かない（もう保存されている）
  if (src?.recipeShape && !src?.matchedRecipe) {
    // PDF由来なら「紙を表にした作り方」も同じレシピへ。次に同じ紙が来たら問いが出ない
    const shape = src.pdf?.grid
      ? { ...src.recipeShape, pdfFp: src.pdf.fp, grid: src.pdf.grid }
      : src.recipeShape
    ax.askRecipe.value  = { shape, filename: src.filename }
    ax.recipeName.value = suggestRecipeName(src.filename)
  } else {
    ax.askRecipe.value = null
  }
}

function confirmSaveRecipe(ax: SettingsImportAx) {
  if (!ax.askRecipe.value) return
  const rec = saveRecipe({ ...ax.askRecipe.value.shape, name: ax.recipeName.value.trim() || '無題のレシピ' })
  ax.savedRecipe.value = rec.name
  ax.askRecipe.value   = null
  ax.recipes.value     = listRecipes()
}

function removeRecipe(ax: SettingsImportAx, id: string) {
  deleteRecipe(id)
  ax.recipes.value = listRecipes()
}

// 取込確認画面が解析に失敗したとき、その内容をそのまま列指定インポートへ渡す。
// 元のPDFも一緒に戻す（当て直す場面でこそ、紙を見たくなる）。
function onPreviewMapColumns(ax: SettingsImportAx, { csvText, filename }: { csvText: string; filename: string }) {
  const file = ax.previewSource.value?.pdfFile ?? null
  const pdf  = ax.previewSource.value?.pdf ?? null
  ax.previewSource.value = null
  openMapperFromText(ax, csvText, filename, { pdfFile: file, pdf })
}

// PDF/Excel変換画面からの受け皿。
// Excel は File のまま受けてここでCSVへ変換し、PDF は既に表へ均された状態で届く。
function onImporterMapColumns(ax: SettingsImportAx, payload: ImporterMapPayload | null | undefined) {
  onImporterClose(ax)
  if (payload?.file) { openMapper(ax, payload.file); return }
  if (!payload?.csvText) return
  openMapperFromText(ax, payload.csvText, payload.filename ?? '',
                     { pdfFile: payload.pdfFile ?? null, pdf: payload.pdf ?? null, pdfPages: payload.pdfPages ?? [] })
}

function onUndoImport(ax: SettingsImportAx) {
  if (!ax.undoLastImport()) return
  ax.status.value = { type: 'success', msg: '取込前の品目に戻しました' }
}

// ── ファイル読み込み ────────────────────────────────────────────────────────
// 取込は形式を問わず列指定フローを1本通す。推奨フォーマットだけ別の道にすると、
// 通った道でその後の画面が変わり、「前はこうだった」が次に効かない。
// 同じ形を一度通せばレシピが当たるので、2回目からは問いが1つも出ない。
// PDFだけは先にページを解析しないと列が取れないため、専用画面を挟む。
function handleFile(ax: SettingsImportAx, file: File | null | undefined, { fromRecipe = false } = {}) {
  if (!file) return

  const isPdf   = /\.pdf$/i.test(file.name)
  const isTable = /\.(csv|txt|xlsx|xls)$/i.test(file.name)

  if (!isPdf && !isTable) {
    ax.status.value = { type: 'error', msg: 'CSV / PDF / Excel ファイルを選択してください' }
    return
  }

  if (isPdf) {
    ax.status.value       = null
    ax.importerFile.value = file
    ax.showImporter.value = true
    return
  }

  openMapper(ax, file, { fromRecipe })
}

// 解析済みのテキストから直接マッピング画面を開く（取込確認画面からの受け皿）。
// ファイルを読み直さないので、確認画面が見ていた内容と同じものを列指定できる。
function openMapperFromText(ax: SettingsImportAx, csvText: string, filename = '',
                            { pdfFile = null, pdf = null, pdfPages = [] }: { pdfFile?: File | null, pdf?: PdfShape | null, pdfPages?: unknown[] } = {}) {
  ax.mapperCsvText.value      = csvText
  ax.mapperFilename.value     = filename
  ax.mapperPdfFile.value      = pdfFile
  ax.mapperPdf.value          = pdf
  ax.mapperPdfPages.value     = pdfPages ?? []
  ax.mapperExpectRecipe.value = false
  ax.showMapper.value         = true
  ax.status.value             = null
}

/**
 * 列指定から「表にする画面」へ戻る。
 *
 * 人から見ると 枚数 → 表 → 見出しの行 は一続きの流れなので、3つめだけ行き止まりに
 * しない。PDFを開き直さずに戻れるよう、均したあとのトークンを持っておく。
 */
function backToGrid(ax: SettingsImportAx) {
  if (!ax.mapperPdfFile.value || !ax.mapperPdfPages.value.length) return
  ax.showMapper.value   = false
  ax.showGridBack.value = true
}

function onGridBackReady(ax: SettingsImportAx, { csvText, grid }: { csvText: string; grid: PdfGrid }) {
  ax.showGridBack.value  = false
  ax.mapperCsvText.value = csvText
  ax.mapperPdf.value     = { ...(ax.mapperPdf.value ?? {}), grid }
  ax.showMapper.value    = true
}

async function openMapper(ax: SettingsImportAx, file: File, { fromRecipe = false } = {}) {
  const isExcel = /\.(xlsx|xls)$/i.test(file.name)
  try {
    if (isExcel) assertSpreadsheetFile(file)
    ax.mapperCsvText.value      = await runBusy('ファイルを読み込み中…', async () =>
      isExcel ? await excelToCsv(await file.arrayBuffer()) : await file.text())
    ax.mapperFilename.value     = file.name
    ax.mapperPdfFile.value      = null
    ax.mapperPdf.value          = null
    ax.mapperPdfPages.value     = []
    ax.mapperExpectRecipe.value = fromRecipe
    // このアプリが書き出した品目リストなら、列を選ぶ問いを出さずに確認画面へ（2026-10-17）
    const own = ownItemMapping(ax.mapperCsvText.value)
    if (own) {
      openPreview(ax, { origin: 'mapped', csvText: ax.mapperCsvText.value, mapping: own, headerRow: 0, headerNamed: true, filename: file.name })
      ax.status.value = null
      return
    }
    ax.showMapper.value         = true
    ax.status.value             = null
  } catch (err) {
    ax.status.value = { type: 'error', msg: errorMessage(err) }
  }
}

// hasHeader（1行目は見出し／データ）はマッピング画面の**明示的な選択**をそのまま確認画面へ渡す。
// ここで作り直したり既定値で埋めたりすると、画面の説明と実際に取り込む行がずれる。
// 選択されていない（boolean でない）ペイロードは進めない。
function onMapperImported(ax: SettingsImportAx, { mapping, csvText, headerRow, headerNamed, recipeShape, matchedRecipe }: MapperResult) {
  if (typeof headerRow !== 'number') return
  ax.showMapper.value = false
  openPreview(ax, {
    origin: 'mapped', csvText, mapping, headerRow, headerNamed,
    filename: ax.mapperFilename.value, pdfFile: ax.mapperPdfFile.value, pdf: ax.mapperPdf.value,
    recipeShape, matchedRecipe,
  })
}

function onImporterClose(ax: SettingsImportAx) {
  ax.showImporter.value = false
  ax.importerFile.value = null
}

// PDF・Excel の読み取り結果はCSVで渡され、共通の取込確認画面へ流す
function onImporterImported(ax: SettingsImportAx, { csvText }: { csvText: string }) {
  const filename = ax.importerFile.value?.name ?? ''
  onImporterClose(ax)
  openPreview(ax, { origin: 'pdf', csvText, filename })
}

export function useSettingsImport(...args: Parameters<typeof _settingsImportSetup>) {
  const ax = _settingsImportSetup(...args)
  const bind = <A extends unknown[], R>(f: (ax: SettingsImportAx, ...a: A) => R) => (...a: A): R => f(ax, ...a)
  return {
    status: ax.status, importUndoAvailable: ax.importUndoAvailable, onUndoImport: bind(onUndoImport), onRestoreFile: bind(onRestoreFile),
    handleFile: bind(handleFile), showImporter: ax.showImporter, importerFile: ax.importerFile, onImporterClose: bind(onImporterClose),
    onImporterImported: bind(onImporterImported), onImporterMapColumns: bind(onImporterMapColumns), showMapper: ax.showMapper,
    mapperCsvText: ax.mapperCsvText, mapperFilename: ax.mapperFilename, mapperPdfFile: ax.mapperPdfFile, mapperPdf: ax.mapperPdf,
    mapperPdfPages: ax.mapperPdfPages, mapperExpectRecipe: ax.mapperExpectRecipe, showGridBack: ax.showGridBack, backToGrid: bind(backToGrid),
    onGridBackReady: bind(onGridBackReady), onMapperImported: bind(onMapperImported), previewSource: ax.previewSource,
    onPreviewImported: bind(onPreviewImported), onPreviewMapColumns: bind(onPreviewMapColumns), askRecipe: ax.askRecipe,
    recipeName: ax.recipeName, savedRecipe: ax.savedRecipe, recipes: ax.recipes, recipeNames: ax.recipeNames,
    confirmSaveRecipe: bind(confirmSaveRecipe), removeRecipe: bind(removeRecipe),
  }
}
