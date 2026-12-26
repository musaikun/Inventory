import { it, expect } from 'vitest'
import { routineState, routineLine } from './routineList.js'

const cl = x => ({ id: 'c', name: '掃除', repeat: 'daily', startDate: '2026-01-01', ...x })
it('稼働中・停止中・終了済みに分ける。1回だけは、その日が過ぎたら終了済み', () => {
  expect([cl(), cl({ paused: true }), cl({ repeat: 'none' }), cl({ repeat: 'none', startDate: '2026-12-24' })].map(c => routineState(c, '2026-12-24'))).toEqual([0, 1, 2, 0])
})
it('2行目に繰り返し・担当・項目の数・今のお休みを出す', () => {
  expect(routineLine(cl({ items: [{ id: 'a' }, { id: 'b' }], breaks: [['2026-12-20', '2026-12-28']] }), '2026-12-24')).toBe('毎日 ・ 誰でも ・ 2項目 ・ お休み中 12/28まで')
  expect(routineLine(cl({ assign: 'person', assigneeName: '田中', breaks: [['2026-12-20', '2026-12-21']] }), '2026-12-24')).toBe('毎日 ・ 田中')
})
