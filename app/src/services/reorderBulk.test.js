// @vitest-environment node
// ↑ ブラウザの機能を使わないテスト。jsdom の用意を省いて速く回す（関門の時間）
import { describe, it, expect } from 'vitest'
import { reorderChoices, bulkReorderPlan } from './reorderBulk.js'

describe('発注点のモード（品目・在庫）', () => {
  it('テンキーの候補: 3日分・1週分（切り上げ）・1ケース', () => {
    expect(reorderChoices(3.4, 20)).toEqual([{ label: '3日分', value: 11 }, { label: '1週分', value: 24 }, { label: '1ケース', value: 20 }])
    expect(reorderChoices(null, 0)).toEqual([])
    expect(reorderChoices(0.1)).toEqual([{ label: '3日分', value: 1 }, { label: '1週分', value: 1 }])
  })
  it('まとめて同じ数: まだ決めていない品目だけ（既定）・すべて', () => {
    const items = ['トマト', 'レタス', '玉ねぎ']
    expect(bulkReorderPlan(items, { current: { レタス: 5 }, how: 'same', value: 10 })).toEqual([
      { item: 'トマト', from: null, to: 10 }, { item: 'レタス', from: 5, to: null, why: 'set' }, { item: '玉ねぎ', from: null, to: 10 },
    ])
    expect(bulkReorderPlan(items, { current: { レタス: 5, 玉ねぎ: 10 }, how: 'same', value: 10, onlyUnset: false }).map(r => r.to)).toEqual([10, 10, null])
  })
  it('使う量の◯日分: 使う量が分からない品目は変えない', () => {
    const daily = { トマト: 3, 玉ねぎ: null }
    expect(bulkReorderPlan(['トマト', '玉ねぎ'], { how: 'days', days: 3, dailyOf: i => daily[i] })).toEqual([
      { item: 'トマト', from: null, to: 9 }, { item: '玉ねぎ', from: null, to: null, why: 'noUse' },
    ])
  })
})
