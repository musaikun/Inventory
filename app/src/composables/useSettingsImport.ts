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

export function useSettingsImport(hooks: SettingsImportHooks) {
  async function onRestoreFile(file: File) {
    const isExcel = /\.(xlsx|xls)$/i.test(file.name)
    try {
      if (isExcel) assertSpreadsheetFile(file)
      // Excelは表へ変換してから読む。大きいファイルでは数秒かかる
      const csvText = await runBusy('ファイルを読み込み中…', async () =>
        isExcel ? await excelToCsv(await file.arrayBuffer()) : await file.text())
      const rows = parseResultCSV(csvText)
      hooks.onRestore(rows)
      hooks.onClose()
    } catch (err) {
      status.value = { type: 'error', msg: errorMessage(err) }
    }
  }

  // 取込結果のメッセージ。何が増えて何が変わったかを件数で示す。
  // Free上限で取り込めなかった分があれば必ず知らせる（黙って切らない）。
  function _importResultStatus(result: ImportResult): ImportStatus {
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
      hooks.onUpgrade(`無料プランは${FREE_ITEM_LIMIT}品目まで登録できます。${result.truncated}件が上限を超えたため取り込まれませんでした。`)
      return { type: 'warning', msg: `${head}（${result.truncated}件は無料プラン上限超過のため未取込）` }
    }
    return { type: 'success', msg: head }
  }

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

  function openPreview(src: PreviewSource) {
    status.value        = null
    previewSource.value = src
  }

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

  function onPreviewImported(result: ImportResult) {
    const src = previewSource.value
    previewSource.value = null
    status.value = _importResultStatus(result)
    savedRecipe.value = ''
    // レシピで読んだファイルは訊かない（もう保存されている）
    if (src?.recipeShape && !src?.matchedRecipe) {
      // PDF由来なら「紙を表にした作り方」も同じレシピへ。次に同じ紙が来たら問いが出ない
      const shape = src.pdf?.grid
        ? { ...src.recipeShape, pdfFp: src.pdf.fp, grid: src.pdf.grid }
        : src.recipeShape
      askRecipe.value  = { shape, filename: src.filename }
      recipeName.value = suggestRecipeName(src.filename)
    } else {
      askRecipe.value = null
    }
  }
  function confirmSaveRecipe() {
    if (!askRecipe.value) return
    const rec = saveRecipe({ ...askRecipe.value.shape, name: recipeName.value.trim() || '無題のレシピ' })
    savedRecipe.value = rec.name
    askRecipe.value   = null
    recipes.value     = listRecipes()
  }
  function removeRecipe(id: string) {
    deleteRecipe(id)
    recipes.value = listRecipes()
  }

  // 取込確認画面が解析に失敗したとき、その内容をそのまま列指定インポートへ渡す。
  // 元のPDFも一緒に戻す（当て直す場面でこそ、紙を見たくなる）。
  function onPreviewMapColumns({ csvText, filename }: { csvText: string; filename: string }) {
    const file = previewSource.value?.pdfFile ?? null
    const pdf  = previewSource.value?.pdf ?? null
    previewSource.value = null
    openMapperFromText(csvText, filename, file, pdf)
  }

  // PDF/Excel変換画面からの受け皿。
  // Excel は File のまま受けてここでCSVへ変換し、PDF は既に表へ均された状態で届く。
  function onImporterMapColumns(payload: ImporterMapPayload | null | undefined) {
    onImporterClose()
    if (payload?.file) { openMapper(payload.file); return }
    if (!payload?.csvText) return
    openMapperFromText(payload.csvText, payload.filename ?? '', payload.pdfFile ?? null,
                       payload.pdf ?? null, payload.pdfPages ?? [])
  }
  function onUndoImport() {
    if (!undoLastImport()) return
    status.value = { type: 'success', msg: '取込前の品目に戻しました' }
  }

  // ── ファイル読み込み ────────────────────────────────────────────────────────
  // 取込は形式を問わず列指定フローを1本通す。推奨フォーマットだけ別の道にすると、
  // 通った道でその後の画面が変わり、「前はこうだった」が次に効かない。
  // 同じ形を一度通せばレシピが当たるので、2回目からは問いが1つも出ない。
  // PDFだけは先にページを解析しないと列が取れないため、専用画面を挟む。
  function handleFile(file: File | null | undefined, { fromRecipe = false } = {}) {
    if (!file) return

    const isPdf   = /\.pdf$/i.test(file.name)
    const isTable = /\.(csv|txt|xlsx|xls)$/i.test(file.name)

    if (!isPdf && !isTable) {
      status.value = { type: 'error', msg: 'CSV / PDF / Excel ファイルを選択してください' }
      return
    }

    if (isPdf) {
      status.value       = null
      importerFile.value = file
      showImporter.value = true
      return
    }

    openMapper(file, { fromRecipe })
  }

  // 解析済みのテキストから直接マッピング画面を開く（取込確認画面からの受け皿）。
  // ファイルを読み直さないので、確認画面が見ていた内容と同じものを列指定できる。
  function openMapperFromText(csvText: string, filename = '', pdfFile: File | null = null,
                              pdf: PdfShape | null = null, pdfPages: unknown[] = []) {
    mapperCsvText.value      = csvText
    mapperFilename.value     = filename
    mapperPdfFile.value      = pdfFile
    mapperPdf.value          = pdf
    mapperPdfPages.value     = pdfPages ?? []
    mapperExpectRecipe.value = false
    showMapper.value         = true
    status.value             = null
  }

  /**
   * 列指定から「表にする画面」へ戻る。
   *
   * 人から見ると 枚数 → 表 → 見出しの行 は一続きの流れなので、3つめだけ行き止まりに
   * しない。PDFを開き直さずに戻れるよう、均したあとのトークンを持っておく。
   */
  function backToGrid() {
    if (!mapperPdfFile.value || !mapperPdfPages.value.length) return
    showMapper.value   = false
    showGridBack.value = true
  }
  function onGridBackReady({ csvText, grid }: { csvText: string; grid: PdfGrid }) {
    showGridBack.value  = false
    mapperCsvText.value = csvText
    mapperPdf.value     = { ...(mapperPdf.value ?? {}), grid }
    showMapper.value    = true
  }

  async function openMapper(file: File, { fromRecipe = false } = {}) {
    const isExcel = /\.(xlsx|xls)$/i.test(file.name)
    try {
      if (isExcel) assertSpreadsheetFile(file)
      mapperCsvText.value      = await runBusy('ファイルを読み込み中…', async () =>
        isExcel ? await excelToCsv(await file.arrayBuffer()) : await file.text())
      mapperFilename.value     = file.name
      mapperPdfFile.value      = null
      mapperPdf.value          = null
      mapperPdfPages.value     = []
      mapperExpectRecipe.value = fromRecipe
      // このアプリが書き出した品目リストなら、列を選ぶ問いを出さずに確認画面へ（2026-10-17）
      const own = ownItemMapping(mapperCsvText.value)
      if (own) {
        openPreview({ origin: 'mapped', csvText: mapperCsvText.value, mapping: own, headerRow: 0, headerNamed: true, filename: file.name })
        status.value = null
        return
      }
      showMapper.value         = true
      status.value             = null
    } catch (err) {
      status.value = { type: 'error', msg: errorMessage(err) }
    }
  }

  // hasHeader（1行目は見出し／データ）はマッピング画面の**明示的な選択**をそのまま確認画面へ渡す。
  // ここで作り直したり既定値で埋めたりすると、画面の説明と実際に取り込む行がずれる。
  // 選択されていない（boolean でない）ペイロードは進めない。
  function onMapperImported({ mapping, csvText, headerRow, headerNamed, recipeShape, matchedRecipe }: MapperResult) {
    if (typeof headerRow !== 'number') return
    showMapper.value = false
    openPreview({
      origin: 'mapped', csvText, mapping, headerRow, headerNamed,
      filename: mapperFilename.value, pdfFile: mapperPdfFile.value, pdf: mapperPdf.value,
      recipeShape, matchedRecipe,
    })
  }

  function onImporterClose() {
    showImporter.value = false
    importerFile.value = null
  }

  // PDF・Excel の読み取り結果はCSVで渡され、共通の取込確認画面へ流す
  function onImporterImported({ csvText }: { csvText: string }) {
    const filename = importerFile.value?.name ?? ''
    onImporterClose()
    openPreview({ origin: 'pdf', csvText, filename })
  }

  return {
    status, importUndoAvailable, onUndoImport, onRestoreFile, handleFile,
    // PDF・Excel の画面
    showImporter, importerFile, onImporterClose, onImporterImported, onImporterMapColumns,
    // 列指定・表に戻る
    showMapper, mapperCsvText, mapperFilename, mapperPdfFile, mapperPdf, mapperPdfPages,
    mapperExpectRecipe, showGridBack, backToGrid, onGridBackReady, onMapperImported,
    // 確認画面
    previewSource, onPreviewImported, onPreviewMapColumns,
    // 読み方の保存
    askRecipe, recipeName, savedRecipe, recipes, recipeNames, confirmSaveRecipe, removeRecipe,
  }
}
