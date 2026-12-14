// 品目の値を1つずつ直す操作: 画像・包装・点検の空欄埋め・取込で除いた行・入数と前月・ジャンル
// （REF-001: 品目の編集を別のファイルへ移すときに、テストの無かった操作の動きを留める）
import { describe, it, expect, beforeEach } from 'vitest'
import { useConfig } from './useConfig.js'

const cfg = useConfig()

describe('useConfig 品目の値を直す', () => {
  beforeEach(() => {
    localStorage.clear()
    Object.assign(cfg.config, {
      order: ['トマト', 'レタス', '牛乳'],
      categories: { 'トマト': '野菜', 'レタス': '野菜', '牛乳': '乳製品' },
      codes: {}, units: {}, prices: {}, lotSizes: {}, prevMonths: {}, packs: {}, images: {},
      importExcluded: null,
    })
  })

  it('setItemImage: 付け替えて前の参照を返す。null で外す。知らない品目は undefined', () => {
    expect(cfg.setItemImage('トマト', 'S1/a')).toBe(null)
    expect(cfg.setItemImage('トマト', 'S1/b')).toBe('S1/a')
    expect(cfg.config.images['トマト']).toBe('S1/b')
    expect(cfg.setItemImage('トマト', null)).toBe('S1/b')
    expect(cfg.config.images['トマト']).toBeUndefined()
    expect(cfg.setItemImage('無い', 'S1/c')).toBeUndefined()
  })

  it('setItemPack: 渡した欄だけ変える。入数は文字・間の単位は8文字まで・ケースの名前が「ケース」なら持たない', () => {
    expect(cfg.setItemPack('牛乳', { lotSize: '12', inner: { name: ' パック入りの袋もの ', size: '6' }, caseName: '箱', step: 'inner' })).toBe(true)
    expect(cfg.config.lotSizes['牛乳']).toBe('12')
    expect(cfg.config.packs['牛乳']).toEqual({ inner: { name: 'パック入りの袋も', size: 6 }, caseName: '箱', step: 'inner' })
    cfg.setItemPack('牛乳', { caseName: 'ケース', step: 'bad' })
    expect(cfg.config.packs['牛乳']).toEqual({ inner: { name: 'パック入りの袋も', size: 6 } })
    cfg.setItemPack('牛乳', { inner: null, lotSize: 0 })
    expect(cfg.config.packs['牛乳']).toBeUndefined()
    expect(cfg.config.lotSizes['牛乳']).toBeUndefined()
    cfg.setItemPack('牛乳', { inner: { size: 3 } })
    expect(cfg.config.packs['牛乳']).toEqual({ inner: { name: '袋', size: 3 } })
    expect(cfg.setItemPack('無い', { lotSize: 1 })).toBe(false)
  })

  it('patchItem: 渡した欄だけ。ジャンルが変われば置き直す。単価は正の数だけ', () => {
    expect(cfg.patchItem('トマト', { unit: ' 個 ', price: '120', category: '乳製品', code: 'A1' })).toBe(true)
    expect(cfg.config.units['トマト']).toBe('個')
    expect(cfg.config.prices['トマト']).toBe(120)
    expect(cfg.config.codes['トマト']).toBe('A1')
    expect(cfg.config.order).toEqual(['レタス', '牛乳', 'トマト'])
    cfg.patchItem('トマト', { price: '0', unit: '' })
    expect(cfg.config.prices['トマト']).toBeUndefined()
    expect(cfg.config.units['トマト']).toBeUndefined()
    expect(cfg.patchItem('無い', { unit: '個' })).toBe(false)
  })

  it('dropImportExcluded: 1行外して数を1つ減らす。無い行は false', () => {
    cfg.config.importExcluded = { at: 'x', total: 3, rows: [{ name: 'a' }, { name: 'b' }] }
    expect(cfg.dropImportExcluded(0)).toBe(true)
    expect(cfg.config.importExcluded).toEqual({ at: 'x', total: 2, rows: [{ name: 'b' }] })
    expect(cfg.dropImportExcluded(5)).toBe(false)
    cfg.config.importExcluded = { rows: [{ name: 'a' }] }
    cfg.dropImportExcluded(0)
    expect(cfg.config.importExcluded.total).toBe(0)
  })

  it('setItemExtras と setItemCategory: 空で外す', () => {
    cfg.setItemExtras('レタス', { lotSize: ' 10 ', prevMonth: '5' })
    expect([cfg.config.lotSizes['レタス'], cfg.config.prevMonths['レタス']]).toEqual(['10', '5'])
    cfg.setItemExtras('レタス', { lotSize: '' })
    expect(cfg.config.lotSizes['レタス']).toBeUndefined()
    expect(cfg.config.prevMonths['レタス']).toBe('5')
    expect(cfg.setItemCategory('レタス', ' 葉物 ')).toBe(true)
    expect(cfg.config.categories['レタス']).toBe('葉物')
    expect(cfg.config.order).toEqual(['トマト', 'レタス', '牛乳'])   // ジャンルだけ。並びは変えない
    cfg.setItemCategory('レタス', null)
    expect(cfg.config.categories['レタス']).toBeUndefined()
    expect(cfg.setItemExtras('無い', {})).toBe(false)
    expect(cfg.setItemCategory('無い', 'x')).toBe(false)
  })
})
