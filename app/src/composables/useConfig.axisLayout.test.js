// 並び替え（軸）のまとめての操作: ジャンルを写す・今の姿を取って戻す・数えた順の場所を入れる・並べ直す
// （REF-001: 軸の操作を別のファイルへ移す前に、テストの無かった操作の今の動きを留める）
import { describe, it, expect, beforeEach } from 'vitest'
import { useConfig, ROUTE } from './useConfig.js'

const cfg = useConfig()

describe('useConfig 並び替えのまとめての操作', () => {
  beforeEach(() => {
    localStorage.clear()
    Object.assign(cfg.config, {
      order: ['トマト', 'レタス', '牛乳', '卵'],
      categories: { 'トマト': '野菜', 'レタス': '野菜', '牛乳': '乳製品' },
      categoryCodes: { '乳製品': 1, '野菜': 2 },
      axisNames: ['場所', ''],
      axisGroupsA: [], tagsA: {}, tagsArchiveA: {}, axisItemOrderA: [],
      axisGroupsR: [], tagsR: {}, tagsArchiveR: {}, axisItemOrderR: [], routeMore: [],
    })
  })

  it('copyCategoriesToAxis: ジャンルをコード順で分類先にし、品目を割り当てる（既にある割り当ては残す）', () => {
    cfg.config.tagsA = { 'トマト': ['棚'] }
    cfg.config.axisGroupsA = ['棚']
    expect(cfg.copyCategoriesToAxis(0)).toBe(2)
    expect(cfg.config.axisGroupsA).toEqual(['棚', '乳製品', '野菜'])
    expect(cfg.config.tagsA).toEqual({ 'トマト': ['棚', '野菜'], 'レタス': ['野菜'], '牛乳': ['乳製品'] })
    expect(cfg.copyCategoriesToAxis(0)).toBe(2)   // 2回目も同じ（増えない）
    expect(cfg.config.axisGroupsA).toEqual(['棚', '乳製品', '野菜'])
    expect(cfg.copyCategoriesToAxis(5)).toBe(false)
  })

  it('axisLayoutSnapshot と restoreAxisLayout: 並び・分類先・割り当てを戻す（もう無い品目は戻さない）', () => {
    cfg.addAxisGroup(0, '冷蔵庫')
    cfg.addAxisGroup(0, '棚')
    cfg.addItemToGroup(0, '牛乳', '冷蔵庫')
    cfg.addItemToGroup(0, 'トマト', '棚')
    cfg.setAxisItemOrder(0, ['卵', '牛乳'])
    const snap = cfg.axisLayoutSnapshot(0)
    expect(snap).toEqual({
      axisIndex: 0,
      itemOrder: ['卵', '牛乳', 'トマト', 'レタス'],
      groups: ['冷蔵庫', '棚'],
      tags: { '牛乳': ['冷蔵庫'], 'トマト': ['棚'] },
    })
    cfg.removeAxisGroup(0, '冷蔵庫')
    cfg.addItemToGroup(0, 'レタス', '棚')
    cfg.setAxisItemOrder(0, ['レタス'])
    cfg.config.order = ['トマト', 'レタス', '卵']   // 牛乳は消えた
    expect(cfg.restoreAxisLayout(snap)).toBe(true)
    expect(cfg.config.axisGroupsA).toEqual(['冷蔵庫', '棚'])
    expect(cfg.config.tagsA).toEqual({ 'トマト': ['棚'] })
    expect(cfg.config.tagsArchiveA['レタス']).toBeUndefined()
    expect(cfg.config.axisItemOrderA).toEqual(['卵', '牛乳', 'トマト', 'レタス'])
    expect(cfg.axisLayoutSnapshot(7)).toBe(null)
    expect(cfg.restoreAxisLayout(null)).toBe(false)
  })

  it('applyCountPlaces: 場所を歩く順で先頭に、前からの分類先は後ろに。同じ品目は複数の場所に入る', () => {
    cfg.config.axisGroupsR = ['倉庫']
    cfg.config.tagsR = { '卵': ['倉庫'] }
    expect(cfg.applyCountPlaces(ROUTE, [
      { name: ' 冷蔵庫 ', items: ['牛乳', '卵', '無い品目'] },
      { name: '', items: ['トマト'] },
      { name: '棚', items: ['トマト', '卵'] },
    ])).toBe(true)
    expect(cfg.config.axisGroupsR).toEqual(['冷蔵庫', '棚', '倉庫'])
    expect(cfg.config.tagsR).toEqual({ '牛乳': ['冷蔵庫'], '卵': ['冷蔵庫', '棚'], 'トマト': ['棚'] })
    expect(cfg.config.tagsArchiveR['卵']).toEqual(['冷蔵庫', '棚'])
    expect(cfg.applyCountPlaces(ROUTE, null)).toBe(false)
  })

  it('reorderAxisItems: 渡した品目が今いる位置の集合へ、新しい順で置き直す（ほかは動かない）', () => {
    expect(cfg.reorderAxisItems(0, ['卵', 'トマト'])).toBe(true)
    expect(cfg.axisItemSequence(0)).toEqual(['卵', 'レタス', '牛乳', 'トマト'])
    expect(cfg.reorderAxisItems(0, ['卵'])).toBe(false)
    expect(cfg.reorderAxisItems(0, ['卵', '卵'])).toBe(false)
    expect(cfg.reorderAxisItems(0, ['卵', '無い'])).toBe(false)
    expect(cfg.reorderAxisItems(5, ['卵', 'トマト'])).toBe(false)
  })

  it('addItemsToGroup: 知っている品目だけまとめて入れ、入れた数を返す', () => {
    expect(cfg.addItemsToGroup(0, ['トマト', '無い', 'レタス'], ' 棚 ')).toBe(2)
    expect(cfg.addItemsToGroup(0, ['トマト'], '棚')).toBe(0)
    expect(cfg.config.tagsA).toEqual({ 'トマト': ['棚'], 'レタス': ['棚'] })
    expect(cfg.config.tagsArchiveA).toEqual({ 'トマト': ['棚'], 'レタス': ['棚'] })
    expect(cfg.addItemsToGroup(0, 'トマト', '棚')).toBe(0)
  })
})
