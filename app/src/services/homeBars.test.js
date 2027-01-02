// @vitest-environment node
// ホームの行の進み具合のバー（UX-001・User 2027-01-02）
import { it, expect } from 'vitest'
import { homeBars, isLong } from './homeBars.js'

const today = '2027-01-02', steps = [{ text: 'a', done: true }, { text: 'b', done: false }, { text: 'c', done: false }, { text: 'd', done: false }]
const see = t => homeBars({ date: today, ...t }, today).map(b => [b.k, Math.round(b.pct), b.words, b.near])

it('サブタスクだけ・期限だけ・両方・どちらも無し', () => {
  expect(see({ steps })).toEqual([['steps', 25, '1/4', false]])
  expect(see({ deadline: '2027-01-06' })).toEqual([['due', 20, 'あと4日', false]])
  expect(see({ date: '2026-12-30', deadline: '2027-01-06', steps })).toEqual([['steps', 25, '1/4', false], ['due', 50, 'あと4日', false]])
  expect(see({})).toEqual([])
})
it('残り1日からは赤。最後の日は「今日まで」で満ちる', () => {
  expect(see({ date: '2027-01-01', deadline: '2027-01-03' })).toEqual([['due', 67, 'あと1日', true]])
  expect(see({ date: '2027-01-01', deadline: today })).toEqual([['due', 100, '今日まで', true]])
})
it('1日の業務・まだ始まらない期間・過ぎたもの・終わる日の無い進行中には、期限を出さない', () => {
  for (const t of [{ deadline: today }, { date: '2027-01-03', deadline: '2027-01-06' }, { date: '2026-12-28', deadline: '2027-01-01' }, { progress: 'doing' }]) expect(see(t)).toEqual([])
  expect([{ progress: 'doing' }, { date: today, deadline: '2027-01-06' }, { date: today, deadline: today }, { date: today, deadline: '2027-01-06', category: 'event' }].map(isLong)).toEqual([true, true, false, false])
})
