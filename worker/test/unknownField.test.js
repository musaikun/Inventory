// unknownField の読み方が JS の書き方と同じ結果・同じ落ち方になること（型を付けても動きを変えないため・REF-001）
import { describe, it, expect } from 'vitest'
import { getField, objField, dotField, listOrThrow } from '../src/unknownField.js'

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
})
