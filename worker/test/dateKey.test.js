// 日付の文字を作る関数（CODE-03・shared/dateKey.js）。置き換える前の書き方と同じ値になること（動きを変えずに名前を付けた）
import { describe, it, expect } from 'vitest'
import { utcDateKey, jstDateKey } from '../../shared/dateKey.js'

// 日本時間の日付が変わる前後（UTC 14:59・15:00）と、UTC の日付が変わる前後
const times = ['2026-12-10T14:59:59.999Z', '2026-12-10T15:00:00.000Z', '2026-12-10T23:59:59.999Z', '2026-12-11T00:00:00.000Z', '2024-02-29T12:00:00Z'].map(Date.parse)

describe('dateKey', () => {
  it('utcDateKey は UTC の暦の日付（Date・ミリ秒のどちらでも）', () => {
    for (const t of times) {
      expect(utcDateKey(t)).toBe(new Date(t).toISOString().slice(0, 10))
      expect(utcDateKey(new Date(t))).toBe(new Date(t).toISOString().slice(0, 10))
    }
    expect(utcDateKey(Date.parse('2026-12-10T23:59:59Z'))).toBe('2026-12-10')
  })
  it('jstDateKey は日本時間の暦の日付（UTC 15:00 で翌日になる）', () => {
    expect(jstDateKey(Date.parse('2026-12-10T14:59:59.999Z'))).toBe('2026-12-10')
    expect(jstDateKey(Date.parse('2026-12-10T15:00:00.000Z'))).toBe('2026-12-11')
    for (const t of times) expect(jstDateKey(t)).toBe(new Date(t + 9 * 3600_000).toISOString().slice(0, 10))
  })
  it('不正な値は例外（黙って別の日付にしない）', () => {
    expect(() => utcDateKey(NaN)).toThrow(RangeError)
  })
})
