// ホームの「表示」の絞り込み: 自分の担当には「誰でも」も入れ、隠れている数を必ず数える（UX-001・User 2026-12-26）
import { describe, it, expect } from 'vitest'
import { ALL, LATE, MINE, PROGRESS, ROUTINES, TASKS, countHidden, countLeft, isForMe, keeps, readView } from './homeFilter.js'

const x = (kind, o = {}) => ({ kind, me: false, late: false, done: false, ...o })
describe('自分の担当', () => {
  it('自分・誰でも・全員は入れ、ほかの人の担当と担当未定は入れない', () => {
    expect(isForMe({ assign: 'person' }, true)).toBe(true)
    expect(isForMe({ assign: 'person', claimed: true }, false)).toBe(false)
    for (const assign of ['anyone', 'all', null, undefined]) expect(isForMe({ assign }, false), String(assign)).toBe(true)
    expect(isForMe({ assign: 'none' }, false)).toBe(false)
  })
})
describe('絞り込み', () => {
  const items = [x('task', { me: true }), x('task', { late: true }), x('task', { me: true, done: true }), x('routine', { me: true }), x('progress', { late: true }), x('past', { me: true, late: true }), x('event')]
  it('期限超過は「遅れ・期限超過」だけに出し、予定は「すべて」だけに出す', () => {
    expect([ALL, MINE, LATE, TASKS, ROUTINES, PROGRESS].map(f => keeps(f, x('past', { late: true, me: true })))).toEqual([false, false, true, false, false, false])
    expect([ALL, MINE, LATE, TASKS, ROUTINES, PROGRESS].map(f => keeps(f, x('event')))).toEqual([true, false, false, false, false, false])
  })
  it('まだの数と、隠れている数', () => {
    expect(countLeft(items)).toEqual([5, 2, 3, 2, 1, 1])
    expect([ALL, MINE, LATE, TASKS, ROUTINES, PROGRESS].map(f => countHidden(items, f))).toEqual([0, 3, 3, 3, 4, 4])
  })
})
describe('覚えた表示', () => {
  it('読めない・範囲の外の値は初めの形に', () => {
    const start = { day: '', filter: 0, order: 0 }
    for (const raw of [null, '', '{', '3', 'null', '{"day":1,"filter":9,"order":-1}', '{"filter":"1","order":1.5}']) expect(readView(raw, 6), String(raw)).toEqual(start)
    expect(readView('{"day":"2026-12-26","filter":1,"order":5}', 6)).toEqual({ day: '2026-12-26', filter: 1, order: 5 })
  })
})
