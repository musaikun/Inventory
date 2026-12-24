// 時刻の意味（shared/taskTime・UX-001）: 遅れの数え方と言葉
import { it, expect } from 'vitest'
import { timeModeOf, lateTime, timeWords } from '../../../shared/taskTime.js'
import { homeStatus } from './homeStatus.js'
import { lateness } from './doneHistory.js'

it('時刻が無ければ持たず、終わりがあれば「から」', () => {
  expect(timeModeOf('by', null, null)).toBeNull()
  expect(timeModeOf('x', '15:00', null)).toBeNull()
  expect(timeModeOf('by', '15:00', '16:00')).toBe('from')
})
it('「から」だけのものは、始まりを過ぎても遅れにしない', () => {
  expect(lateTime('15:00', null, 'by')).toBe('15:00')
  expect(lateTime('15:00', null, null)).toBe('15:00')
  expect(lateTime('15:00', null, 'from')).toBeNull()
  expect(lateTime('15:00', '16:00', 'from')).toBe('16:00')
  const t = { id: 'a', text: '準備', date: '2026-12-24', dueTime: '09:00' }
  const tag = timeMode => homeStatus({ today: '2026-12-24', now: '12:00', tasks: [{ ...t, timeMode }] }).rows[0].tag
  expect(tag('by')?.k).toBe('late')
  expect(tag('from')).toBeNull()
})
it('言葉', () => {
  expect([timeWords('15:00', null, 'by'), timeWords('15:00', null, 'from'), timeWords('15:00', '16:00', 'from'), timeWords('15:00', null, null), timeWords('', '', 'by')])
    .toEqual(['15:00までに', '15:00から', '15:00〜16:00', '15:00', ''])
})
it('履歴の遅れも、「から」だけなら その日のうちは遅れにしない', () => {
  const t = { id: 'a', text: '準備', date: '2026-12-24', dueTime: '09:00', doneAt: new Date(2026, 11, 24, 12).toISOString() }
  expect(lateness({ ...t, timeMode: 'by' })?.late).toBe(true)
  expect(lateness({ ...t, timeMode: 'from' })?.late).toBe(false)
})
