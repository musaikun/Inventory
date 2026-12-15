// unknownField の読み方が JS の書き方と同じ結果・同じ落ち方になること（型を付けても動きを変えないため・REF-001）
import { describe, it, expect } from 'vitest'
import { getField, objField, dotField, listOrThrow, lessThan, spreadOf, entriesOf, setField, objectOrThrow } from '../src/unknownField.js'

const values = [null, undefined, 0, 1, '', 'abc', true, false, [], [1], {}, { k: 1, length: 2 }]
const throwsLike = (fn) => { try { return { v: fn() } } catch (e) { return { err: e.constructor.name } } }

describe('unknownField', () => {
  it('getField は v?.[k] と同じ', () => {
    for (const v of values) for (const k of ['k', 'length', 'constructor']) expect(getField(v, k)).toBe(v?.[k])
  })
  it('objField は物の項目だけ', () => {
    expect(objField('abc', 'length')).toBeUndefined()
    expect(objField({ k: 1 }, 'k')).toBe(1)
    expect(objField(null, 'k')).toBeUndefined()
  })
  it('dotField は v.k と同じ（null・undefined は TypeError）', () => {
    for (const v of values) for (const k of ['k', 'length']) {
      expect(throwsLike(() => dotField(v, k))).toEqual(throwsLike(() => v[k]))
    }
  })
  it('listOrThrow は (v ?? []).map の前と同じ（配列でなければ TypeError）', () => {
    for (const v of values) {
      expect(throwsLike(() => listOrThrow(v).map(x => x))).toEqual(throwsLike(() => (v ?? []).map(x => x)))
    }
  })
  it('lessThan は a < b と同じ', () => {
    const vs = [...values, -1, 2.5, '1', '10', '2', 'a', 'b', NaN, [2], ['a'], { x: 1 }]
    for (const a of vs) for (const b of vs) expect([a, b, lessThan(a, b)]).toEqual([a, b, a < b])
  })
  it('spreadOf は { ...v } と同じ', () => {
    const vs = [...values, JSON.parse('{"__proto__":{"x":1},"a":2}')]
    for (const v of vs) {
      const got = spreadOf(v), want = { ...v }
      expect(Object.entries(got)).toEqual(Object.entries(want))
      expect(Object.getPrototypeOf(got)).toBe(Object.getPrototypeOf(want))
    }
  })
  it('entriesOf は Object.entries と同じ', () => {
    for (const v of values) expect(throwsLike(() => entriesOf(v))).toEqual(throwsLike(() => Object.entries(v)))
  })
  it('setField は v.k = x と同じ（strict mode。null・undefined・文字・数などは TypeError）', () => {
    for (const v of values) {
      const a = (typeof v === 'object' && v !== null) ? structuredClone(v) : v
      const b = (typeof v === 'object' && v !== null) ? structuredClone(v) : v
      expect(throwsLike(() => setField(a, 'by', 'x'))).toEqual(throwsLike(() => { b.by = 'x' }))
      expect(a).toEqual(b)
    }
  })
  it('objectOrThrow の後に読む項目は v.k と同じ（null・undefined は TypeError）', () => {
    for (const v of values) for (const k of ['k', 'length']) {
      expect(throwsLike(() => objectOrThrow(v, k)[k])).toEqual(throwsLike(() => v[k]))
    }
  })
})
