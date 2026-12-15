// 削除した業務を元に戻す（履歴の「削除した業務」・User 2026-12-02）
import { describe, it, expect } from 'vitest'
import { taskWriteCheck, RESTORE_DAYS } from './taskWrite.js'

const row = (o = {}) => ({ assign_mode: 'anyone', assignee_id: null, created_by_id: 'st1', body: 'ゴミ出し', task_date: '2026-12-01', due_time: null,
  done_at: null, done_by_id: null, kind: null, visibility: null, progress: null, deleted_at: '2026-12-01T09:00:00.000Z', ...o })
const staff = id => ({ id, ctx: { role: 'arbeit' }, admin: false, staff: true })
const NOW = '2026-12-02T09:00:00.000Z'

describe('削除した業務を元に戻す', () => {
  it('restore を明示したときだけ、作った人・オーナーが戻せる', () => {
    expect(taskWriteCheck(row(), { restore: true }, staff('st1'), () => true, NOW).deny).toBeUndefined()
    expect(taskWriteCheck(row(), { restore: true }, { id: 'owner', admin: true, ctx: null }, () => true, NOW).deny).toBeUndefined()
    expect(taskWriteCheck(row(), { restore: true }, staff('st9'), () => true, NOW).deny).toMatch('戻せる')
  })
  it('restore の無い書き込みは今までどおり捨てる（消したものへの遅れた書き込み）', () => {
    expect(taskWriteCheck(row(), { text: 'x' }, staff('st1'), () => true, NOW).stale).toBe(true)
  })
  it(`${RESTORE_DAYS}日を過ぎたら戻せない`, () => {
    expect(taskWriteCheck(row({ deleted_at: '2026-10-01T00:00:00.000Z' }), { restore: true }, staff('st1'), () => true, NOW).deny).toMatch('日を過ぎた')
  })
})
