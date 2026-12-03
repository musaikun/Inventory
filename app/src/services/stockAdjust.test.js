import { describe, it, expect } from 'vitest'
import { stepOf, bump, setQty, draftCounts, draftRecords, draftLabel } from './stockAdjust.js'

describe('在庫の画面でそのまま入出庫（User決定 2026-12-03）', () => {
  it('＋はケース（入数が2以上）、ほかは1。−はいつも1', () => {
    expect(stepOf(1, 12)).toBe(12)
    expect(stepOf(1, '1')).toBe(1)
    expect(stepOf(1, '')).toBe(1)
    expect(stepOf(-1, 12)).toBe(1)
  })
  it('＋−で下書きが増減し、0 で外れる。減らす側には期限を持たない', () => {
    let d = bump({}, 'トマト', 6, { lotDate: '2026-12-03', lotKind: 'buy' })
    expect(d).toEqual({ トマト: { qty: 6, lotDate: '2026-12-03', lotKind: 'buy' } })
    d = bump(d, 'トマト', -6)
    expect(d).toEqual({})
    d = bump(d, 'レタス', -1)
    expect(d.レタス).toEqual({ qty: -1 })
    expect(bump({ a: { qty: 0.1 } }, 'a', 0.2).a.qty).toBe(0.3)
  })
  it('テンキーは数をそのまま決める（期限は入れるときだけ）', () => {
    expect(setQty({}, '牛乳', 120, { lotDate: '2026-12-09', lotKind: 'exp' })).toEqual({ 牛乳: { qty: 120, lotDate: '2026-12-09', lotKind: 'exp' } })
    expect(setQty({ 牛乳: { qty: 5 } }, '牛乳', -2, { lotDate: '2026-12-09' })).toEqual({ 牛乳: { qty: -2 } })
    expect(setQty({ 牛乳: { qty: 5 } }, '牛乳', 0)).toEqual({})
  })
  it('記録は入庫1件・出庫1件に分け、数は正の数（在庫の単位）', () => {
    const d = { レタス: { qty: -1 }, トマト: { qty: 6, lotDate: '2026-12-03', lotKind: 'buy' }, 牛乳: { qty: 24 } }
    const recs = draftRecords(d, { unitOf: i => ({ トマト: '個', 牛乳: '本', レタス: '玉' })[i], order: ['トマト', 'レタス', '牛乳'] })
    expect(recs).toEqual([
      { type: 'in', lines: [{ item: 'トマト', qty: 6, unit: '個', lotDate: '2026-12-03', lotKind: 'buy' }, { item: '牛乳', qty: 24, unit: '本' }] },
      { type: 'out', lines: [{ item: 'レタス', qty: 1, unit: '玉' }] },
    ])
    expect(draftCounts(d)).toEqual({ in: 2, out: 1 })
    expect(draftLabel(d)).toBe('入庫2・出庫1')
    expect(draftRecords({})).toEqual([])
  })
})
