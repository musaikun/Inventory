import {it,expect} from 'vitest'
import {monthlyOn,monthLabel,upcoming,personalOn,frequency} from '../../../shared/monthRules.js'
import {scheduledOn,dayRun} from './checklistSchedule.js'
it('2月・閏年・30日・31日の月末を基準にし、固定日の従来仕様も維持',()=>{
  expect(upcoming('2024-02-01',['E2'])).toEqual(['2024-02-27','2024-03-29','2024-04-28'])
  expect(monthlyOn('2025-02-26','E2')).toBe(true)
  expect(monthlyOn('2025-02-28','29')).toBe(true)
  expect(monthLabel('E6')).toBe('月末の6日前')
})
it('第5と最終を区別し、開始日より前の予定を作らない',()=>{
  expect(monthlyOn('2026-02-23','W51')).toBe(false)
  expect(monthlyOn('2026-02-23','WL1')).toBe(true)
  expect(upcoming('2026-03-10',['W11'])[0]).toBe('2026-04-06')
  expect(upcoming('2026-03-10',['W51'])[0]).toBe('2026-03-30')
  expect(monthLabel('WL1')).toBe('最終月曜日')
})
it('営業日は土日・昭和の日を除外、休日の月末は前の平日',()=>{
  expect(monthlyOn('2026-04-28','B1')).toBe(true)
  expect(monthlyOn('2026-05-29','B0')).toBe(true)
  expect(monthlyOn('2026-05-31','B0')).toBe(false)
})
it('個人の複数曜日・毎月・不正値',()=>{
  expect(personalOn('2026-03-01','weekly:1,3','2026-03-04')).toBe(true)
  expect(personalOn('2026-03-01','monthly:WL1','2026-03-30')).toBe(true)
  for(const r of ['monthly:W61','monthly:E0','monthly:B16','monthly:WL1,1','weekly:7']) expect(frequency(r)).toBe(false)
})
it('休止両端は除外し、実施記録は保持。翌日再開',()=>{
  const cl={id:'r',startDate:'2026-01-01',repeat:'daily',breaks:[['2026-01-03','2026-01-05']]}
  for(const d of ['03','04','05']) expect(scheduledOn(cl,'2026-01-'+d)).toBe(false)
  expect(scheduledOn(cl,'2026-01-06')).toBe(true)
  expect(dayRun(cl,{},'2026-01-03')).toBeNull()
  const runs={'r|2026-01-03|':{items:[],marks:{_:{s:'done'}}}}
  expect(dayRun(cl,runs,'2026-01-03').complete).toBe(true)
})
