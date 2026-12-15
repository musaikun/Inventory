// エラーの受け口（worker/src/errorLog の normalizeErrors）は端末から届いた JSON を受ける。
// 物でない・項目の型が違うものの今の扱いを留める（TS-001 段階2 で型を付ける前。正しい形は src/errorLog.test.js）
import { describe, it, expect } from 'vitest'
import { normalizeErrors } from '../src/errorLog.js'

describe('normalizeErrors の崩れた入力', () => {
  it('並びでなければ何も無い', () => {
    for (const v of [null, undefined, 'x', 1, { message: 'a' }]) expect(normalizeErrors(v)).toEqual([])
  })
  it('物でない1件・文面が文字でない1件は落とす', () => {
    expect(normalizeErrors(['boom', 1, null, true, ['a'], { message: 5 }, { message: '  ' }])).toEqual([])
  })
  it('種類は決まった文字だけ。ほかの項目は文字でなければ無い', () => {
    expect(normalizeErrors([{ message: 'a', kind: ['vue'], stack: 1, path: {}, version: 2 }], 'worker'))
      .toEqual([{ source: 'worker', kind: 'error', message: 'a', stack: null, path: null, version: null }])
    expect(normalizeErrors([{ message: 'a', kind: 'ledger' }])[0].kind).toBe('ledger')
  })
})
