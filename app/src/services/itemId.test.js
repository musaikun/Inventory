// @vitest-environment node
// ↑ ブラウザの機能を使わないテスト。jsdom の用意を省いて速く回す（関門の時間）
// 品目の変わらない ID（ITEM-001 I-1）
import { describe, it, expect } from 'vitest'
import { itemIdFor, ensureItemIds, renameItemId, isItemId } from './itemId.js'

describe('itemId', () => {
  it('店舗コードと名前で決まる。どの端末でも同じ値', () => {
    const a = itemIdFor('ABC123', 'トマト')
    expect(isItemId(a)).toBe(true)
    expect(itemIdFor('ABC123', 'トマト')).toBe(a)
    expect(itemIdFor('XYZ999', 'トマト')).not.toBe(a)
    expect(itemIdFor('ABC123', 'トマト缶')).not.toBe(a)
  })

  it('無い品目にだけ足す。今ある対応・消した品目の ID は残す', () => {
    const { map, added } = ensureItemIds({ 削除済み: 'it_0000000000000001' }, ['トマト', '塩'], 'S')
    expect(added).toBe(2)
    expect(map['削除済み']).toBe('it_0000000000000001')
    expect(map['トマト']).toBe(itemIdFor('S', 'トマト'))
    const again = ensureItemIds(map, ['トマト', '塩'], 'S')
    expect(again.added).toBe(0)
    expect(again.map).toBe(map)
  })

  it('名前を変えると ID が付いて行く。同じ名前で作り直した品目は別の ID', () => {
    let { map } = ensureItemIds({}, ['トマト'], 'S')
    const id = map['トマト']
    map = renameItemId(map, 'トマト', 'ミニトマト')
    expect(map['ミニトマト']).toBe(id)
    expect(map['トマト']).toBeUndefined()
    map = ensureItemIds(map, ['ミニトマト', 'トマト'], 'S').map
    expect(map['トマト']).not.toBe(id)
    expect(isItemId(map['トマト'])).toBe(true)
  })

  it('形の正しくない値は捨てて付け直す', () => {
    const { map } = ensureItemIds({ トマト: 'bad' }, ['トマト'], 'S')
    expect(map['トマト']).toBe(itemIdFor('S', 'トマト'))
  })
})

describe('Object の項目と同じ名前の品目（BUG-003）', () => {
  const names = ['constructor', 'toString', 'valueOf', '__proto__', 'hasOwnProperty']
  it('ensureItemIds: どの名前にも自分の ID を付ける', () => {
    const { map, added } = ensureItemIds({}, names, 'S1')
    expect(added).toBe(names.length)
    for (const n of names) {
      expect(Object.hasOwn(map, n), n).toBe(true)
      expect(map[n], n).toBe(itemIdFor('S1', n))
    }
    expect(Object.getPrototypeOf(map)).toBe(Object.prototype)
  })
  it('ensureItemIds: 保存して読み直した表の ID を引き継ぐ', () => {
    const { map } = ensureItemIds({}, names, 'S1')
    const again = ensureItemIds(JSON.parse(JSON.stringify(map)), names, 'S1')
    expect(again.added).toBe(0)
    for (const n of names) expect(again.map[n], n).toBe(map[n])
  })
  it('renameItemId: Object の項目の名前は ID が無いものとして扱い、付いていれば引き継ぐ', () => {
    expect(renameItemId({}, 'constructor', 'x')).toEqual({})
    const { map } = ensureItemIds({}, ['__proto__'], 'S1')
    const out = renameItemId(map, '__proto__', 'ぷろと')
    expect(out['ぷろと']).toBe(map['__proto__'])
    expect(Object.hasOwn(out, '__proto__')).toBe(false)
  })
})
