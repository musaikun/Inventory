// 定期の終了日・回ごとのスキップ・他の人の業務の編集（migration 0067・UX-001）
import { it, expect } from 'vitest'
import { createD1 } from './d1Harness.js'
import { handleChecklistUpsert, handleChecklistMark, handleChecklistsGet } from '../src/checklistHandler.js'
import { taskWriteCheck } from '../src/taskWrite.js'
import { can, groupsOf } from '../../shared/permissions.js'
import { jstDateKey } from '../../shared/dateKey.js'

const code = 'SHOPAA', A = { id: 'a', name: 'A' }, B = { id: 'b', name: 'B' }
const today = jstDateKey(Date.now())
async function setup(extra = {}) {
  const h = createD1()
  h.seedStore(code)
  const cl = { id: 'c1', name: '開店', repeat: 'daily', startDate: '2026-01-01', items: [{ id: 'i1', text: 'x' }, { id: 'i2', text: 'y' }], assign: 'anyone' }
  await handleChecklistUpsert(h.db, code, { ...cl, ...extra }, A, { admin: false })
  const get = async () => (await handleChecklistsGet(h.db, code, 30)).checklists[0]
  const save = async (more, who, opt) => { const cur = await get(); return handleChecklistUpsert(h.db, code, { ...cur, ...more, baseUpdatedAt: cur.updatedAt }, who, opt) }
  const mark = (who, itemId, state, reason, admin = false) => handleChecklistMark(h.db, { code: code, id: 'c1', date: today }, { itemId, state, reason }, who, { admin })
  return { h, get, save, mark }
}

it('スキップはまだの項目だけに理由つきで付き、付けた人が取り消せる', async () => {
  const { mark } = await setup()
  expect((await mark(A, 'i1', 'done')).ok).toBe(true)
  expect((await mark(B, '*', 'skip'))._status).toBe(400)
  expect((await mark(B, '*', 'done'))._status).toBe(400)
  const r = await mark(B, '*', 'skip', '実施不要')
  expect(r.run.marks).toMatchObject({ i1: { s: 'done', byId: 'a' }, i2: { s: 'skip', byId: 'b', reason: '実施不要' } })
  expect((await mark(A, '*', null))._status).toBe(403)
  const undone = await mark(B, '*', null)
  expect(Object.keys(undone.run.marks)).toEqual(['i1'])
})
it('スキップを許さない表は管理者だけ', async () => {
  const { mark, get } = await setup({ allowSkip: false })
  expect((await get()).allowSkip).toBe(false)
  expect((await mark(B, '*', 'skip', 'x'))._status).toBe(403)
  expect((await mark(B, '*', 'skip', 'x', true)).ok).toBe(true)
})
it('終了日を過ぎた回には付けられない。送らない古い端末では消えない', async () => {
  const { mark, save, get } = await setup()
  expect((await save({ endDate: 'x' }, A, { admin: false }))._status).toBe(400)
  await save({ endDate: '2026-01-02' }, A, { admin: false })
  await save({ endDate: undefined, name: '開店2' }, A, { admin: false })
  expect(await get()).toMatchObject({ endDate: '2026-01-02', name: '開店2' })
  expect((await mark(A, 'i1', 'done'))._status).toBe(409)
  await save({ endDate: '' }, A, { admin: false })
  expect((await mark(A, 'i1', 'done')).ok).toBe(true)
})
it('他の人の業務の編集: 直せるが、消す・止める・終えるはできない', async () => {
  const { save } = await setup()
  const opt = { admin: false, editOthers: true }
  expect((await save({ name: 'z' }, B, { admin: false }))._status).toBe(403)
  expect((await save({ name: 'z' }, B, opt)).ok).toBe(true)
  for (const x of [{ paused: true }, { deletedAt: new Date().toISOString() }, { endDate: today }]) expect((await save(x, B, opt))._status).toBe(403)

  const row = { id: 't', body: '清掃', task_date: '2026-12-01', assign_mode: 'anyone', created_by_id: 'a', created_by: 'A' }
  const body = { text: '清掃2', date: '2026-12-01', assign: 'anyone' }
  const check = (groups, b) => taskWriteCheck(row, b, { id: 'b', staff: true, admin: false, ctx: { g: { v: 2, groups } } }, (c, p) => can('arbeit', c.g, p))
  expect(check(['tasks'], body).deny).toBeTruthy()
  expect(check(['taskEdit'], body).deny).toBeUndefined()
  expect(check(['taskEdit'], { ...body, deletedAt: 'x' }).deny).toBeTruthy()
  expect(groupsOf('shain', null)).not.toContain('taskEdit')
})
