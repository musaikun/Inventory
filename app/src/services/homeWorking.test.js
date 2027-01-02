// @vitest-environment node
// 今日の一番上の「進行中」（UX-001・User 2027-01-01）
import { it, expect } from 'vitest'
import { sinceWords, startedAhead, workingRows } from './homeWorking.js'
import { homeStatus } from './homeStatus.js'

const today = '2027-01-01', now = new Date(`${today}T12:00:00`).getTime(), at = min => new Date(now - min * 60_000).toISOString()
it('始めた業務と何日も続く業務を1つに。新しく始めた順で、待っているものは後ろ', () => {
  const list = [
    { id: 'a', text: '立ち会い', date: today, dueTime: '14:00', assign: 'person', startedAt: at(30) },
    { id: 'b', text: '点検', date: '2027-01-04', dueTime: '09:00', assign: 'person', startedAt: at(5) },
    { id: 'c', text: 'まだ', date: today, waitNote: '前の担当の分' },
    { id: 'f', text: '発注', date: today, startedAt: at(1), waitNote: '店長の返事' },
    { id: 'd', text: '大掃除', date: '2026-12-29', deadline: '2027-01-05', progress: 'doing', steps: [{ done: true }, { done: false }], lastNote: { body: '窓まで' } },
    { id: 'g', text: '倉庫の整理', date: '2026-12-30', dueTime: '09:00', deadline: '2027-01-03' },
    { id: 'e', text: '看板', date: today, deadline: '2026-12-31', progress: 'waiting', waitNote: '見積もり' },
  ]
  const s = homeStatus({ today, now: '12:00', carry: list.filter(t => t.id === 'g'), tasks: [...list.filter(t => t.date === today && !t.progress), ...startedAhead(list, today)], progress: list.filter(t => t.progress) }, 99)
  const rows = workingRows(s.rows, { today, now, taskOf: id => list.find(t => t.id === id), who: () => '田中' })
  expect(rows.map(x => [x.r.title, x.lead, x.time, x.tone, x.sub])).toEqual([
    ['点検', '田中・5分前から', '予定 1/4（月）', '', ''],
    ['立ち会い', '田中・30分前から', '14:00', '', ''],
    ['倉庫の整理', '田中', '', '', ''],
    ['大掃除', '田中', '', '', '窓まで'],
    ['発注', '待ち 店長の返事', '', '', ''],
    ['看板', '待ち 見積もり', '1日遅れ', 'late', ''],
  ])
})
it('いつから: 分・時間・日。日付だけのものは今日からか何日前から', () => {
  expect([at(0), at(59), at(60), at(1440), today, '2026-12-31', ''].map(x => sinceWords(x, now))).toEqual(['たった今から', '59分前から', '1時間前から', '1日前から', '今日から', '1日前から', ''])
})
