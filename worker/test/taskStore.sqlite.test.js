// やることの読み書き（storeHandler のやることの節 → taskStore.ts へ移す前に留める・REF-001）。
// 実の SQLite（全 migration）で、端末から届く崩れた値と、D1 の行の読み方の今の動きを留める
import { describe, it, expect } from 'vitest'
import { createD1 } from './d1Harness.js'
import { handleTasksGet, handleTaskUpsert, handleTaskMark, handleTaskNoteAdd, handleTaskNotesGet } from '../src/storeHandler.js'

const C = 'SHOPAA'
function setup() {
  const h = createD1()
  h.seedStore(C)
  return h
}
const base = { id: 't1', date: '2026-12-01', text: '掃除', updatedAt: '2026-12-01T00:00:00.000Z' }
const row = (h, id) => h.sqlite.prepare('SELECT * FROM tasks WHERE id = ?').get(id)

describe('やることを書く（handleTaskUpsert）の崩れた値', () => {
  it('文字でない項目は空・既定へ。知らない担当・種類・進行は既定（完了の時刻が読めなくても、送られていれば完了した人は空文字）', async () => {
    const h = setup()
    const r = await handleTaskUpsert(h.db, C, {
      ...base, createdBy: 5, createdById: { a: 1 }, doneAt: 'x', deletedAt: 3, assign: 'boss', dueTime: '25:00', endTime: '10:00',
      visibility: 'all', progress: 'later', waitNote: 7, deadline: '12/1', steps: 'nope', note: ['a'], category: 'misc',
    })
    expect(r.ok).toBe(true)
    expect(r.task).toMatchObject({
      createdBy: '', createdById: '', doneAt: null, doneBy: '', doneById: null, deletedAt: null, assign: 'anyone',
      dueTime: null, endTime: null, visibility: null, progress: null, waitNote: null, deadline: null, steps: [], note: null, category: null,
    })
    expect(row(h, 't1')).toMatchObject({ assign_mode: 'anyone', steps_json: null, category: null })
  })

  it('手順は文字の JSON でも並びでも読み、崩れた手順は外す（20件まで・100文字まで）', async () => {
    const h = setup()
    const steps = [{ id: 's1', text: ' 床 ', done: 1 }, { id: 'a b', text: 'x' }, { id: 's2', text: '  ' }, null, 3, { id: 's3', text: 'y'.repeat(150) }]
    const r = await handleTaskUpsert(h.db, C, { ...base, steps })
    expect(r.task.steps).toEqual([{ id: 's1', text: '床', done: true }, { id: 's3', text: 'y'.repeat(100), done: false }])
    const r2 = await handleTaskUpsert(h.db, C, { ...base, id: 't2', steps: JSON.stringify([{ id: 'q', text: 'z' }]) })
    expect(r2.task.steps).toEqual([{ id: 'q', text: 'z', done: false }])
    const r3 = await handleTaskUpsert(h.db, C, { ...base, id: 't3', steps: '{bad' })
    expect(r3.task.steps).toEqual([])
    const many = Array.from({ length: 25 }, (_, i) => ({ id: `s${i}`, text: 't' }))
    expect((await handleTaskUpsert(h.db, C, { ...base, id: 't4', steps: many })).task.steps).toHaveLength(20)
  })

  it('担当の人は person のときだけ。終わりの時刻は始まりより後のときだけ', async () => {
    const h = setup()
    expect((await handleTaskUpsert(h.db, C, { ...base, assign: 'person' }))._status).toBe(400)
    const r = await handleTaskUpsert(h.db, C, { ...base, assign: 'person', assigneeId: 'st_1', assigneeName: '山田', dueTime: '09:00', endTime: '10:30' })
    expect(r.task).toMatchObject({ assigneeId: 'st_1', assigneeName: '山田', dueTime: '09:00', endTime: '10:30' })
    const r2 = await handleTaskUpsert(h.db, C, { ...base, id: 't2', assigneeId: 'st_1', dueTime: '09:00', endTime: '08:00' })
    expect(r2.task).toMatchObject({ assigneeId: null, endTime: null })
  })

  it('「全員」は端末の完了を使わない。完了した人は前のまま', async () => {
    const h = setup()
    const r = await handleTaskUpsert(h.db, C, { ...base, assign: 'all', doneAt: '2026-12-01T01:00:00Z', doneBy: 'A' })
    expect(r.task).toMatchObject({ doneAt: null, doneBy: null, doneById: null })
    await handleTaskUpsert(h.db, C, { ...base, id: 't2', doneAt: '2026-12-01T01:00:00Z', doneBy: 'A', doneById: 'a' })
    await handleTaskUpsert(h.db, C, { ...base, id: 't2', date: '2026-12-02', doneAt: '2026-12-01T02:00:00Z', doneBy: 'B', doneById: 'b', updatedAt: '2026-12-01T03:00:00Z' })
    expect(row(h, 't2')).toMatchObject({ done_by: 'A', done_by_id: 'a', task_date: '2026-12-02' })
  })

  it('取り消しの前の完了（keepPrev）を残し、返す1件にも載せる', async () => {
    const h = setup()
    const keep = { prevDoneAt: '2026-12-01T01:00:00Z', prevDoneById: 'a' }
    const r = await handleTaskUpsert(h.db, C, base, keep)
    expect(r.task).toMatchObject(keep)
    expect(row(h, 't1')).toMatchObject({ prev_done_at: null, prev_done_by_id: null })   // 新しく作るときは行に書かない（直すときだけ）
    await handleTaskUpsert(h.db, C, { ...base, updatedAt: '2026-12-01T02:00:00.000Z' }, keep)
    expect(row(h, 't1')).toMatchObject({ prev_done_at: '2026-12-01T01:00:00Z', prev_done_by_id: 'a' })
  })

  it('記録の文（logFor）には保存した1件と、本体が書けたかを見る条件を渡す', async () => {
    const h = setup()
    const seen = []
    await handleTaskUpsert(h.db, C, base, null, { logFor: (t, guard) => { seen.push([t.id, t.text, guard.sql, guard.binds]); return [] } })
    expect(seen).toEqual([['t1', '掃除', 'SELECT 1 FROM tasks WHERE id = ? AND shop_code = ? AND updated_at = ?', ['t1', C, '2026-12-01T00:00:00.000Z']]])
  })
})

describe('やることを読む（handleTasksGet）の行の読み方', () => {
  it('知らない担当・種類・進行・見せ方は既定。崩れた印の一覧・手順は空', async () => {
    const h = setup()
    await handleTaskUpsert(h.db, C, base)
    h.sqlite.prepare(`UPDATE tasks SET assign_mode = 'boss', category = 'misc', progress = 'later', visibility = 'x',
      done_list_json = '{bad', steps_json = '[1,{"id":"s","text":"t"}]', last_note = NULL WHERE id = 't1'`).run()
    const [t] = await handleTasksGet(h.db, C)
    expect(t).toMatchObject({ assign: 'anyone', category: null, progress: null, visibility: null, doneList: [], steps: [{ id: 's', text: 't', done: false }], lastNote: null })
    h.sqlite.prepare(`UPDATE tasks SET done_list_json = '[{"id":"a","name":5,"at":"2026-12-01T00:00:00Z"},{"name":"x"},null]', last_note = '電話', last_note_by = NULL WHERE id = 't1'`).run()
    const [t2] = await handleTasksGet(h.db, C)
    expect(t2.doneList).toEqual([{ id: 'a', name: '5', at: '2026-12-01T00:00:00Z' }])
    expect(t2.lastNote).toEqual({ body: '電話', by: '', at: null })
  })

  it('管理者だけのやることは管理者にだけ', async () => {
    const h = setup()
    await handleTaskUpsert(h.db, C, { ...base, visibility: 'admins' })
    expect(await handleTasksGet(h.db, C, null, { admin: false })).toEqual([])
    expect((await handleTasksGet(h.db, C, null, { admin: true }))[0].visibility).toBe('admins')
  })
})

describe('「全員」のやることの印（handleTaskMark）', () => {
  it('スタッフのいない店は誰か1人の印で完了。外すとまた未完了', async () => {
    const h = setup()
    await handleTaskUpsert(h.db, C, { ...base, assign: 'all' })
    const r = await handleTaskMark(h.db, { code: C, id: 't1' }, { id: 'a', name: '山田' }, true)
    expect(r.ok).toBe(true)
    expect(r.doneList).toMatchObject([{ id: 'a', name: '山田' }])
    expect(r.doneAt).toBeTruthy()
    const r2 = await handleTaskMark(h.db, { code: C, id: 't1' }, { id: 'a', name: '山田' }, false)
    expect(r2).toMatchObject({ ok: true, doneList: [], doneAt: null })
  })

  it('誰か分からない・無い・消した・全員でないとき', async () => {
    const h = setup()
    await handleTaskUpsert(h.db, C, base)
    expect((await handleTaskMark(h.db, { code: C, id: 't1' }, null, true))._status).toBe(400)
    expect((await handleTaskMark(h.db, { code: C, id: 'nope' }, { id: 'a' }, true))._status).toBe(404)
    expect(await handleTaskMark(h.db, { code: C, id: 't1' }, { id: 'a' }, true)).toEqual({ ok: true, skipped: true })
  })

  it('前の日に付けた印は本人には外せない（管理者は外せる）', async () => {
    const h = setup()
    await handleTaskUpsert(h.db, C, { ...base, assign: 'all' })
    h.sqlite.prepare(`UPDATE tasks SET done_list_json = '[{"id":"a","name":"山田","at":"2020-01-01T00:00:00.000Z"}]' WHERE id = 't1'`).run()
    expect((await handleTaskMark(h.db, { code: C, id: 't1' }, { id: 'a', name: '山田' }, false))._status).toBe(403)
    expect((await handleTaskMark(h.db, { code: C, id: 't1' }, { id: 'a', name: '山田' }, false, { admin: true })).ok).toBe(true)
  })
})

describe('やることの経過（handleTaskNoteAdd・handleTaskNotesGet）', () => {
  it('文字でない本文・名前は空として扱う', async () => {
    const h = setup()
    await handleTaskUpsert(h.db, C, base)
    expect((await handleTaskNoteAdd(h.db, { code: C, id: 't1' }, { body: 5 }, { id: 'a' }))._status).toBe(400)
    expect((await handleTaskNoteAdd(h.db, { code: C, id: 't1' }, { body: 'x' }, {}))._status).toBe(400)
    const r = await handleTaskNoteAdd(h.db, { code: C, id: 't1' }, { body: ' 電話 ' }, { id: 'a', name: 7 }, { nowIso: '2026-12-01T01:00:00.000Z' })
    expect(r.note).toMatchObject({ body: '電話', by: '', byId: 'a', at: '2026-12-01T01:00:00.000Z' })
    expect((await handleTaskNotesGet(h.db, C, 't1')).notes).toHaveLength(1)
    expect((await handleTaskNotesGet(h.db, C, 'nope'))._status).toBe(404)
  })

  it('日付が古い業務も、この間に消した・終えたなら同期で返す（ほかの端末に進行中のまま残さない）', async () => {
    const h = setup()
    const ago = d => new Date(Date.now() - d * 86400_000).toISOString()
    const add = (id, o) => handleTaskUpsert(h.db, C, { ...base, id, date: ago(200).slice(0, 10), progress: 'doing', ...o, updatedAt: ago(1) })
    await add('open', {})
    await add('removed', { deletedAt: ago(1) })
    await add('done', { doneAt: ago(1), doneBy: 'A', doneById: 'a' })
    await add('removed-old', { deletedAt: ago(150) })   // 120日より前に消した・終えたものは送らない
    await add('done-old', { doneAt: ago(150), doneById: 'a' })
    await add('secret', { deletedAt: ago(1), visibility: 'admins' })
    const ids = async (days, o) => (await handleTasksGet(h.db, C, days, o)).map(t => t.id).sort()
    expect(await ids(null, { viewer: 'b', admin: false })).toEqual(['done', 'open', 'removed'])
    expect(await ids(null, { viewer: 'owner' })).toEqual(['done', 'open', 'removed', 'secret'])
    expect(await ids(30, { viewer: 'b', admin: false }), '履歴の期間を選んだときは今までどおり').toEqual(['open'])
  })
})
