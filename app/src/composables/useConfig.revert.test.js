// 変更の記録から品目の値を前へ戻す（「この変更を戻す」・services/changeUndo.js の計画を当てる）
import { describe, it, expect, beforeEach } from 'vitest'
import { useConfig } from './useConfig.js'

const cfg = useConfig()
const c = cfg.config

describe('revertItemFields', () => {
  beforeEach(() => {
    localStorage.clear()
    c.order = ['トマト', '塩']
    c.units = { トマト: '箱' }; c.prices = { トマト: 120 }; c.lotSizes = {}; c.reorderPoints = {}; c.categories = {}; c.codes = {}
    c.hiddenItems = ['塩']; c.hiddenAuto = []; c.hiddenAt = { 塩: '2026-12-01T00:00:00Z' }
  })

  it('前の値へ。null は外す。数は数・発注の単位は文字で持つ', () => {
    expect(cfg.revertItemFields('トマト', { units: '個', prices: null, lotSizes: 10, reorderPoints: '3' })).toBe(true)
    expect(c.units.トマト).toBe('個')
    expect('トマト' in c.prices).toBe(false)
    expect(c.lotSizes.トマト).toBe('10')
    expect(c.reorderPoints.トマト).toBe(3)
  })

  it('非表示を戻す・隠し直す。無い品目は何もしない', () => {
    cfg.revertItemFields('塩', {}, false)
    expect(c.hiddenItems).toEqual([])
    expect(c.hiddenAt.塩).toBeUndefined()
    cfg.revertItemFields('トマト', {}, true)
    expect(c.hiddenItems).toEqual(['トマト'])
    expect(cfg.revertItemFields('無い', { units: '個' })).toBe(false)
  })
})
