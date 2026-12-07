// @vitest-environment jsdom
import { describe, it, expect, beforeEach } from 'vitest'
import { readMenuOrder, writeMenuOrder, applyMenuOrder, moveKey } from './menuOrder.js'

const L = ['stock', 'order', 'sort', 'history', 'settings'].map(key => ({ key }))
describe('メニューの並び（端末ごと）', () => {
  beforeEach(() => localStorage.clear())
  it('覚えた並びで並べ、無いものは決まりの並びのまま後ろへ', () => {
    expect(applyMenuOrder(L, ['history', 'stock']).map(s => s.key)).toEqual(['history', 'stock', 'order', 'sort', 'settings'])
    expect(applyMenuOrder(L, []).map(s => s.key)).toEqual(['stock', 'order', 'sort', 'history', 'settings'])
    expect(applyMenuOrder(L, ['gone', 'settings']).map(s => s.key)).toEqual(['settings', 'stock', 'order', 'sort', 'history'])
  })
  it('動かす・覚える・初めに戻す', () => {
    expect(moveKey(['a', 'b', 'c', 'd'], 'd', 'b')).toEqual(['a', 'd', 'b', 'c'])
    expect(moveKey(['a', 'b', 'c', 'd'], 'a', 'c')).toEqual(['b', 'c', 'a', 'd'])
    writeMenuOrder(['order', 'stock'])
    expect(readMenuOrder()).toEqual(['order', 'stock'])
    writeMenuOrder([])
    expect(readMenuOrder()).toEqual([])
  })
})
