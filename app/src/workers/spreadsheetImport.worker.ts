import { parseSpreadsheetBuffer } from '../utils/spreadsheetImport.js'

// 画面から届くのは { arrayBuffer, mode }。外からの入力なので unknown で受けて絞る
self.onmessage = (event: MessageEvent<unknown>) => {
  try {
    const data = typeof event.data === 'object' && event.data !== null ? event.data : {}
    const buf = 'arrayBuffer' in data && data.arrayBuffer instanceof ArrayBuffer ? data.arrayBuffer : undefined
    const result = parseSpreadsheetBuffer(buf, 'mode' in data ? data.mode : undefined)
    self.postMessage({ ok: true, result })
  } catch (error) {
    const msg = error instanceof Error ? error.message : ''
    self.postMessage({ ok: false, error: msg || 'Excelファイルを解析できませんでした' })
  }
}
