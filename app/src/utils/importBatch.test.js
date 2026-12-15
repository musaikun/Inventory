// @vitest-environment node
// ↑ ブラウザの機能を使わないテスト。jsdom の用意を省いて速く回す（関門の時間）
import { describe, it, expect } from 'vitest'
import { lineKey, existingLineKeys, newImportBatchId } from './importBatch.js'

describe('lineKey', () => {
  it('日付+種別+品目+数量で一意キー（数量の表記ゆれを正規化）', () => {
    expect(lineKey({ date: '2026-06-01', type: 'in', item: '玉ねぎ', qty: 3 }))
      .toBe('2026-06-01|in|玉ねぎ|3')
    expect(lineKey({ date: '2026-06-01', type: 'in', item: '玉ねぎ', qty: '3.0' }))
      .toBe(lineKey({ date: '2026-06-01', type: 'in', item: '玉ねぎ', qty: 3 }))
  })
  it('種別未指定は in 扱い', () => {
    expect(lineKey({ date: '2026-06-01', item: 'A', qty: 1 })).toBe('2026-06-01|in|A|1')
  })
})

describe('existingLineKeys', () => {
  it('既存レコードの全明細キーを集める', () => {
    const movements = [
      { date: '2026-06-01', type: 'in', lines: [{ item: '玉ねぎ', qty: 3 }, { item: '鶏もも', qty: 5 }] },
      { date: '2026-06-02', type: 'out', lines: [{ item: '玉ねぎ', qty: 1 }] },
    ]
    const keys = existingLineKeys(movements)
    expect(keys.has('2026-06-01|in|玉ねぎ|3')).toBe(true)
    expect(keys.has('2026-06-02|out|玉ねぎ|1')).toBe(true)
    expect(keys.size).toBe(3)
  })
})

describe('newImportBatchId', () => {
  it('imp_ 接頭辞で毎回異なる', () => {
    const a = newImportBatchId(), b = newImportBatchId()
    expect(a).toMatch(/^imp_/)
    expect(a).not.toBe(b)
  })
})
