/**
 * 棚卸記入表（PDF・Excel）から品目を読む画面（`PdfImporterModal.vue`）の中身。
 *
 * 読み方の順番は「表の作り方まで覚えたレシピ → 列の位置を覚えたレシピ → 自動の読み取り → 列指定へ」。
 * どこで当たったかを文言で知らせる。画面は見せ方だけを持つ（REF-001 で分けた）。
 */
import { ref, onMounted } from 'vue'
import { assertSpreadsheetFile, parseExcelFile, parsePdfFile, itemsToConfigCSV,
         type PdfPageTokens } from './usePdfImporter.js'
import { extractRows, type PdfColumn } from '../utils/pdfTableParser.js'
import { matchRecipe, matchPdfGridRecipe, fingerprintPdf } from './importRecipes.js'
import { pdfPagesToTable, rowsToCsv } from '../utils/pdfGrid.js'
import { toGridRecipe } from './usePdfGridSetup.js'
import type { ConfigCsvItem } from '../utils/itemAliasCsv.js'
import { isRecord } from './configShape.js'

export interface ImporterStatus { type: 'success' | 'error', msg: string }

/** 列指定の画面へ渡すもの。Excel はファイルのまま、PDF は表に均した CSV と作り方 */
export type MapColumnsPayload =
  | { file: File }
  | { csvText: string, filename: string, pdfFile: File | null, pdf: { fp: unknown, grid?: GridShape }, pdfPages: PdfPageTokens[] }

/** 表の作り方（中身は PdfGridSetup が決める。ここでは運ぶだけ） */
export type GridShape = Record<string, unknown>

export interface ImportedPayload { csvText: string, count: number }

/** 列の位置を覚えたレシピ（保存先から読むので、使う形へ絞る） */
interface PdfProfile { name: string, columns: PdfColumn[], fromY: number | undefined }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const num = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

function asProfile(v: unknown): PdfProfile | null {
  if (!isObj(v)) return null
  const columns = Array.isArray(v.columns)
    ? v.columns.flatMap((c: unknown): PdfColumn[] => {
        if (!isObj(c) || typeof c.field !== 'string') return []
        const x = num(c.x)
        return x === undefined ? [] : [{ field: c.field, x }]
      })
    : []
  return { name: String(v.name ?? ''), columns, fromY: num(v.fromY) }
}

/** 投げられたものの name・message（Error でないものも来る） */
function errField(e: unknown, key: 'name' | 'message'): string {
  if (!isRecord(e) || !(key in e)) return ''
  return String(e[key])
}

/** 状態と、使う他の composable */
function _pdfImporterModalSetup(props: { initialFile: File | null },
  { close, imported, mapColumns }: {
    close: () => void
    imported: (p: ImportedPayload) => void
    mapColumns: (p: MapColumnsPayload) => void
  },) {
  const dragging    = ref(false)
  const status      = ref<ImporterStatus | null>(null)
  const loading     = ref(false)
  const pdfProgress = ref<{ current: number, total: number } | null>(null)
  const abortCtrl   = ref<AbortController | null>(null)
  const preview     = ref<ConfigCsvItem[]>([])
  const groupMap    = ref<Record<string, number>>({})   // { カテゴリ: 件数 }
  const debugLines  = ref<string[]>([])     // PDF解析失敗時のraw行
  const showDetail  = ref(false)  // true=詳細一覧, false=カテゴリ集計
  const pdfPages    = ref<PdfPageTokens[]>([])     // レシピ自動照合用のrawトークン
  const pdfFile     = ref<File | null>(null)   // 手動マッピングでPDF実物を描画するための File
  const excelFile   = ref<File | null>(null)   // 列指定インポートへ引き渡すための Excel File
  const gridOpen    = ref(false)   // PDF → 表 → いつもの列指定（既定の道）
  const gridInitial = ref<unknown>(null)    // 当たったレシピの「表の作り方」（問いを飛ばす）
  const pdfFp       = ref<ReturnType<typeof fingerprintPdf> | null>(null)    // この紙の指紋。取込後にレシピへ一緒に残す
  return {
    props, close, imported, mapColumns, dragging, status, loading, pdfProgress, abortCtrl, preview, groupMap, debugLines, showDetail,
    pdfPages, pdfFile, excelFile, gridOpen, gridInitial, pdfFp,
  }
}
type PdfImporterModalAx = ReturnType<typeof _pdfImporterModalSetup>

// Excel は自動解析だけに頼らない。業者フォーマットにも自作テンプレートにも当たらない
// ファイルは「読めません」で行き止まりになるため、列指定インポート（ImportMapper）へ
// そのまま渡せるようにする。変換は呼び出し側（SettingsModal）が行う。
function useColumnMapper(ax: PdfImporterModalAx): void {
  if (!ax.excelFile.value) return
  ax.mapColumns({ file: ax.excelFile.value })
}

// PDFは「表」に均してから、CSV・Excel と同じ列指定画面へ渡す。
// 元のPDFも一緒に渡す（表になったものと紙を見比べられないと、列の当て方に確信が持てない）。
function onGridReady(ax: PdfImporterModalAx, { csvText, grid }: { csvText: string, grid?: GridShape }): void {
  ax.gridOpen.value = false
  ax.mapColumns({
    csvText, filename: ax.pdfFile.value?.name ?? '', pdfFile: ax.pdfFile.value,
    // 「この表の作り方」と紙の指紋。取込後、列の対応づけと**1枚のレシピ**にまとまる
    pdf: { fp: ax.pdfFp.value, grid },
    // 表に均したあとのトークン。列指定から**表の画面へ戻れる**ようにするために渡す
    // （ここで渡さないと、戻るたびにPDFを開き直すことになる）
    pdfPages: ax.pdfPages.value,
  })
}

function cancelPdf(ax: PdfImporterModalAx): void {
  ax.abortCtrl.value?.abort()
}

// 保存済みレシピをページ全体に適用（同一フォーマットの再取込を自動化）
function applyProfile(profile: PdfProfile, pages: readonly PdfPageTokens[]): ConfigCsvItem[] {
  const all: ConfigCsvItem[] = []
  for (const pg of pages) all.push(...extractRows(pg.tokens, profile.columns, { fromY: profile.fromY }))
  return all
}

function openGrid(ax: PdfImporterModalAx): void { ax.gridOpen.value = true }

function applyItems(ax: PdfImporterModalAx, items: readonly ConfigCsvItem[]): boolean {
  if (items.length === 0) return false
  ax.preview.value = [...items]
  const gm: Record<string, number> = {}
  for (const { category } of items) {
    const key = category || '（分類なし）'
    gm[key] = (gm[key] ?? 0) + 1
  }
  ax.groupMap.value = gm
  ax.status.value = { type: 'success', msg: `${items.length}件の品目を検出（${Object.keys(gm).length}分類）` }
  return true
}

async function handleFile(ax: PdfImporterModalAx, file: File | null | undefined): Promise<void> {
  if (!file) return
  const isPdf   = /\.pdf$/i.test(file.name)
  const isExcel = /\.(xlsx|xls)$/i.test(file.name)
  if (!isPdf && !isExcel) {
    ax.status.value = { type: 'error', msg: 'PDFまたはExcelファイル（.pdf / .xlsx）を選択してください' }
    return
  }
  _startReading(ax, file, isPdf)
  const ctrl = new AbortController()
  ax.abortCtrl.value = ctrl

  try {
    if (isExcel) assertSpreadsheetFile(file)
    const buf = await file.arrayBuffer()
    if (isPdf) await _readPdf(ax, buf, ctrl)
    else if (!applyItems(ax, await parseExcelFile(buf))) {
      ax.status.value = { type: 'error', msg: '自動では読み取れませんでした。「列を指定して取り込む」でお試しください' }
    }
  } catch (err) {
    if (errField(err, 'name') === 'AbortError') {
      ax.status.value = { type: 'error', msg: 'キャンセルしました' }
    } else {
      ax.status.value = { type: 'error', msg: `読み込みエラー: ${errField(err, 'message')}` }
    }
  } finally {
    ax.loading.value     = false
    ax.pdfProgress.value = null
    ax.abortCtrl.value   = null
  }
}

/** 読み始める前に、前のファイルの結果を消す（PDF なら PDF、でなければ Excel として持つ） */
function _startReading(ax: PdfImporterModalAx, file: File, isPdf: boolean): void {
  ax.status.value     = null
  ax.preview.value    = []
  ax.debugLines.value = []
  ax.showDetail.value = false
  ax.pdfProgress.value = null
  ax.pdfPages.value   = []
  ax.pdfFile.value    = isPdf ? file : null
  ax.excelFile.value  = isPdf ? null : file
  ax.loading.value    = true
}

/** PDF を読んで、表の作り方のレシピ → 保存した読み方 → 自動の順に当てる */
async function _readPdf(ax: PdfImporterModalAx, buf: ArrayBuffer, ctrl: AbortController): Promise<void> {
  const { items, debugLines: dl, pages } = await parsePdfFile(buf, {
    signal: ctrl.signal,
    onProgress: (p) => { ax.pdfProgress.value = p },
  })
  ax.pdfPages.value = pages || []
  const firstPage = ax.pdfPages.value[0]
  ax.pdfFp.value = firstPage ? fingerprintPdf(firstPage.tokens) : null
  if (_byGridRecipe(ax)) return

  // 保存済みレシピがあれば優先適用（同一フォーマットの再取込を自動化）
  const profile = ax.pdfPages.value.length ? asProfile(matchRecipe(ax.pdfFp.value)) : null
  const byProfile = profile ? applyProfile(profile, ax.pdfPages.value) : []
  if (profile && byProfile.length && applyItems(ax, byProfile)) {
    ax.status.value = { type: 'success', msg: `レシピ「${profile.name}」で${byProfile.length}件を検出` }
  } else if (!applyItems(ax, items)) {
    ax.debugLines.value = dl
    if (ax.pdfPages.value.length) {
      ax.status.value = { type: 'error', msg: '自動では読み取れませんでした。「列を指定して取り込む」でお試しください' }
      ax.gridOpen.value = true
    } else {
      ax.status.value = { type: 'error', msg: '品目が見つかりませんでした。下記の解析結果を確認してください' }
    }
  }
}

/** 表の作り方まで覚えているレシピが当たったら、問いを出さずにそのまま列指定へ渡す。渡したら true */
function _byGridRecipe(ax: PdfImporterModalAx): boolean {
  const gridRec: unknown = ax.pdfFp.value ? matchPdfGridRecipe(ax.pdfFp.value) : null
  if (!isObj(gridRec)) return false
  const grid = isObj(gridRec.grid) ? gridRec.grid : undefined
  const opts = toGridRecipe(grid)
  const built = pdfPagesToTable(ax.pdfPages.value, { ...opts, rowFactor: opts?.rowFactor ?? undefined })
  ax.gridInitial.value = grid   // 作り直せなかったら、その作り方を初期値にして訊く
  if (built.rows.length < 2) return false
  onGridReady(ax, { csvText: rowsToCsv(built.rows), grid })
  return true
}

function onDrop(ax: PdfImporterModalAx, e: DragEvent): void { ax.dragging.value = false; void handleFile(ax, e.dataTransfer?.files[0]) }

function onFileChange(ax: PdfImporterModalAx, e: Event): void {
  const input = e.target
  void handleFile(ax, input instanceof HTMLInputElement ? input.files?.[0] : null)
}

// 読み取り結果は品目マスタへ直接は書かない。CSVへ変換して取込確認画面へ渡し、
// 追加・更新の件数と差分を見せてから確定させる（S6）。
function onImport(ax: PdfImporterModalAx): void {
  try {
    ax.imported({ csvText: itemsToConfigCSV(ax.preview.value), count: ax.preview.value.length })
    ax.close()
  } catch (err) {
    ax.status.value = { type: 'error', msg: errField(err, 'message') }
  }
}

export function usePdfImporterModal(...args: Parameters<typeof _pdfImporterModalSetup>) {
  const ax = _pdfImporterModalSetup(...args)
  const bind = <A extends unknown[], R>(f: (ax: PdfImporterModalAx, ...a: A) => R) => (...a: A): R => f(ax, ...a)
  // 起動時に事前ファイルが渡されていれば自動で処理開始
  onMounted(() => {
    if (ax.props.initialFile) void handleFile(ax, ax.props.initialFile)
  })
  return {
    dragging: ax.dragging, status: ax.status, loading: ax.loading, pdfProgress: ax.pdfProgress, preview: ax.preview, groupMap: ax.groupMap,
    debugLines: ax.debugLines, showDetail: ax.showDetail, pdfPages: ax.pdfPages, pdfFile: ax.pdfFile, excelFile: ax.excelFile,
    gridOpen: ax.gridOpen, gridInitial: ax.gridInitial, useColumnMapper: bind(useColumnMapper), onGridReady: bind(onGridReady),
    cancelPdf: bind(cancelPdf), openGrid: bind(openGrid), onDrop: bind(onDrop), onFileChange: bind(onFileChange), onImport: bind(onImport),
  }
}
