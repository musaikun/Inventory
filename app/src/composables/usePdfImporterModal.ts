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
  if (typeof e !== 'object' || e === null || !(key in e)) return ''
  return String((e as Record<string, unknown>)[key])
}

export function usePdfImporterModal(
  props: { initialFile: File | null },
  { close, imported, mapColumns }: {
    close: () => void
    imported: (p: ImportedPayload) => void
    mapColumns: (p: MapColumnsPayload) => void
  },
) {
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

  // Excel は自動解析だけに頼らない。業者フォーマットにも自作テンプレートにも当たらない
  // ファイルは「読めません」で行き止まりになるため、列指定インポート（ImportMapper）へ
  // そのまま渡せるようにする。変換は呼び出し側（SettingsModal）が行う。
  function useColumnMapper(): void {
    if (!excelFile.value) return
    mapColumns({ file: excelFile.value })
  }

  // PDFは「表」に均してから、CSV・Excel と同じ列指定画面へ渡す。
  // 元のPDFも一緒に渡す（表になったものと紙を見比べられないと、列の当て方に確信が持てない）。
  function onGridReady({ csvText, grid }: { csvText: string, grid?: GridShape }): void {
    gridOpen.value = false
    mapColumns({
      csvText, filename: pdfFile.value?.name ?? '', pdfFile: pdfFile.value,
      // 「この表の作り方」と紙の指紋。取込後、列の対応づけと**1枚のレシピ**にまとまる
      pdf: { fp: pdfFp.value, grid },
      // 表に均したあとのトークン。列指定から**表の画面へ戻れる**ようにするために渡す
      // （ここで渡さないと、戻るたびにPDFを開き直すことになる）
      pdfPages: pdfPages.value,
    })
  }

  function cancelPdf(): void {
    abortCtrl.value?.abort()
  }

  // 保存済みレシピをページ全体に適用（同一フォーマットの再取込を自動化）
  function applyProfile(profile: PdfProfile, pages: readonly PdfPageTokens[]): ConfigCsvItem[] {
    const all: ConfigCsvItem[] = []
    for (const pg of pages) all.push(...extractRows(pg.tokens, profile.columns, { fromY: profile.fromY }))
    return all
  }

  function openGrid(): void { gridOpen.value = true }

  function applyItems(items: readonly ConfigCsvItem[]): boolean {
    if (items.length === 0) return false
    preview.value = [...items]
    const gm: Record<string, number> = {}
    for (const { category } of items) {
      const key = category || '（分類なし）'
      gm[key] = (gm[key] ?? 0) + 1
    }
    groupMap.value = gm
    status.value = { type: 'success', msg: `${items.length}件の品目を検出（${Object.keys(gm).length}分類）` }
    return true
  }

  async function handleFile(file: File | null | undefined): Promise<void> {
    if (!file) return
    const isPdf   = file.name.match(/\.pdf$/i)
    const isExcel = file.name.match(/\.(xlsx|xls)$/i)
    if (!isPdf && !isExcel) {
      status.value = { type: 'error', msg: 'PDFまたはExcelファイル（.pdf / .xlsx）を選択してください' }
      return
    }
    status.value     = null
    preview.value    = []
    debugLines.value = []
    showDetail.value = false
    pdfProgress.value = null
    pdfPages.value   = []
    pdfFile.value    = isPdf ? file : null
    excelFile.value  = isExcel ? file : null
    loading.value    = true

    const ctrl = new AbortController()
    abortCtrl.value = ctrl

    try {
      if (isExcel) assertSpreadsheetFile(file)
      const buf = await file.arrayBuffer()
      if (isPdf) {
        const { items, debugLines: dl, pages } = await parsePdfFile(buf, {
          signal: ctrl.signal,
          onProgress: (p) => { pdfProgress.value = p },
        })
        pdfPages.value = pages || []
        const firstPage = pdfPages.value[0]
        pdfFp.value = firstPage ? fingerprintPdf(firstPage.tokens) : null

        // 表の作り方まで覚えているレシピが当たったら、問いを出さずにそのまま列指定へ渡す
        const gridRec: unknown = pdfFp.value ? matchPdfGridRecipe(pdfFp.value) : null
        const grid = isObj(gridRec) && isObj(gridRec.grid) ? gridRec.grid : undefined
        if (isObj(gridRec)) {
          const opts = toGridRecipe(grid)
          const built = pdfPagesToTable(pdfPages.value, { ...opts, rowFactor: opts?.rowFactor ?? undefined })
          if (built.rows.length >= 2) {
            gridInitial.value = grid
            onGridReady({ csvText: rowsToCsv(built.rows), grid })
            return
          }
          gridInitial.value = grid   // 作り直せなかったら、その作り方を初期値にして訊く
        }

        // 保存済みレシピがあれば優先適用（同一フォーマットの再取込を自動化）
        const profile = pdfPages.value.length ? asProfile(matchRecipe(pdfFp.value)) : null
        const byProfile = profile ? applyProfile(profile, pdfPages.value) : []
        if (profile && byProfile.length && applyItems(byProfile)) {
          status.value = { type: 'success', msg: `レシピ「${profile.name}」で${byProfile.length}件を検出` }
        } else if (!applyItems(items)) {
          debugLines.value = dl
          if (pdfPages.value.length) {
            status.value = { type: 'error', msg: '自動では読み取れませんでした。「列を指定して取り込む」でお試しください' }
            gridOpen.value = true
          } else {
            status.value = { type: 'error', msg: '品目が見つかりませんでした。下記の解析結果を確認してください' }
          }
        }
      } else {
        const items = await parseExcelFile(buf)
        if (!applyItems(items)) {
          status.value = { type: 'error', msg: '自動では読み取れませんでした。「列を指定して取り込む」でお試しください' }
        }
      }
    } catch (err) {
      if (errField(err, 'name') === 'AbortError') {
        status.value = { type: 'error', msg: 'キャンセルしました' }
      } else {
        status.value = { type: 'error', msg: `読み込みエラー: ${errField(err, 'message')}` }
      }
    } finally {
      loading.value     = false
      pdfProgress.value = null
      abortCtrl.value   = null
    }
  }

  function onDrop(e: DragEvent): void { dragging.value = false; void handleFile(e.dataTransfer?.files[0]) }
  function onFileChange(e: Event): void {
    const input = e.target
    void handleFile(input instanceof HTMLInputElement ? input.files?.[0] : null)
  }

  // 起動時に事前ファイルが渡されていれば自動で処理開始
  onMounted(() => {
    if (props.initialFile) void handleFile(props.initialFile)
  })

  // 読み取り結果は品目マスタへ直接は書かない。CSVへ変換して取込確認画面へ渡し、
  // 追加・更新の件数と差分を見せてから確定させる（S6）。
  function onImport(): void {
    try {
      imported({ csvText: itemsToConfigCSV(preview.value), count: preview.value.length })
      close()
    } catch (err) {
      status.value = { type: 'error', msg: errField(err, 'message') }
    }
  }

  return {
    dragging, status, loading, pdfProgress, preview, groupMap, debugLines, showDetail,
    pdfPages, pdfFile, excelFile, gridOpen, gridInitial,
    useColumnMapper, onGridReady, cancelPdf, openGrid, onDrop, onFileChange, onImport,
  }
}
