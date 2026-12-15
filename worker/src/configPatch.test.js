// 設定の「変えたところだけ」（SYNC-1b・User 2026-12-03）
import { describe, it, expect } from 'vitest'
import { diffConfig, applyConfigPatch } from '../../shared/configPatch.js'

const base = {
  order: ['トマト', 'なす', 'きゅうり'], hiddenItems: [],
  units: { トマト: '個', なす: '本', きゅうり: '本' },
  reorderPoints: { トマト: 3 }, tagsA: { トマト: ['冷蔵庫'] }, axisNames: ['保管場所', ''],
}

describe('別の人が別のところを変えても、両方残る', () => {
  it('Aが発注点、Bが並べ方（古い設定のまま）→ どちらも残る', () => {
    const a = diffConfig(base, { ...base, reorderPoints: { トマト: 5, なす: 2 } })
    const afterA = applyConfigPatch(base, a)
    const b = diffConfig(base, { ...base, tagsA: { トマト: ['冷蔵庫'], なす: ['常温棚'] } })
    const afterB = applyConfigPatch(afterA, b)
    expect(afterB.reorderPoints).toEqual({ トマト: 5, なす: 2 })
    expect(afterB.tagsA).toEqual({ トマト: ['冷蔵庫'], なす: ['常温棚'] })
  })
  it('品目ごとの表は品目ごとに重ねる。消した品目の値は消す', () => {
    const d = diffConfig(base, { ...base, units: { トマト: 'kg', なす: '本' } })
    expect(d.maps.units).toEqual({ トマト: 'kg', きゅうり: null })
    expect(applyConfigPatch({ ...base, units: { ...base.units, ピーマン: '袋' } }, d).units).toEqual({ トマト: 'kg', なす: '本', ピーマン: '袋' })
  })
})

describe('品目の並び', () => {
  it('2人が同時に品目を足すと、両方の品目が並ぶ', () => {
    const a = diffConfig(base, { ...base, order: [...base.order, 'ピーマン'] })
    const b = diffConfig(base, { ...base, order: ['レタス', ...base.order] })
    const after = applyConfigPatch(applyConfigPatch(base, a), b)
    expect(after.order).toEqual(['レタス', 'トマト', 'なす', 'きゅうり', 'ピーマン'])
  })
  it('前の品目の後ろに足す', () => {
    const d = diffConfig(base, { ...base, order: ['トマト', 'ピーマン', 'なす', 'きゅうり'] })
    expect(d.lists.order.add).toEqual([['ピーマン', 'トマト']])
    expect(d.lists.order.seq).toBeUndefined()
    expect(applyConfigPatch(base, d).order).toEqual(['トマト', 'ピーマン', 'なす', 'きゅうり'])
  })
  it('消した品目は並びから外す。他の人が足した品目は残る', () => {
    const d = diffConfig(base, { ...base, order: ['トマト', 'きゅうり'] })
    const cur = { ...base, order: [...base.order, 'レタス'] }
    expect(applyConfigPatch(cur, d).order).toEqual(['トマト', 'きゅうり', 'レタス'])
  })
  it('並べ替えはその順。並べ替えの間に他の人が足した品目は、前の品目の後ろに残す', () => {
    const d = diffConfig(base, { ...base, order: ['きゅうり', 'なす', 'トマト'] })
    expect(d.lists.order.seq).toEqual(['きゅうり', 'なす', 'トマト'])
    const cur = { ...base, order: ['トマト', 'レタス', 'なす', 'きゅうり'] }
    expect(applyConfigPatch(cur, d).order).toEqual(['きゅうり', 'なす', 'トマト', 'レタス'])
  })
  it('非表示も足し引き', () => {
    const d = diffConfig(base, { ...base, hiddenItems: ['なす'] })
    const cur = { ...base, hiddenItems: ['きゅうり'] }
    expect(applyConfigPatch(cur, d).hiddenItems).toEqual(['なす', 'きゅうり'])
  })
})

describe('まるごと置き換える項目', () => {
  it('配列・文字はまるごと。消したら消える', () => {
    const d = diffConfig(base, { ...base, axisNames: ['保管場所', '仕入先'], dictionary: undefined })
    expect(d.keys).toEqual({ axisNames: ['保管場所', '仕入先'] })
    const { axisNames, ...rest } = base
    expect(applyConfigPatch(base, diffConfig(base, rest)).axisNames).toBeUndefined()
  })
  it('変わっていなければ null。版（_version）は差分に入れない', () => {
    expect(diffConfig(base, { ...base })).toBeNull()
    expect(diffConfig({ ...base, _version: 3 }, { ...base, _version: 4 })).toBeNull()
  })
})

// diffConfig を分ける前に、今の分岐の振る舞いを固定する（TS-001・docs/standards/code-structure.md の「直す」の前にテスト）
describe('diffConfig の境目', () => {
  it('前か今が設定でない（null・配列）なら空の設定として比べる', () => {
    expect(diffConfig(null, { units: { トマト: '個' } })).toEqual({ keys: { units: { トマト: '個' } } })
    expect(diffConfig({ axisNames: ['a'] }, ['x'])).toEqual({ keys: { axisNames: null } })
    expect(diffConfig(null, undefined)).toBeNull()
  })
  it('並びの項目でも、今が配列でなければまるごと置き換える。前が無ければ足すだけの並び', () => {
    expect(diffConfig(base, { ...base, order: undefined })).toEqual({ keys: { order: null } })
    expect(diffConfig(base, { ...base, hiddenItems: 'x' })).toEqual({ keys: { hiddenItems: 'x' } })
    expect(diffConfig({}, { order: ['トマト', 'なす'] })).toEqual({ lists: { order: { add: [['トマト', null], ['なす', 'トマト']], remove: [] } } })
  })
  it('表と表でなければまるごと。表の中身が同じで並びだけ違うと差分は空（入れない）', () => {
    expect(diffConfig(base, { ...base, units: ['個'] })).toEqual({ keys: { units: ['個'] } })
    expect(diffConfig({ units: undefined }, { units: { トマト: '個' } })).toEqual({ keys: { units: { トマト: '個' } } })
    expect(diffConfig({ m: { a: 1, b: 2 } }, { m: { b: 2, a: 1 } })).toBeNull()
  })
  it('3種類を同時に変えると keys・maps・lists の順にそろう', () => {
    const d = diffConfig(base, { ...base, axisNames: ['x'], units: { ...base.units, トマト: 'kg' }, order: ['なす', 'トマト', 'きゅうり'] })
    expect(Object.keys(d)).toEqual(['keys', 'maps', 'lists'])
    expect(d).toEqual({ keys: { axisNames: ['x'] }, maps: { units: { トマト: 'kg' } }, lists: { order: { add: [], remove: [], seq: ['なす', 'トマト', 'きゅうり'] } } })
  })
})
