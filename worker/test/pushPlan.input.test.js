// 通知の計画が崩れた入力をどう読むかの固定（TS へ移す前の JS の動きに合わせる。TS-001）
import { describe, it, expect } from 'vitest'
import { prefsFor, planNotifications, usualHour } from '../src/pushPlan.js'

const jst = (s) => new Date(s.replace(' ', 'T') + ':00+09:00')
const now = jst('2026-10-05 14:00')   // 月曜
const plan = (schedules) => planNotifications({ now, prefs: prefsFor(), schedules }).map(x => x.payload.body + '|' + x.key)

describe('発注の締切の読み方', () => {
  it('物でない・days が配列でない・曜日が違う・時刻が読めない予定は飛ばす', () => {
    expect(plan([null, 'x', 5, { days: 1, deadline: '15:00' }, { days: [2], deadline: '15:00' }, { days: [1], deadline: '3pm' }, { days: [1] }])).toEqual([])
  })
  it('名前が無ければ「発注」・id が無ければ名前を印に使う', () => {
    expect(plan([{ days: [1], deadline: '15:00' }])).toEqual(['「発注」の発注の締切は 15:00 です（あと1時間）🧾|ord:2026-10-05:発注:60'])
    expect(plan([{ days: [1], deadline: '15:00', name: 42, id: 0 }]))
      .toEqual(['「42」の発注の締切は 15:00 です（あと1時間）🧾|ord:2026-10-05:0:60'])
  })
  it('締切は数にしてから読む・1桁の時も読む', () => {
    expect(plan([{ days: [1], deadline: { toString: () => '15:30' }, id: 'a' }])).toEqual(['「発注」の発注の締切は 15:30 です（あと1時間30分）🧾|ord:2026-10-05:a:60'])
  })
})

describe('usualHour の読み方', () => {
  it('空・読めない時刻は数えない', () => {
    expect(usualHour(['', null, undefined, 'x', '2026-10-01T00:10:00Z', '2026-10-02T00:40:00Z', '2026-10-03T01:20:00Z'])).toBe(9)
    expect(usualHour(null)).toBeNull()
    expect(usualHour(undefined)).toBeNull()
  })
  it('同じ日は最初の時刻だけ', () => {
    expect(usualHour(['2026-10-01T05:00:00Z', '2026-10-01T00:00:00Z', '2026-10-02T00:00:00Z', '2026-10-03T00:00:00Z'])).toBe(9)
  })
})

describe('prefsFor の読み方', () => {
  it('0〜23 の整数でなければ9時', () => {
    for (const h of [-1, 24, 7.5, '7', null]) expect(prefsFor(h).hour).toBe(9)
    expect(prefsFor(undefined).hour).toBe(9)
    expect(prefsFor(0).hour).toBe(0)
  })
})
