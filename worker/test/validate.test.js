// サーバー側の入力検証（worker/src/validate・DATA-001）。届いた値をどう受ける・断るかを留める（TS-001 段階2 で型を付ける前に足した）
import { describe, it, expect } from 'vitest'
import { isValidDate, parseDate, parseClientId, parseQty, parseOptionalNumber, parseEnum, parseCount, jsonByteLength, text, valueRows, chunk } from '../src/validate.js'

describe('validate', () => {
  it('日付は実在する YYYY-MM-DD だけ。未指定は今日・不正は null', () => {
    expect(isValidDate('2026-02-28')).toBe(true)
    for (const v of ['2026-02-30', '2026-2-1', 20260201, null, ['2026-02-01']]) expect(isValidDate(v)).toBe(false)
    expect(parseDate(undefined, 'T')).toBe('T')
    expect(parseDate('', 'T')).toBe('T')
    expect(parseDate('2026-13-01', 'T')).toBe(null)
  })
  it('端末の ID: 未指定は null・不正は undefined', () => {
    expect(parseClientId(null)).toBe(null)
    expect(parseClientId('a_b-1')).toBe('a_b-1')
    for (const v of [1, 'a b', 'x'.repeat(65), ['a']]) expect(parseClientId(v)).toBe(undefined)
  })
  it('数量: 空・真偽・配列・非有限・範囲外は null。数の文字は受ける', () => {
    const r = { min: 0, max: 10 }
    expect(parseQty('3', r)).toBe(3)
    for (const v of ['', null, undefined, true, [1], 'x', Infinity, 11, -1]) expect(parseQty(v, r)).toBe(null)
    expect(parseOptionalNumber(null, r)).toBe(null)
    expect(parseOptionalNumber('x', r)).toBe(undefined)
    expect(parseOptionalNumber([], r)).toBe(0)
  })
  it('列挙: 許可リストにあればその値・無ければ undefined・未指定は null', () => {
    expect(parseEnum('in', ['in', 'out'])).toBe('in')
    expect(parseEnum('', ['in'])).toBe(null)
    for (const v of ['x', 1, ['in'], NaN, {}]) expect(parseEnum(v, ['in', 'out'])).toBe(undefined)
  })
  it('件数は 0 以上の整数・不正は undefined', () => {
    expect(parseCount('2', 5)).toBe(2)
    for (const v of [-1, 1.5, 6, 'x']) expect(parseCount(v, 5)).toBe(undefined)
    expect(parseCount(undefined, 5)).toBe(null)
  })
  it('JSON の大きさ・文字の切り詰め・VALUES の行・分け方', () => {
    expect(jsonByteLength({ a: 'あ' })).toBe(11)
    expect(jsonByteLength(undefined)).toBe(2)
    expect(jsonByteLength(() => 1)).toBe(Infinity)
    expect(jsonByteLength({ b: 1n })).toBe(Infinity)
    expect(text('  abc ', 2)).toBe('ab')
    expect(text(null, 5)).toBe('')
    expect(text(12, 5)).toBe('12')
    expect(valueRows(2, ['a', 'b'])).toEqual({ sql: '(?, ?), (?, ?)', col: { a: 'v.column1', b: 'v.column2' } })
    expect(chunk([1, 2, 3], 2)).toEqual([[1, 2], [3]])
  })
})
