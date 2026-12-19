// まとめ役の鍵（ホストトークン）を店と種類ごとに持つ（composables/syncRoomApi.ts）
import { describe, it, expect, beforeEach } from 'vitest'
import { shopCode } from './useStore.js'
import { loadHostToken, saveHostToken, clearHostTokenOf, typeQuery } from './syncRoomApi.js'

describe('ホストトークン', () => {
  beforeEach(() => { localStorage.clear(); shopCode.value = 'ABCDEF' })

  it('棚卸と発注の鍵は別に持ち、片方を消してももう片方は残る', () => {
    saveHostToken('t-stock', 'stock')
    saveHostToken('t-order', 'order')
    expect(loadHostToken('stock')).toBe('t-stock')
    expect(loadHostToken('order')).toBe('t-order')
    clearHostTokenOf('order')
    expect(loadHostToken('order')).toBe('')
    expect(loadHostToken('stock')).toBe('t-stock')
  })

  it('店ごとに分かれる。店コードが無ければ持たない', () => {
    saveHostToken('t-a', 'stock')
    shopCode.value = 'GHIJKL'
    expect(loadHostToken('stock')).toBe('')
    shopCode.value = ''
    saveHostToken('t-x', 'stock')
    expect(loadHostToken('stock')).toBe('')
  })

  it('発注のルームだけ type を付ける', () => {
    expect(typeQuery('order')).toBe('?type=order')
    expect(typeQuery('stock')).toBe('')
  })
})
