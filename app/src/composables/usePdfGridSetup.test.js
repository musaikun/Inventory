// @vitest-environment node
// 表に均す画面が受け取るもの（呼ぶ側のページ・保存先から読んだレシピ）を、読めるものだけに絞る。
import { describe, it, expect } from 'vitest'
import { toPdfPages, toGridRecipe } from './usePdfGridSetup.js'

describe('toGridRecipe', () => {
  it('読める作り方はそのまま使う', () => {
    expect(toGridRecipe({ layout: { cols: 2, rows: 1 }, sections: 2, rowFactor: 0.7, edges: [96, 193], heads: [{ x: 1, y: 2 }] }))
      .toEqual({ layout: { cols: 2, rows: 1 }, sections: 2, rowFactor: 0.7, edges: [96, 193], heads: [{ x: 1, y: 2 }] })
  })

  it('覚えていない（オブジェクトでない）ときは null', () => {
    for (const v of [null, undefined, 3, 'x', [1]]) expect(toGridRecipe(v)).toBe(null)
  })

  it('数でない値は捨てる（壊れた保存値で表を組み違えない）', () => {
    expect(toGridRecipe({ layout: 'x', rowFactor: '0.5', edges: [10, '20', NaN, 30], heads: [{ x: 1 }, { x: 1, y: 2 }, null] }))
      .toEqual({ layout: null, sections: null, rowFactor: null, edges: [10, 30], heads: [{ x: 1, y: 2 }] })
  })

  it('空のオブジェクトも「覚えている」として扱う（今までどおり）', () => {
    expect(toGridRecipe({})).toEqual({ layout: null, sections: null, rowFactor: null, edges: null, heads: null })
  })
})

describe('toPdfPages', () => {
  it('ページのトークンと回転を渡す（位置の無いトークンは捨てる）', () => {
    expect(toPdfPages([
      { rotate: 90, tokens: [{ text: '品名', x: 1, y: 2, w: 3, h: 4 }, { text: 'x', x: '1', y: 2 }, null] },
      null,
      { tokens: 'x' },
    ])).toEqual([
      { rotate: 90, tokens: [{ text: '品名', x: 1, y: 2, w: 3, h: 4 }] },
      { rotate: null, tokens: null },
    ])
  })
})
