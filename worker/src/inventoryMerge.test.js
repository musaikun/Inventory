// 同じセッションの進行中在庫は、ブラウザごとに送られてきても品目ごとに合わせる（2026-10-30 実使用）
import { describe, it, expect } from 'vitest'
import { mergeInventoryPayload } from './storeHandler.js'

const item = (qty, updatedAt) => ({ qty, unit: '個', enteredBy: 'ホスト', updatedAt })

describe('mergeInventoryPayload', () => {
  it('別のブラウザの品目を消さずに足す', () => {
    const prev = { sessionId: 's1', inventory: { トマト: item(17, 100), にら: item(2, 110) }, savedAt: 200 }
    const next = { sessionId: 's1', inventory: { 焼そば: item(2, 300) }, savedAt: 300 }
    const m = mergeInventoryPayload(prev, next)
    expect(Object.keys(m.inventory).sort()).toEqual(['にら', 'トマト', '焼そば'].sort())
    expect(m.savedAt).toBe(300)
  })

  it('同じ品目は新しい方', () => {
    const prev = { sessionId: 's1', inventory: { トマト: item(17, 500) } }
    const next = { sessionId: 's1', inventory: { トマト: item(10, 100) } }
    expect(mergeInventoryPayload(prev, next).inventory.トマト.qty).toBe(17)
  })

  it('未入力に戻した品目は、それより古い記録から生き返らない', () => {
    const prev = { sessionId: 's1', inventory: { トマト: item(17, 100) } }
    const next = { sessionId: 's1', inventory: {}, removedAt: { トマト: 200 } }
    const m = mergeInventoryPayload(prev, next)
    expect(m.inventory.トマト).toBeUndefined()
    // 戻した後に入れ直したものは残る
    const again = mergeInventoryPayload(m, { sessionId: 's1', inventory: { トマト: item(5, 300) } })
    expect(again.inventory.トマト.qty).toBe(5)
  })

  it('別のセッションなら置き換える', () => {
    const prev = { sessionId: 's1', inventory: { トマト: item(17, 100) } }
    const next = { sessionId: 's2', inventory: {} }
    expect(mergeInventoryPayload(prev, next)).toEqual(next)
  })
})

describe('mergeInventoryPayload の備考', () => {
  it('品目ごとに新しい方。消した備考（空文字）も新しければ勝つ', () => {
    const prev = { sessionId: 's1', inventory: {}, notes: { a: { text: '古い', at: 100 }, b: { text: '残る', at: 100 } } }
    const next = { sessionId: 's1', inventory: {}, notes: { a: { text: '', at: 200 }, c: { text: '新しい', at: 300 } } }
    const m = mergeInventoryPayload(prev, next)
    expect(m.notes.a.text).toBe('')
    expect(m.notes.b.text).toBe('残る')
    expect(m.notes.c.text).toBe('新しい')
  })
})

// 品目名は人が決めるので、constructor・__proto__ のような Object の項目の名前も来うる（BUG-006）
describe('mergeInventoryPayload — 品目名が Object の名前', () => {
  // 端末からは JSON で届く（__proto__ も自分の項目として持つ）
  const wire = v => JSON.parse(JSON.stringify(v).replaceAll('"PROTO"', '"__proto__"'))
  const names = ['constructor', 'PROTO', 'toString']

  it('ほかのブラウザの品目として足され、JSON に残る', () => {
    const prev = wire({ sessionId: 's1', inventory: { トマト: item(1, 100) } })
    const next = wire({ sessionId: 's1', inventory: Object.fromEntries(names.map((n, i) => [n, item(i + 2, 200)])) })
    const m = JSON.parse(JSON.stringify(mergeInventoryPayload(prev, next)))
    expect(Object.keys(m.inventory).sort()).toEqual(['__proto__', 'constructor', 'toString', 'トマト'].sort())
    expect(m.inventory.constructor.qty).toBe(2)
  })

  it('別のブラウザで未入力に戻したら消える', () => {
    const prev = wire({ sessionId: 's1', inventory: Object.fromEntries(names.map(n => [n, item(5, 100)])) })
    const next = wire({ sessionId: 's1', inventory: {}, removedAt: Object.fromEntries(names.map(n => [n, 300])) })
    const m = JSON.parse(JSON.stringify(mergeInventoryPayload(prev, next)))
    expect(Object.keys(m.inventory)).toEqual([])
    expect(Object.keys(m.removedAt).sort()).toEqual(['__proto__', 'constructor', 'toString'].sort())
  })

  it('備考も残る', () => {
    const prev = wire({ sessionId: 's1', inventory: {}, notes: {} })
    const next = wire({ sessionId: 's1', inventory: {}, notes: Object.fromEntries(names.map(n => [n, { text: 'メモ', at: 100 }])) })
    const m = JSON.parse(JSON.stringify(mergeInventoryPayload(prev, next)))
    expect(Object.keys(m.notes).sort()).toEqual(['__proto__', 'constructor', 'toString'].sort())
  })
})

