// 定期の回ごとのスキップと終了日（UX-001）
import { it, expect } from 'vitest'
import { dayRun, dayStatus, statusStats, scheduledOn, runKey, checklistHistory } from './checklistSchedule.js'
import { routineState } from './routineList.js'

const cl = { id: 'c', name: '開店', repeat: 'daily', startDate: '2026-12-01', items: [{ id: 'a', text: 'A' }, { id: 'b', text: 'B' }] }
const run = (date, marks) => ({ [runKey('c', date)]: { items: cl.items, marks } })
const S = { s: 'skip', by: 'x' }, D = { s: 'done', by: 'x' }

it('全部見送った日は「やった」にも「抜け」にも数えない', () => {
  const runs = { ...run('2026-12-01', { a: S, b: S }), ...run('2026-12-02', { a: S, b: D }) }
  expect(dayRun(cl, runs, '2026-12-01').skipped).toBe(true)
  expect(dayStatus(cl, runs, '2026-12-01', '2026-12-10')).toBe('s')
  expect(dayStatus(cl, runs, '2026-12-02', '2026-12-10')).toBe('y')
  expect(statusStats(cl, runs, ['2026-12-01', '2026-12-02', '2026-12-03'], '2026-12-10')).toMatchObject({ y: 1, n: 1, total: 2, rate: 50 })
  expect(checklistHistory(cl, runs, { today: '2026-12-02', days: 2 }).map(x => x.status)).toEqual(['done', 'skip'])
})
it('終了日の日までは出て、翌日から出ない。記録のある日は残る', () => {
  const c = { ...cl, endDate: '2026-12-05' }
  expect(scheduledOn(c, '2026-12-05')).toBe(true)
  expect(scheduledOn(c, '2026-12-06')).toBe(false)
  expect(dayRun(c, run('2026-12-06', { a: D }), '2026-12-06')?.done).toBe(1)
  expect([routineState(c, '2026-12-05'), routineState(c, '2026-12-06')]).toEqual([0, 2])
})
