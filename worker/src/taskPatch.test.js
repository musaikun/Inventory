// やることの「変えたところだけ」（SYNC-1・User 2026-12-03）
import { describe, it, expect } from 'vitest'
import { mergeTaskPatch, serverUpdatedAt, taskRowToBody } from './taskPatch.js'
import { taskWriteCheck } from './taskWrite.js'

const row = (o = {}) => ({
  id: 't_1', task_date: '2026-12-03', body: 'ゴミ出し', created_by: '佐藤', created_by_id: 'st1', created_at: '2026-12-03T00:00:00.000Z',
  done_at: null, done_by: null, done_by_id: null, deleted_at: null, updated_at: '2026-12-03T01:00:00.000Z',
  assign_mode: 'anyone', assignee_id: null, assignee_name: null, due_time: null, end_time: null, category: null,
  visibility: null, progress: null, wait_note: null, deadline: null, steps_json: null, note: null, kind: null, ...o,
})
const NOW = '2026-12-03T02:00:00.000Z'
const admin = { id: 'owner', admin: true, ctx: null }

describe('別の人が別のところを直す', () => {
  it('文面だけを変える送信は、先に変わった日付を残す', () => {
    const r = row({ task_date: '2026-12-05' })   // 先に別の人が日付を 12/05 に
    const sent = { ...taskRowToBody(row()), text: '燃えるゴミ出し', changed: ['text'], base: { text: 'ゴミ出し' } }
    const { body, conflicts } = mergeTaskPatch(r, sent, NOW)
    expect(body.text).toBe('燃えるゴミ出し')
    expect(body.date).toBe('2026-12-05')
    expect(conflicts).toEqual([])
  })
})

describe('古い画面のまま直しても「済み」は消えない', () => {
  it('済みの間に、済みを知らない画面から文面を直す → 済みのまま', () => {
    const r = row({ done_at: '2026-12-03T01:30:00.000Z', done_by: '鈴木', done_by_id: 'st2' })
    const sent = { ...taskRowToBody(row()), text: '燃えるゴミ出し', changed: ['text'], base: { text: 'ゴミ出し' } }
    const { body } = mergeTaskPatch(r, sent, NOW)
    expect(body.doneAt).toBe('2026-12-03T01:30:00.000Z')
    expect(body.doneById).toBe('st2')
    // 以前は管理者だと「取り消し」と見なされ、済みが黙って消えた。今は「完了したものは直せない」の規則で断る
    expect(taskWriteCheck(r, body, admin, () => true, NOW).deny).toMatch('完了したやることは直せません')
  })
  it('済みにする送信は doneAt を変える', () => {
    const sent = { ...taskRowToBody(row()), doneAt: NOW, doneBy: '佐藤', doneById: 'st1', changed: ['doneAt'] }
    expect(mergeTaskPatch(row(), sent, NOW).body.doneAt).toBe(NOW)
  })
})

describe('順番はサーバーの時刻', () => {
  it('端末の時計は使わない。前の行が未来の時刻でも、その後ろにする', () => {
    const sent = { ...taskRowToBody(row()), text: 'x', updatedAt: '2030-01-01T00:00:00.000Z', changed: ['text'] }
    expect(mergeTaskPatch(row(), sent, NOW).body.updatedAt).toBe(NOW)
    expect(serverUpdatedAt('2026-12-03T05:00:00.000Z', NOW)).toBe('2026-12-03T05:00:00.001Z')
  })
})

describe('同じところを先に直されていた', () => {
  it('見ていた値と今の値が違えば conflicts に出す（送った値で上書きはする）', () => {
    const r = row({ body: '粗大ゴミ出し' })
    const sent = { ...taskRowToBody(row()), text: '燃えるゴミ出し', changed: ['text'], base: { text: 'ゴミ出し' } }
    const { body, conflicts } = mergeTaskPatch(r, sent, NOW)
    expect(body.text).toBe('燃えるゴミ出し')
    expect(conflicts).toEqual(['text'])
  })
  it('同じ値にしたなら競合にしない', () => {
    const r = row({ body: '燃えるゴミ出し' })
    const sent = { ...taskRowToBody(row()), text: '燃えるゴミ出し', changed: ['text'], base: { text: 'ゴミ出し' } }
    expect(mergeTaskPatch(r, sent, NOW).conflicts).toEqual([])
  })
})

describe('消されていた', () => {
  it('消された行に直す送信 → 捨てる（index.js が deleted を付けて返す）', () => {
    const r = row({ deleted_at: '2026-12-03T01:40:00.000Z' })
    const sent = { ...taskRowToBody(row()), text: 'x', changed: ['text'] }
    const { body } = mergeTaskPatch(r, sent, NOW)
    expect(taskWriteCheck(r, body, admin, () => true, NOW).stale).toBe(true)
  })
  it('restore は戻す', () => {
    const r = row({ deleted_at: '2026-12-03T01:40:00.000Z' })
    const sent = { ...taskRowToBody(r), restore: true, changed: ['deletedAt'] }
    const { body } = mergeTaskPatch(r, sent, NOW)
    expect(body.deletedAt).toBeNull()
    expect(taskWriteCheck(r, body, admin, () => true, NOW).deny).toBeUndefined()
  })
})

describe('担当は担当の人の名前といっしょに動く', () => {
  it('assign を変えると assigneeId・assigneeName も送った値', () => {
    const sent = { ...taskRowToBody(row()), assign: 'person', assigneeId: 'st2', assigneeName: '鈴木', changed: ['assign'] }
    const { body } = mergeTaskPatch(row(), sent, NOW)
    expect([body.assign, body.assigneeId, body.assigneeName]).toEqual(['person', 'st2', '鈴木'])
  })
})

describe('サブタスクは1項目ずつ重ねる（UX-001）', () => {
  const s = (id, done = false, text = id) => ({ id, text, done })
  const merge = (now, base, sent) => mergeTaskPatch(row({ steps_json: JSON.stringify(now) }), { id: 't_1', changed: ['steps'], steps: sent, base: { steps: base } }, NOW)
  it('2人が別の項目に✓を付けると、どちらも残る。ぶつかった知らせも出さない', () => {
    const r = merge([s('a', true), s('b')], [s('a'), s('b')], [s('a'), s('b', true)])
    expect([r.body.steps, r.conflicts]).toEqual([[s('a', true), s('b', true)], []])
  })
  it('✓を外す・名前を直す・足す・消すが重なっても、自分が変えたところだけを替える', () => {
    const base = [s('a', true), s('b'), s('c')]
    expect(merge([s('a', true), s('b', false, 'B'), s('c'), s('new')], base, [s('a'), s('b', true), s('mine')]).body.steps)
      .toEqual([s('a'), s('b', true, 'B'), s('new'), s('mine')])
    expect(merge([s('a', true), s('b')], base, [s('a', true), s('b'), s('c', true)]).body.steps, 'ほかの人が消した項目は戻さない').toEqual([s('a', true), s('b')])
  })
  it('見ていた値の無い送信は、送られたとおりにする', () => {
    expect(mergeTaskPatch(row({ steps_json: JSON.stringify([s('a')]) }), { changed: ['steps'], steps: [s('b')] }, NOW).body.steps).toEqual([s('b')])
  })
})
