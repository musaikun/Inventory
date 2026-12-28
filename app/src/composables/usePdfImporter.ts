// PDF・Excel の取込の入口。PDF は端末内で pdfjs で読む（外部へ送らない）。
// 読み方は役目ごとのファイルにある（REF-001 で分けた）: Excel = utils/excelItems・回した帳票 = utils/pdfRotatedSheet・
// 汎用の表 = utils/pdfTableParser・CSV と別名 = utils/itemAliasCsv
import type { PDFDocumentProxy, PDFPageProxy } from 'pdfjs-dist'
import { parseGenericTable, type PdfProduct } from '../utils/pdfTableParser.js'
import { pdfDocumentOptions } from '../utils/pdfjsOptions.js'
import { parsePdfPageRotated, type RotatedItem } from '../utils/pdfRotatedSheet.js'
import type { GridToken } from '../utils/pdfGridTokens.js'
export { assertSpreadsheetFile } from '../utils/spreadsheetImport.js'
export { excelToCsv, parseExcelFile } from '../utils/excelItems.js'
export { itemsToConfigCSV } from '../utils/itemAliasCsv.js'

type Pdfjs = typeof import('pdfjs-dist/legacy/build/pdf.mjs')

// pdfjs-dist は PDF インポート時のみ動的ロード（初期バンドルから除外）。
// legacy build を使う。6 の通常の build は Safari 18・Chrome 125 以上で、iOS 17 以前の端末では PDF を読めない
let _pdfjs: Pdfjs | null = null
async function _getPdfjs(): Promise<Pdfjs> {
  if (_pdfjs) return _pdfjs
  const lib = await import('pdfjs-dist/legacy/build/pdf.mjs')
  lib.GlobalWorkerOptions.workerSrc = new URL(
    'pdfjs-dist/legacy/build/pdf.worker.min.mjs',
    import.meta.url,
  ).href
  _pdfjs = lib
  return lib
}

// CJK フォント(CIDフォント)のPDFは cMap が無いとテキスト抽出が0件になる。
// cmaps は Vite プラグインで dist/cmaps へ配信（プリキャッシュ対象外）。
function _cMapUrl(): string | undefined {
  try { return new URL('cmaps/', document.baseURI).href } catch { return undefined }
}

// ── PDF テキスト抽出 ──────────────────────────────────────────────────────────
// w（文字の幅）と h（高さ）も持って出る。幅があると列を「開始xの近さ」ではなく**区間の重なり**で
// 束ねられ、折り返した品目名（`豆乳` / `２００ｍｌ`）が別々の列に割れない。高さは
// 「どこまでを同じ行とみなすか」を紙ごとに決めるのに要る（utils/pdfGrid.ts）。
async function getPdfPageItems(page: PDFPageProxy): Promise<GridToken[]> {
  const tc = await page.getTextContent()
  const out: GridToken[] = []
  for (const i of tc.items) {
    if (!('transform' in i)) continue  // 印の区切り（TextMarkedContent）は字を持たない
    const text = (i.str ?? '').trim()
    if (text) out.push({ text, x: Number(i.transform[4]), y: Number(i.transform[5]), w: i.width ?? 0, h: i.height ?? 0 })
  }
  return out
}

/** 1ページ分（表に均す画面へ渡す） */
export interface PdfPageTokens { tokens: GridToken[], rotate: number }

export interface ParsedPdf {
  items: Array<RotatedItem | PdfProduct>
  debugLines: string[]
  pages: PdfPageTokens[]
}

const aborted = (): DOMException => new DOMException('キャンセルされました', 'AbortError')

export async function parsePdfFile(
  arrayBuffer: ArrayBuffer,
  { onProgress, signal }: { onProgress?: (p: { current: number, total: number }) => void, signal?: AbortSignal } = {},
): Promise<ParsedPdf> {
  // PDF は端末内で解析する（外部送信なし）。仕入情報を外に出さないためサーバー送信は行わない。
  const pdfjsLib    = await _getPdfjs()
  const loadingTask = pdfjsLib.getDocument(pdfDocumentOptions(new Uint8Array(arrayBuffer), _cMapUrl()))
  const timeoutId   = setTimeout(() => loadingTask.destroy(), 40000)

  let pdf: PDFDocumentProxy
  try {
    pdf = await loadingTask.promise
  } catch (e) {
    clearTimeout(timeoutId)
    const name = e instanceof Error ? e.name : undefined
    if (name === 'AbortError' || signal?.aborted) throw aborted()
    throw new Error(`PDFの読み込みに失敗しました。ファイルが壊れているか、対応していない形式の可能性があります。(${e instanceof Error ? e.message : undefined})`, { cause: e })
  }
  clearTimeout(timeoutId)

  const items: ParsedPdf['items'] = []
  const debugLines: string[] = []
  const pages: PdfPageTokens[] = []

  for (let p = 1; p <= pdf.numPages; p++) {
    if (signal?.aborted) {
      void loadingTask.destroy()
      throw aborted()
    }

    onProgress?.({ current: p, total: pdf.numPages })

    const page      = await pdf.getPage(p)
    const pageItems = await getPdfPageItems(page)
    pages.push({ tokens: pageItems, rotate: page.rotate })

    if (p === 1) {
      const vp = page.getViewport({ scale: 1 })
      debugLines.push(`pageW=${Math.round(vp.width)} pageH=${Math.round(vp.height)} rotate=${page.rotate}`)
      const sorted = [...pageItems].sort((a, b) => b.y - a.y || a.x - b.x)
      for (const i of sorted.slice(0, 60)) {
        debugLines.push(`x=${String(Math.round(i.x)).padStart(4)}  y=${String(Math.round(i.y)).padStart(4)}  "${i.text}"`)
      }
    }

    // 既知フォーマット（rotate=90帳票）を優先。0件なら汎用パーサーで拾う（rotate=0のみ）
    const rotated = parsePdfPageRotated(pageItems)
    if (rotated.length > 0) {
      items.push(...rotated)
    } else if (page.rotate === 0 || page.rotate === 360) {
      items.push(...parseGenericTable(pageItems))
    }
  }

  // 片付けは読み込みの task から（pdfjs 6 で文書の destroy は無くなった）
  void loadingTask.destroy()
  return { items, debugLines, pages }
}
