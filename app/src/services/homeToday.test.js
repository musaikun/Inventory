import { describe, it, expect } from 'vitest'
import { byTime, whoOf } from './homeToday.js'

const who = (t, x = {}) => whoOf(t, { mine: false, done: false, doneByMe: false, ...x })
describe('今日のタスクの分け方', () => {
  it('自分の担当と「全員」は自分、ほかの人の担当（引き受け済みも）は自分以外', () => {
    expect([who({ assign: 'person' }, { mine: true }), who({ assign: 'all' }), who({ assign: 'person' }), who({ assign: 'person', claimed: true })]).toEqual(['me', 'me', 'others', 'others'])
  })
  it('「誰でも」（担当の値が無い古い業務も）は引き受けられる、未定は担当者未定', () => {
    expect([who({ assign: 'anyone' }), who({}), who({ assign: 'none' })]).toEqual(['offer', 'offer', 'none'])
  })
  it('引き受けられない参加の申請・管理者だけの業務・担当の無いチェック表は、引き受けられるに入れない', () => {
    expect([who({ assign: 'anyone', kind: 'staff_join' }), who({ assign: 'anyone', visibility: 'admin' }), who(undefined)]).toEqual(['me', 'me', 'me'])
  })
  it('「誰でも」と未定は、済ませた人の分に数える', () => {
    for (const assign of ['anyone', 'none']) expect([who({ assign }, { done: true, doneByMe: true }), who({ assign }, { done: true })], assign).toEqual(['me', 'others'])
  })
  it('時刻順は時刻なしが後ろ。同じなら渡された順', () => {
    expect(byTime([{ id: 'b', time: '' }, { id: 'a', time: '15:00' }, { id: 'e', time: '' }, { id: 'c', time: '09:00' }]).map(r => r.id).join('')).toBe('cabe')
  })
})
