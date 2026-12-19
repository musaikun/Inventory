// 手で足した品目の記録と、破棄したセッションで足した品目を外す・戻す（User決定 2026-10-27）
import { describe, it, expect, beforeEach } from 'vitest'
import { useConfig, setItemAddSession, applyRemoteConfig } from './useConfig.js'

const cfg = useConfig()

describe('手で足した品目の記録', () => {
  beforeEach(() => {
    localStorage.clear()
    setItemAddSession(null)
    cfg.config.order = ['トマト']
    cfg.config.manualItems = []
    cfg.config.itemAdded = {}
    cfg.config.deletedItems = []
  })

  it('古いデータで分類・単位・コードが数でも、外した品目を戻せる', () => {
    setItemAddSession('s2')
    cfg.addItem('きゅうり', null, '', '')
    setItemAddSession(null)
    cfg.config.categories['きゅうり'] = 3
    cfg.config.units['きゅうり'] = 1
    cfg.config.codes['きゅうり'] = 101
    const out = cfg.removeItemsAddedIn('s2')
    expect(cfg.restoreAddedItems(out)).toBe(1)
    expect(cfg.config.categories['きゅうり']).toBe('3')
    expect(cfg.config.units['きゅうり']).toBe('1')
    expect(cfg.config.codes['きゅうり']).toBe('101')
  })

  it('セッションの最中に足した品目だけ、破棄で外す。削除した品目には入れず、戻せる', () => {
    cfg.addItem('レタス', 120, '野菜', '玉')
    setItemAddSession('s1')
    cfg.addItem('なす', null, '野菜', '本')
    setItemAddSession(null)
    expect(cfg.config.itemAdded['なす'].session).toBe('s1')
    expect(cfg.config.itemAdded['レタス'].session).toBeUndefined()

    const out = cfg.removeItemsAddedIn('s1')
    expect(out.map(r => r.name)).toEqual(['なす'])
    expect(cfg.config.order).toEqual(['トマト', 'レタス'])
    expect(cfg.config.deletedItems).not.toContain('なす')

    expect(cfg.restoreAddedItems(out)).toBe(1)
    expect(cfg.config.order).toContain('なす')
    expect(cfg.config.units['なす']).toBe('本')
    expect(cfg.config.itemAdded['なす'].session).toBe('s1')
  })

  it('名前を変えても記録は付いていく。記録を持たない config が届いても手元の記録は残す', () => {
    setItemAddSession('s1')
    cfg.addItem('なす')
    setItemAddSession(null)
    cfg.updateConfigItem('なす', '長なす', null, '')
    expect(cfg.config.itemAdded['長なす'].session).toBe('s1')
    applyRemoteConfig({ order: ['トマト', '長なす'] })
    expect(cfg.config.itemAdded['長なす'].session).toBe('s1')
  })
})
