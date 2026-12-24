import { describe, it, expect } from 'vitest'
import { arrangeToday, methodOf } from './homeToday.js'

const row = (id, x = {}) => ({ key: id, id, src: 'shared', title: id, time: '', method: 2, owner: '誰でも', created: '', done: false, offer: false, ...x })
const ids = gs => gs.map(g => [g.title, g.rows.map(r => r.id).join('')])

describe('今日のタスクの並べ方', () => {
  const rows = [
    row('a', { time: '15:00', created: '2026-12-02', method: 1, owner: '田中' }),
    row('b', { created: '2026-12-03', method: 0, src: 'mine', owner: '自分のみ' }),
    row('c', { time: '09:00', created: '2026-12-01', method: 1, owner: '佐藤' }),
    row('d', { done: true, method: 1, owner: '田中' }),
    row('e', { method: 3, src: 'team', owner: '複数人' }),
  ]
  it('時刻順は時刻なしが後ろ。済んだものは出さない', () => expect(ids(arrangeToday(rows, 0))).toEqual([['', 'cabe']]))
  it('担当方法順は区切りごとに、済み / 全部を数える', () => {
    const g = arrangeToday(rows, 1)
    expect(ids(g)).toEqual([['自分のみ', 'b'], ['担当者指定', 'ca'], ['全員完了', 'e']])
    expect([g[1].done, g[1].total]).toEqual([1, 3])
  })
  it('登録順と新着順は逆。登録した時刻が分からないものは、どちらも後ろ', () => {
    expect(ids(arrangeToday(rows, 2))).toEqual([['', 'cabe']])
    expect(ids(arrangeToday(rows, 3))).toEqual([['', 'bace']])
  })
  it('担当者順は人ごとに区切る', () => expect(arrangeToday(rows, 4).map(g => g.rows.map(r => r.id).join('')).sort()).toEqual(['a', 'b', 'c', 'e']))
  it('担当方法: 引き受けた「誰でも」は誰でものまま', () => {
    expect([{ assign: 'person' }, { assign: 'person', claimed: true }, { assign: 'anyone' }, { assign: 'all' }, { assign: 'none' }, null].map(methodOf)).toEqual([1, 2, 2, 3, 4, 2])
  })
})
