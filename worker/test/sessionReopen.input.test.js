// 再開で進行中の在庫の控えを作る側が、崩れた記録をどう読むかの固定（TS-001）
import { describe, it, expect } from 'vitest'
import { reopenInventoryPayload } from '../src/sessionReopen.js'

const P = (snap) => reopenInventoryPayload('s1', snap, 1000, 2000)

describe('reopenInventoryPayload の読み方', () => {
  it('記録が無い・崩れていれば空の控え', () => {
    for (const snap of [null, undefined, 'x', 5, {}, { items: 'abc' }, { items: [null, 'x', { qty: 1 }] }]) {
      expect(P(snap)).toEqual({ sessionId: 's1', inventory: {}, recountFlags: {}, notes: {}, removedAt: {}, savedAt: 2000 })
    }
  })
  it('数・単位・入れた人・印・メモを読み、時刻は完了の時刻を超えない', () => {
    const snap = {
      participants: [{ name: 'A', items: [{ item: 'x' }] }, null, { items: [{ item: 'y' }] }, { name: 'C', items: 'zz' }],
      items: [
        { item: 'x', qty: 3, unit: '個', at: 500, flagged: true, note: 'メモ' },
        { item: 'y', qty: '4', at: 5000 },
        { item: 'z', qty: 0, at: -1, note: '' },
      ],
    }
    expect(P(snap)).toEqual({
      sessionId: 's1',
      inventory: { x: { qty: 3, unit: '個', enteredBy: 'A', updatedAt: 500 }, z: { qty: 0, unit: '', enteredBy: '', updatedAt: 1000 } },
      recountFlags: { x: { by: '', at: 500 } },
      notes: { x: { text: 'メモ', by: '', at: 500 } },
      removedAt: {},
      savedAt: 2000,
    })
  })
  it('参加者の品目が配列でなくても、ほかの参加者は読む（文字は1字ずつ見て品目なし）', () => {
    const snap = { participants: [{ name: 'B', items: 'ab' }, { name: 'A', items: [{ item: 'x' }] }], items: [{ item: 'x', qty: 1 }] }
    expect(P(snap).inventory.x.enteredBy).toBe('A')
  })
  it('参加者・品目の並びが配列でなければ空として扱う（投げない）', () => {
    for (const participants of [5, { a: 1 }, true]) {
      expect(P({ participants, items: [{ item: 'x', qty: 1, at: 10 }] }).inventory).toEqual({ x: { qty: 1, unit: '', enteredBy: '', updatedAt: 10 } })
    }
    expect(P({ participants: [{ name: 'A', items: 7 }], items: { length: 1 } }).inventory).toEqual({})
  })
})
