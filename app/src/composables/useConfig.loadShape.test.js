// 品目リストを読み込むときの形の揃え方（REF-001・User 2026-12-14 案 A: 値は捨てない・形だけ揃える）
import { describe, it, expect, beforeEach } from 'vitest'
import { useConfig, applyRemoteConfig } from './useConfig.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'

const cfg = useConfig()

describe('読み込みの形', () => {
  beforeEach(() => {
    localStorage.clear()
    localStorage.setItem(STORAGE_KEYS.shopCode, 'SHOP01')
    cfg.setEmptyList()
  })

  it('名前の並び: 文字はそのまま・数は文字に・名前になれない値だけ外す', () => {
    applyRemoteConfig({ order: ['トマト', 123, null, { a: 1 }, ''], hiddenItems: ['トマト', 7, null], hiddenAuto: 'x' })
    expect(cfg.config.order).toEqual(['トマト', '123', ''])
    expect(cfg.config.hiddenItems).toEqual(['トマト', '7'])
    expect(cfg.config.hiddenAuto).toEqual([])
  })

  it('表: 中の値は確かめずに残す。配列は同じ中身のオブジェクトに、オブジェクトでない値は空の表に', () => {
    applyRemoteConfig({ order: ['トマト'], units: { トマト: 1 }, prices: { トマト: '120' }, categories: ['野菜'], codes: 'abc', dictionary: null })
    expect(cfg.config.units).toEqual({ トマト: 1 })
    expect(cfg.config.prices).toEqual({ トマト: '120' })
    expect(cfg.config.categories).toEqual({ 0: '野菜' })
    expect(cfg.config.codes).toEqual({})
    expect(cfg.config.dictionary).toEqual({})
  })

  it('軸の名前は位置を変えずに名前でない値を空に、分類先は名前の並びと同じ揃え方', () => {
    applyRemoteConfig({ order: ['トマト'], axisNames: [null, '仕入先', 3], axisGroupsA: ['冷蔵', null, 2], axisGroupsB: 'x' })
    expect(cfg.config.axisNames).toEqual(['', '仕入先', '3'])
    expect(cfg.config.axisGroupsA).toEqual(['冷蔵', '2'])
    expect(cfg.config.axisGroupsB).toEqual([])
  })

  it('端末に保存した設定の手で足した品目も同じ揃え方', async () => {
    const { vi } = await import('vitest')
    localStorage.setItem(STORAGE_KEYS.config, JSON.stringify({ order: ['トマト'], manualItems: ['トマト', 5, null] }))
    vi.resetModules()
    const fresh = (await import('./useConfig.js')).useConfig()
    expect(fresh.config.manualItems).toEqual(['トマト', '5'])
  })
})
