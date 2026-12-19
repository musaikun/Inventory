// 金額を戻す側が崩れた入力をどう読むかの固定（TS へ移す前の JS の動きに合わせる。TS-001）
import { describe, it, expect } from 'vitest'
import { restoreConfigMoney, restoreSnapshotMoney, stripConfigMoney, stripLinesMoney } from '../src/moneyGuard.js'

describe('崩れた前の版・送られた値', () => {
  it('前の版が物でなければ単価の表は空', () => {
    for (const prev of [0, '', 'x', [1], { prices: 0 }, { prices: 'x' }]) {
      expect(restoreConfigMoney(prev, { prices: { a: 1 } })).toEqual({ prices: {} })
    }
  })
  it('config のまとまり（items）は落とす・物でなければそのまま返す', () => {
    expect(stripConfigMoney({ items: [1], prices: { a: 1 }, x: 1 })).toEqual({ prices: {}, x: 1 })
    expect(restoreConfigMoney({ prices: { a: 1 } }, { items: [1], x: 1 })).toEqual({ prices: { a: 1 }, x: 1 })
    for (const v of [0, '', false]) expect(restoreConfigMoney({}, v)).toBe(v)
  })
  it('明細の応答: _status があればそのまま', () => {
    const r = { _status: 404, error: 'x' }
    expect(stripLinesMoney(r)).toBe(r)
    expect(stripLinesMoney({ lines: [null, { unitPrice: 1, subtotal: 2, qty: 3 }], totalValue: 5 }))
      .toEqual({ lines: [null, { unitPrice: null, subtotal: null, qty: 3 }], totalValue: null })
  })
  it('前の版が物でなければ、前の版なしと同じ', () => {
    for (const prev of [0, '', 'x', [{ item: 'a' }]]) {
      expect(restoreSnapshotMoney(prev, { items: [{ item: 'a', qty: 1 }] })).toEqual({ totalValue: null, items: [{ item: 'a', qty: 1, unitPrice: null, subtotal: null }] })
    }
  })
  it('数量が文字でも 単価×数量 を四捨五入する', () => {
    const prev = { items: [{ item: 'a', qty: 1, unitPrice: 100, subtotal: 100 }], totalValue: 100 }
    expect(restoreSnapshotMoney(prev, { items: [{ item: 'a', qty: '2.5' }] }))
      .toEqual({ totalValue: 250, items: [{ item: 'a', qty: '2.5', unitPrice: 100, subtotal: 250 }] })
  })
  it('前の版の品目の行が崩れていれば数えない（行の数が変わった扱い）', () => {
    const prev = { items: [null, 'x', { item: 'a', qty: 1, unitPrice: 100, subtotal: 100 }], totalValue: 7 }
    expect(restoreSnapshotMoney(prev, { items: [{ item: 'a', qty: 1 }] })).toEqual({ totalValue: 7, items: [{ item: 'a', qty: 1, unitPrice: 100, subtotal: 100 }] })
  })
  it('参加者の前の版が崩れていれば null', () => {
    const prev = { participants: [null, { name: 'A', items: 'x', totalValue: 3 }] }
    expect(restoreSnapshotMoney(prev, { participants: [{ name: 'A', items: [{ item: 'a', subtotal: 9 }] }] }))
      .toEqual({ totalValue: null, participants: [{ name: 'A', totalValue: 3, items: [{ item: 'a', subtotal: null }] }] })
  })
  it('前の版の小計が数でなければ在庫金額に足さない（文字のつなぎにしない）', () => {
    const prev = { items: [{ item: 'a', qty: 1, unitPrice: 100, subtotal: '100' }, { item: 'b', qty: 1, unitPrice: 50, subtotal: 50 }] }
    const out = restoreSnapshotMoney(prev, { items: [{ item: 'a', qty: 1 }, { item: 'b', qty: 2 }] })
    expect(out.totalValue).toBe(100)
    expect(out.items[0].subtotal).toBe('100')
  })
})
