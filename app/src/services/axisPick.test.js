// 長押しで分類先を選ぶときの選択肢と出す位置（services/axisPick.ts）
import { describe, it, expect } from 'vitest'
import { genreHint, pickOptionsFor, pickAnchorStyle } from './axisPick.js'

const tags = { トマト: ['冷蔵庫'], レタス: ['冷蔵庫'], 人参: ['野菜室'], なす: ['野菜室'] }
const ctx = {
  categories: { トマト: '野菜', レタス: '野菜', 人参: '野菜', なす: '野菜', きゅうり: '野菜' },
  order: ['トマト', 'レタス', '人参', 'なす', 'きゅうり'],
  hidden: new Set(),
  groupsOf: n => tags[n] ?? [],
}

describe('ジャンルの推測', () => {
  it('同じジャンルの品目が多い分類先から並べる', () => {
    expect(genreHint('きゅうり', { ...ctx, hidden: new Set(['人参']) })).toEqual(['冷蔵庫', '野菜室'])
  })
  it('非表示の品目は数えない', () => {
    expect(genreHint('きゅうり', { ...ctx, hidden: new Set(['トマト', 'レタス']) })).toEqual(['野菜室'])
  })
  it('ジャンルが無い品目は推測しない', () => {
    expect(genreHint('ごぼう', ctx)).toEqual([])
  })
})

describe('選択肢', () => {
  it('並びはホイールと同じ。入っている所に印、推測と直近に理由', () => {
    const out = pickOptionsFor('トマト', { ...ctx, groups: ['野菜室', '冷蔵庫', '冷凍庫'], groupCount: { 冷蔵庫: 2 }, recent: ['冷凍庫'] })
    expect(out).toEqual([
      { name: '野菜室', on: false, count: 0, why: '野菜が多い' },
      { name: '冷蔵庫', on: true, count: 2, why: '' },
      { name: '冷凍庫', on: false, count: 0, why: '直近' },
    ])
  })
})

describe('出す位置', () => {
  const row = (top, bottom) => ({ getBoundingClientRect: () => ({ top, bottom, height: bottom - top }) })
  it('下に広ければ行のすぐ下、上に広ければ行のすぐ上', () => {
    globalThis.innerHeight = 640
    expect(pickAnchorStyle(row(100, 140))).toEqual({ top: '146px', maxHeight: `${640 - 140 - 6 - 8}px` })
    expect(pickAnchorStyle(row(500, 540))).toEqual({ bottom: '146px', maxHeight: `${500 - 6 - 8}px` })
  })
  it('位置が取れなければ画面の既定に任せる', () => {
    expect(pickAnchorStyle(null)).toBeNull()
  })
})
