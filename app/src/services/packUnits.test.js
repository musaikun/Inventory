import { describe, it, expect } from 'vitest'
import { packOf, unitChoices, stepFor, breakdown, packLabel } from './packUnits.js'

const cfg = {
  units: { 紙カップ: '個', ソース: '袋', 牛乳: '本' },
  lotSizes: { 紙カップ: '500', ソース: '1', 牛乳: '12' },
  packs: { 紙カップ: { inner: { name: '袋', size: 50 } }, 牛乳: { step: 'unit', caseName: '箱' } },
}

describe('包装（ケース・間の単位・1個・D-050）', () => {
  it('1ケース＝10袋＝500個', () => {
    const p = packOf('紙カップ', cfg)
    expect(unitChoices(p).map(u => [u.key, u.label, u.size])).toEqual([['unit', '個', 1], ['inner', '袋', 50], ['case', 'ケース', 500]])
    expect(packLabel(p)).toBe('1ケース ＝ 10袋 ＝ 500個')
    expect(breakdown(615, p)).toBe('1ケース＋2袋＋15個')
    expect(breakdown(1000, p)).toBe('2ケース')
    expect(breakdown(30, p)).toBe('')
  })
  it('＋−: 決めていなければ ＋はケース・−は1個。決めていればその単位', () => {
    expect(stepFor(1, packOf('紙カップ', cfg))).toBe(500)
    expect(stepFor(-1, packOf('紙カップ', cfg))).toBe(1)
    expect(stepFor(1, packOf('牛乳', cfg))).toBe(1)
    expect(stepFor(1, packOf('ソース', cfg))).toBe(1)
    expect(stepFor(1, packOf('無い', cfg))).toBe(1)
  })
  it('入数1の袋（液体）はケースにしない。半端はそのまま', () => {
    const p = packOf('ソース', cfg)
    expect(p.caseSize).toBe(0)
    expect(unitChoices(p)).toHaveLength(1)
    expect(breakdown(2.5, p)).toBe('')
    expect(breakdown(26.5, packOf('牛乳', cfg))).toBe('2箱＋2.5本')
  })
})
