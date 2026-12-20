// @vitest-environment node
// ↑ ブラウザの機能を使わないテスト。jsdom の用意を省いて速く回す（関門の時間）
import { afterEach, describe, expect, it, vi } from 'vitest'
import { parseSpreadsheetInWorker } from './spreadsheetWorkerClient.js'

afterEach(() => {
  vi.useRealTimers()
})

describe('spreadsheetWorkerClient', () => {
  it('Workerの解析結果を返し、終了処理を行う', async () => {
    class SuccessWorker {
      static instance
      constructor() {
        SuccessWorker.instance = this
        this.terminate = vi.fn()
      }
      postMessage() {
        queueMicrotask(() => this.onmessage({ data: { ok: true, result: '品目名\nトマト' } }))
      }
    }

    await expect(parseSpreadsheetInWorker(new ArrayBuffer(16), 'csv', {
      workerFactory: () => new SuccessWorker(),
      timeoutMs: 50,
    })).resolves.toContain('トマト')
    expect(SuccessWorker.instance.terminate).toHaveBeenCalledOnce()
  })

  it('制限時間を超えたWorkerを強制終了する', async () => {
    vi.useFakeTimers()
    class HungWorker {
      static instance
      constructor() {
        HungWorker.instance = this
        this.terminate = vi.fn()
      }
      postMessage() {}
    }

    const result = parseSpreadsheetInWorker(new ArrayBuffer(16), 'rows', {
      workerFactory: () => new HungWorker(),
      timeoutMs: 100,
    })
    const rejection = expect(result).rejects.toThrow('1秒を超えたため中止')
    await vi.advanceTimersByTimeAsync(100)
    await rejection
    expect(HungWorker.instance.terminate).toHaveBeenCalledOnce()
  })

  // 返事を1つ返すだけの Worker
  const replying = (data, how = 'message') => () => ({
    terminate: vi.fn(),
    postMessage() {
      queueMicrotask(() => (how === 'error' ? this.onerror({}) : this.onmessage({ data })))
    },
  })

  it('解析できなかったら Worker が伝えた理由で失敗する', async () => {
    await expect(parseSpreadsheetInWorker(new ArrayBuffer(16), 'rows', {
      workerFactory: replying({ ok: false, error: 'Excelファイルは5MB以下にしてください' }),
    })).rejects.toThrow('Excelファイルは5MB以下にしてください')
  })

  it('理由の無い失敗・形の崩れた返事は、決まった文で失敗する', async () => {
    for (const data of [{ ok: false }, null, 'x', { result: 1 }]) {
      await expect(parseSpreadsheetInWorker(new ArrayBuffer(16), 'rows', { workerFactory: replying(data) }))
        .rejects.toThrow('Excelファイルを解析できませんでした')
    }
  })

  it('Worker が落ちたら失敗する', async () => {
    await expect(parseSpreadsheetInWorker(new ArrayBuffer(16), 'rows', {
      workerFactory: replying(null, 'error'),
    })).rejects.toThrow('Excelファイルを解析できませんでした')
  })

  it('大きすぎるファイルは Worker を起こさずに断る', async () => {
    const factory = vi.fn()
    expect(() => parseSpreadsheetInWorker(new ArrayBuffer(5 * 1024 * 1024 + 1), 'rows', { workerFactory: factory }))
      .toThrow('Excelファイルは5MB以下にしてください')
    expect(factory).not.toHaveBeenCalled()
  })

  it('Web Worker非対応環境ではfail-closedにする', async () => {
    await expect(parseSpreadsheetInWorker(new ArrayBuffer(16), 'rows', {
      workerFactory: () => { throw new Error('unsupported') },
    })).rejects.toThrow('安全なExcel解析を利用できません')
  })
})
