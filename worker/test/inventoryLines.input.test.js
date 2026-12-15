// inventoryLineStatements が崩れた入力をどう読むかの固定（TS へ移す前の JS の動きに合わせる。TS-001）
import { describe, it, expect } from 'vitest'
import { inventoryLineStatements } from '../src/inventoryLines.js'

const fakeDb = () => ({ prepare: sql => ({ sql, bind: (...binds) => ({ sql, binds }) }) })
const build = (inventory, prices, claim = null) =>
  inventoryLineStatements(fakeDb(), { sessionId: 's1', shopCode: 'SHOP1', takenAt: '2026-12-13', inventory, prices, claim })

describe('inventoryLineStatements の入力の読み方', () => {
  it('品目の中身が物でなければ数量0・単位なし', () => {
    const r = build({ a: null, b: 'x', c: 7 }, {})
    expect(r.rows.map(x => [x.item, x.qty, x.unit, x.price, x.value])).toEqual([
      ['a', 0, null, null, null], ['b', 0, null, null, null], ['c', 0, null, null, null],
    ])
  })
  it('数量・単位・単価を読み、小計と合計を出す', () => {
    const r = build({ a: { qty: '2.5', unit: '個' }, b: { qty: 3 } }, { a: '100', b: '' })
    expect(r.rows.map(x => [x.item, x.qty, x.unit, x.price, x.value])).toEqual([['a', 2.5, '個', 100, 250], ['b', 3, null, null, null]])
    expect(r.itemCount).toBe(2)
    expect(r.totalValue).toBe(250)
    expect(r.statements).toHaveLength(2)
  })
  it('単価の表が物でなくても、品目名がその値の項目なら読む（今の動き）', () => {
    expect(build({ length: { qty: 1 } }, 'abcde').rows[0].price).toBe(5)
    expect(build({ a: { qty: 1 } }, 'abcde').rows[0].price).toBeNull()
    expect(build({ a: { qty: 1 } }, null).rows[0].price).toBeNull()
  })
  it('Object の名前の品目は、単価の表から引き継いだ値を数にできないので単価なし', () => {
    expect(build({ constructor: { qty: 1 } }, {}).rows[0].price).toBeNull()
  })
  it('数量・単価が範囲の外なら書かずに断る', () => {
    expect(build({ a: { qty: -1 } }, {}).error.code).toBe('invalid_qty')
    expect(build({ a: { qty: 1 } }, { a: -5 }).error.code).toBe('invalid_price')
  })
  it('数でない単価は単価なし・null の数量は0', () => {
    expect(build({ a: { qty: null } }, { a: 'abc' }).rows[0]).toMatchObject({ qty: 0, price: null })
  })
  it('名前の無い品目は飛ばし、無い inventory は0件', () => {
    expect(build({ '': { qty: 1 } }, {}).rows).toEqual([])
    expect(build(undefined, {}).rows).toEqual([])
    expect(build(null, {}).rows).toEqual([])
  })
  it('品目の ID は届いた正しい形の ID か、店と名前から計算したもの', () => {
    const r = build({ a: { qty: 1, itemId: 'junk' } }, {})
    const map = JSON.parse(r.statements[1].binds[1])
    expect(typeof map.a).toBe('string')
    expect(r.rows[0].itemId).toBe('junk')
  })
  it('claim を渡すと DELETE と INSERT の両方に従属させる', () => {
    const r = build({ a: { qty: 1 } }, {}, { sql: 'EXISTS (x)', binds: ['fp'] })
    expect(r.statements[0].binds).toEqual(['s1', 'SHOP1', 'SHOP1', 's1', 'fp'])
    expect(r.statements[1].binds.slice(-3)).toEqual(['s1', 'SHOP1', 'fp'])
    expect(r.statements[1].sql).toContain('AND EXISTS (x)')
  })
})
