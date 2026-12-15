// 設定の差分（shared/configPatch・SYNC-1b）を重ねる側は、端末から届いた JSON を受ける。
// 形の崩れた差分をどう扱うかを留める（TS-001 段階1 で型を付ける前の動き。正しい形の差分は worker/src/configPatch.test.js）
import { describe, it, expect } from 'vitest'
import { applyConfigPatch, diffConfig } from '../../shared/configPatch.js'

const cur = { order: ['a', 'b'], units: { a: 'kg' }, name: 'x', _version: 3 }

describe('applyConfigPatch の崩れた差分', () => {
  it('差分が物でなければ今の設定の写しを返す（今の設定が物でなければ空）', () => {
    for (const p of [null, undefined, 'x', 1, true, [], [{ keys: { name: 'y' } }]]) {
      const out = applyConfigPatch(cur, p)
      expect(out).toEqual(cur)
      expect(out).not.toBe(cur)
    }
    expect(applyConfigPatch(null, {})).toEqual({})
    expect(applyConfigPatch(['a'], { keys: { name: 'y' } })).toEqual({ name: 'y' })
  })
  it('keys・maps・lists が物でなければ無視する。版（_version）は変えない', () => {
    expect(applyConfigPatch(cur, { keys: 'x', maps: [1], lists: 5 })).toEqual(cur)
    expect(applyConfigPatch(cur, { keys: { _version: 9 }, maps: { _version: { a: 1 } } })).toEqual(cur)
  })
  it('maps の中身が物でなければその項目は無視する', () => {
    expect(applyConfigPatch(cur, { maps: { units: 'kg', prices: ['1'] } })).toEqual(cur)
  })
  it('並びの差分が物でなければ今の並びのまま。並びでない項目の lists は無視する', () => {
    for (const d of [null, 'x', 1, true, ['c'], [['c', null]]]) {
      expect(applyConfigPatch(cur, { lists: { order: d } }).order).toEqual(['a', 'b'])
    }
    expect(applyConfigPatch(cur, { lists: { name: { add: [['c', null]] } } })).toEqual(cur)
  })
  it('今の並びが配列でなければ空の並びに重ねる', () => {
    expect(applyConfigPatch({ order: 'a' }, { lists: { order: { add: [['c', null]] } } }).order).toEqual(['c'])
  })
  it('add・remove・seq が配列でなければ無いものとして扱う', () => {
    expect(applyConfigPatch(cur, { lists: { order: { add: 'c', remove: 'a', seq: 'b' } } }).order).toEqual(['a', 'b'])
  })
  it('add の1件が配列でなければ名前だけ（先頭へ）。文字でない名前・もうある名前は足さない', () => {
    expect(applyConfigPatch(cur, { lists: { order: { add: ['c'] } } }).order).toEqual(['c', 'a', 'b'])
    expect(applyConfigPatch(cur, { lists: { order: { add: [[1, null], [null, 'a'], ['a', null], [{}, 'b']] } } }).order).toEqual(['a', 'b'])
  })
  it('前の名前が見つからなければ末尾へ', () => {
    expect(applyConfigPatch(cur, { lists: { order: { add: [['c', 'zz']] } } }).order).toEqual(['a', 'b', 'c'])
  })
  it('seq に並びに無い名前があれば捨て、seq に無い名前は前の名前の後ろに残す', () => {
    expect(applyConfigPatch(cur, { lists: { order: { seq: ['zz', 'b', 1] } } }).order).toEqual(['a', 'b'])
    expect(applyConfigPatch({ order: ['a', 'b', 'c'] }, { lists: { order: { seq: ['c', 'a'] } } }).order).toEqual(['c', 'a', 'b'])
  })
  it('今の設定は変えない', () => {
    const before = structuredClone(cur)
    applyConfigPatch(cur, { keys: { name: null }, maps: { units: { a: null } }, lists: { order: { remove: ['a'] } } })
    expect(cur).toEqual(before)
  })
})

describe('diffConfig の並べ替え', () => {
  it('seq は今の手元の並びをそのまま指す（写しを作らない）', () => {
    const next = { order: ['b', 'a'] }
    expect(diffConfig({ order: ['a', 'b'] }, next).lists.order.seq).toBe(next.order)
  })
})
