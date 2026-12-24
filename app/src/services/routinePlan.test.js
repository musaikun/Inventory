// 店の休業日・先の日から始まる定期・期間と担当者ごとの数え（UX-001）
import { it, expect } from 'vitest'
import { scheduledOn, dayStatus, statusStats, dayRun, runKey } from './checklistSchedule.js'
import { closedOn, withWeek, validClosed } from '../../../shared/closedDays.js'
import { periodDays, byPerson } from './routineStats.js'
import { routineLine } from './routineList.js'

// 2026-12-20 は日曜
const closed = { week: [['2026-12-15', '0'], ['2026-12-24', '3']], dates: [['2026-12-31', '2027-01-02']] }
const cl = { id: 'c', name: '掃除', repeat: 'daily', startDate: '2026-12-01', items: [], closed }

it('曜日の休みは決めた日から。変えても過ぎた日は前の決まりのまま', () => {
  expect(validClosed(closed)).toBe(true)
  expect(['2026-12-13', '2026-12-20', '2026-12-23', '2026-12-27', '2026-12-30', '2027-01-01'].map(d => closedOn(closed, d))).toEqual([false, true, false, false, true, true])
  expect(withWeek(closed, '2026-12-24', '').week).toEqual([['2026-12-15', '0'], ['2026-12-24', '']])
  expect(validClosed({ week: [['2026-12-24', '0'], ['2026-12-15', '3']], dates: [] })).toBe(false)
})
it('休業日は出さず率にも数えない。「休業日にも出す」・1回だけの表・記録のある日は出る', () => {
  expect(scheduledOn(cl, '2026-12-20')).toBe(false)
  expect(dayStatus(cl, {}, '2026-12-20', '2026-12-24')).toBe('o')
  expect(statusStats(cl, {}, ['2026-12-19', '2026-12-20'], '2026-12-24').total).toBe(1)
  expect(scheduledOn({ ...cl, onClosed: true }, '2026-12-20')).toBe(true)
  expect(scheduledOn({ ...cl, repeat: 'none', startDate: '2026-12-20' }, '2026-12-20')).toBe(true)
  expect(dayRun(cl, { [runKey('c', '2026-12-20')]: { items: [], marks: { _: { s: 'done' } } } }, '2026-12-20')?.complete).toBe(true)
})
it('期間: 今月は今日まで、先月は1か月分（月末からでも）', () => {
  expect(periodDays('this', '2026-12-24')).toHaveLength(24)
  expect(periodDays('last', '2026-03-31')).toEqual(expect.arrayContaining(['2026-02-01', '2026-02-28']))
  expect(periodDays('last', '2026-03-31')).toHaveLength(28)
  expect([periodDays('28', '2026-12-24').length, periodDays('90', '2026-12-24').length]).toEqual([28, 90])
})
it('担当者ごとに足し、抜けの多い順。担当の無いものは「誰でも」', () => {
  const st = (y, n) => ({ y, n, p: 0, late: 0, total: y + n, rate: null })
  const p = id => ({ assign: 'person', assigneeId: id, assigneeName: id })
  const r = byPerson([{ cl: p('a'), stats: st(3, 1) }, { cl: p('a'), stats: st(0, 1) }, { cl: {}, stats: st(1, 0) }, { cl: p('b'), stats: st(0, 0) }], new Map([['a', '田中']]))
  expect(r.map(x => [x.name, x.stats.n, x.stats.rate])).toEqual([['田中', 2, 60], ['誰でも', 0, 100]])
})
it('先の日から始まる定期は、一覧に始まる日を出す', () => {
  expect(routineLine({ ...cl, startDate: '2027-01-05' }, '2026-12-24')).toMatch(/^1\/5から ・ 毎日/)
  expect(routineLine(cl, '2026-12-24')).not.toContain('から')
})
