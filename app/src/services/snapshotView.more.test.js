// snapshotView の、まだ留めていなかった動き（単価・タグ・振り分けの優先・日付・「その他」の位置）
import { describe, it, expect } from 'vitest'
import { snapshotViewConfig, sortByCategoryAndCode, fmtSnapshotDate } from './snapshotView.js'

const snap = {
  items: [
    { item: 'b', category: '肉', unitPrice: 300, code: 'B1', tagA: '冷蔵| 棚1 |', tagB: ['x', '', 'y'] },
    { item: 'a', category: '野菜', unitPrice: 0 },
    { item: 'c', category: '消えた', unitPrice: null },
    { category: '名無し' },
    null,
  ],
  categoryOrder: ['野菜', '肉'],
  axisNames: ['温度'],
  axisGroupsA: ['冷蔵'],
  axisGroupsB: ['x'],
}

describe('snapshotViewConfig の残り', () => {
  it('単価はホストの詳細だけ（0 は載せ、null は載せない）', () => {
    expect(snapshotViewConfig(snap).prices).toEqual({})
    expect(snapshotViewConfig(snap, { withPrices: true }).prices).toEqual({ b: 300, a: 0 })
  })
  it('名前の無い品目は飛ばし、コードとタグ（文字は | で分ける・空は捨てる）を拾う', () => {
    const c = snapshotViewConfig(snap)
    expect(c.order).toEqual(['a', 'b', 'c'])
    expect(c.codes).toEqual({ b: 'B1' })
    expect(c.tagsA).toEqual({ b: ['冷蔵', '棚1'] })
    expect(c.tagsB).toEqual({ b: ['x', 'y'] })
    expect(c.prevMonths).toEqual({})
    expect(c.lotSizes).toEqual({})
    expect(c.units).toEqual({})
  })
  it('並びに無いジャンルは並びの後ろへ番号を振る（名前の無い品目のジャンルは数えない）', () => {
    expect(snapshotViewConfig(snap).categoryCodes).toEqual({ 野菜: 1, 肉: 2, 消えた: 3 })
  })
  it('軸の名前が1つでも2つにそろえる・無ければ空2つ', () => {
    expect(snapshotViewConfig(snap).axisNames).toEqual(['温度', ''])
    expect(snapshotViewConfig({ items: [] }).axisNames).toEqual(['', ''])
  })
  it('振り分けのグループは店舗設定を先に、空なら記録のもの（コピーを返す）', () => {
    const live = { categories: {}, axisGroupsA: ['常温', '冷凍'], axisGroupsB: [] }
    const c = snapshotViewConfig(snap, { live })
    expect(c.axisGroupsA).toEqual(['常温', '冷凍'])
    expect(c.axisGroupsB).toEqual(['x'])
    expect(c.axisGroupsA).not.toBe(live.axisGroupsA)
    expect(c.axisGroupsB).not.toBe(snap.axisGroupsB)
  })
  it('記録が無くても空の形を返す', () => {
    const c = snapshotViewConfig(null)
    expect(c.order).toEqual([])
    expect(c.axisGroupsA).toEqual([])
    expect(c.categoryCodes).toEqual({})
  })
})

describe('sortByCategoryAndCode の残り', () => {
  it('「その他」とジャンル無しは最後（元の順）', () => {
    const names = ['o', 'n', 'v']
    const categories = { o: 'その他', v: '野菜' }
    expect(sortByCategoryAndCode(names, { categories, categoryOrder: ['その他', '野菜'] })).toEqual(['v', 'o', 'n'])
  })
  it('コードが空の文字は無いのと同じ・元の配列は変えない', () => {
    const names = ['x', 'y', 'z']
    const out = sortByCategoryAndCode(names, { codes: { x: '', y: '2', z: '10' } })
    expect(out).toEqual(['y', 'z', 'x'])
    expect(names).toEqual(['x', 'y', 'z'])
  })
})

describe('fmtSnapshotDate', () => {
  it('日本語の日付（曜日つき）・空は空', () => {
    expect(fmtSnapshotDate('2026-12-06')).toBe('2026年12月6日(日)')
    expect(fmtSnapshotDate('')).toBe('')
    expect(fmtSnapshotDate(undefined)).toBe('')
  })
})
