import {
  assertSpreadsheetByteLength,
  SPREADSHEET_PARSE_TIMEOUT_MS,
  type SpreadsheetMode,
} from './spreadsheetImport.js'

/** 解析する Web Worker のうち、ここで使うところ（テストで差し替える） */
export interface SpreadsheetWorkerLike {
  onmessage: ((event: MessageEvent) => void) | null
  onerror: ((event: ErrorEvent) => void) | null
  postMessage(message: unknown, transfer: Transferable[]): void
  terminate(): void
}

/** Worker の返事（{ ok: true, result } か { ok: false, error }）。外からの入力なので unknown から読む */
function readReply(data: unknown): { ok: true, result: unknown } | { ok: false, error: string } {
  const d = typeof data === 'object' && data !== null ? data : {}
  if ('ok' in d && d.ok) return { ok: true, result: 'result' in d ? d.result : undefined }
  const error = 'error' in d && d.error ? String(d.error) : ''
  return { ok: false, error: error || 'Excelファイルを解析できませんでした' }
}

export function parseSpreadsheetInWorker(
  arrayBuffer: ArrayBuffer,
  mode: SpreadsheetMode,
  { workerFactory = createSpreadsheetWorker, timeoutMs = SPREADSHEET_PARSE_TIMEOUT_MS }:
    { workerFactory?: () => SpreadsheetWorkerLike, timeoutMs?: number } = {},
): Promise<unknown> {
  assertSpreadsheetByteLength(arrayBuffer?.byteLength)

  return new Promise((resolve, reject) => {
    let worker: SpreadsheetWorkerLike
    try {
      worker = workerFactory()
    } catch (_) {
      reject(new Error('このブラウザでは安全なExcel解析を利用できません'))
      return
    }
    let settled = false

    const finish = <T,>(callback: (v: T) => void, value: T): void => {
      if (settled) return
      settled = true
      clearTimeout(timer)
      worker.terminate()
      callback(value)
    }

    const timer = setTimeout(() => {
      finish(reject, new Error(`Excelの解析が${Math.ceil(timeoutMs / 1000)}秒を超えたため中止しました`))
    }, timeoutMs)

    worker.onmessage = event => {
      const reply = readReply(event.data)
      if (reply.ok) finish(resolve, reply.result)
      else finish(reject, new Error(reply.error))
    }
    worker.onerror = () => finish(reject, new Error('Excelファイルを解析できませんでした'))
    worker.postMessage({ arrayBuffer, mode }, [arrayBuffer])
  })
}

export function createSpreadsheetWorker(): Worker {
  return new Worker(
    new URL('../workers/spreadsheetImport.worker.ts', import.meta.url),
    { type: 'module' },
  )
}
