// 定期の持ち越し・1日だけの変更で選べる日・後の日に済ませた数（UX-001）
import { it, expect } from 'vitest'
import { carriedSlots, nextFreeDays, statusStats, runKey } from './checklistSchedule.js'
import { homeStatus } from './homeStatus.js'

const today = '2026-12-24'
const cl = { id: 'c', name: '清掃', items: [], repeat: 'daily', startDate: '2026-12-01', dueTimes: [] }
const run = (d, at) => ({ [runKey('c', d, '')]: { items: [], marks: { _: { s: 'done', at, by: '高木' } } } })
const noon = d => new Date(2026, 11, d, 12).toISOString()

it('持ち越すのは、入れた日から昨日までの済んでいない回だけ', () => {
  expect(carriedSlots([cl], {}, today)).toEqual([])
  const c = { ...cl, carryFrom: '2026-12-21' }
  expect(carriedSlots([c], run('2026-12-22', noon(22)), today).map(s => s.date)).toEqual(['2026-12-21', '2026-12-23'])
  expect(carriedSlots([{ ...c, paused: true }, { ...c, deletedAt: 'x' }], {}, today)).toEqual([])
  expect(carriedSlots([{ ...c, breaks: [['2026-12-21', '2026-12-22']] }], {}, today).map(s => s.date)).toEqual(['2026-12-23'])
  expect(carriedSlots([{ ...c, carryFrom: '2026-01-01', startDate: '2026-01-01' }], {}, today)).toHaveLength(30)
})
it('ホームでは期限超過に、元の日付つきで出す。押すとその日を開く', () => {
  const { rows } = homeStatus({ today, now: '10:00', carried: carriedSlots([{ ...cl, carryFrom: '2026-12-22' }], {}, today) })
  expect(rows.map(r => [r.past, r.tag.label, r.right, r.ref.date])).toEqual([[true, '2日遅れ', '12/22の分', '2026-12-22'], [true, '1日遅れ', '12/23の分', '2026-12-23']])
  expect(new Set(rows.map(r => r.key)).size).toBe(2)
})
it('1日だけ直せるのは、休みでも記録つきでもない予定の日', () => {
  const c = { ...cl, breaks: [['2026-12-25', '2026-12-25']] }
  expect(nextFreeDays(c, run(today, noon(24)), today, 2)).toEqual(['2026-12-26', '2026-12-27'])
})
it('やった数のうち、後の日に済ませた分を分ける', () => {
  const runs = { ...run('2026-12-21', noon(21)), ...run('2026-12-22', noon(24)) }
  expect(statusStats(cl, runs, ['2026-12-21', '2026-12-22', '2026-12-23'], today)).toMatchObject({ y: 2, n: 1, late: 1 })
})
