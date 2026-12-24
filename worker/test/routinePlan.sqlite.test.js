// 先の日からの変更と、店の休業日（migration 0068・UX-001）
import { it, expect } from 'vitest'
import { createD1 } from './d1Harness.js'
import { handleChecklistUpsert, handleChecklistsGet } from '../src/checklistHandler.js'
import { handleChecklistFrom } from '../src/checklistFrom.js'
import { saveClosed } from '../src/storeClosed.js'
import { jstDateKey } from '../../shared/dateKey.js'

const code = 'SHOPAA', A = { id: 'a', name: 'A' }, B = { id: 'b', name: 'B' }
const day = n => jstDateKey(Date.now() + n * 86400_000)
async function setup(extra = {}) {
  const h = createD1()
  h.seedStore(code)
  await handleChecklistUpsert(h.db, code, { id: 'c1', name: '開店', repeat: 'daily', startDate: '2026-01-01', items: [{ id: 'i1', text: 'x' }], assign: 'anyone', ...extra }, A, { admin: false })
  const all = async () => (await handleChecklistsGet(h.db, code, 30)).checklists
  const get = async id => (await all()).find(c => c.id === id)
  const from = async (more, who = A, admin = false) => { const c = await get('c1'); return handleChecklistFrom(h.db, code, { ...c, carryOver: undefined, name: '開店（新）', fromDate: day(5), nextId: 'c2', baseUpdatedAt: c.updatedAt, ...more }, who, { admin }) }
  return { h, all, get, from }
}

it('元の定期は前の日まで、新しい定期は選んだ日から。設定と作った人を引き継ぐ', async () => {
  const { h, get, from } = await setup({ carryOver: true, allowSkip: false, onClosed: true, breaks: [[day(1), day(2)], [day(4), day(8)]] })
  const r = await from({ repeat: 'weekly', repeatDays: '1,3', dueTimes: ['09:00'] }, B, true)
  expect(r).toMatchObject({ ok: true, checklist: { id: 'c1', endDate: day(4), name: '開店' }, next: { id: 'c2' } })
  expect(await get('c1')).toMatchObject({ endDate: day(4), repeat: 'daily' })
  expect(await get('c2')).toMatchObject({ name: '開店（新）', startDate: day(5), repeat: 'weekly', repeatDays: '1,3', dueTimes: ['09:00'],
    endDate: null, allowSkip: false, onClosed: true, carryFrom: day(5), createdById: 'a', breaks: [[day(4), day(8)]] })
  expect(h.rows("SELECT target_id, action FROM change_log WHERE actor_id = 'b' ORDER BY seq").map(x => [x.target_id, x.action])).toEqual([['c1', 'edit'], ['c2', 'create']])
})
it('今日以前・権限なし・終わる日より後・版違い・同じIDでは、どちらも書かない', async () => {
  const { h, all, get, from } = await setup()
  expect((await from({ fromDate: day(0) }))._status).toBe(400)
  expect((await from({ repeat: 'none' }))._status).toBe(400)
  expect((await from({}, B))._status).toBe(403)
  expect(await from({ baseUpdatedAt: 'x' })).toMatchObject({ conflict: true })
  await handleChecklistUpsert(h.db, code, { id: 'c2', name: '別', repeat: 'daily', startDate: '2026-01-01', items: [] }, A, { admin: false })
  expect(await from({})).toMatchObject({ conflict: true })
  expect((await get('c1')).endDate).toBe(null)
  expect((await get('c2')).name).toBe('別')
  const c = await get('c1')
  await handleChecklistUpsert(h.db, code, { ...c, endDate: day(3), baseUpdatedAt: c.updatedAt }, A, { admin: false })
  expect((await from({ nextId: 'c3' }))._status).toBe(409)
  expect(await all()).toHaveLength(2)
})
it('休業日は版を確かめて書き、記録に残る。形の合わないものは断る', async () => {
  const { h } = await setup()
  const read = async () => (await handleChecklistsGet(h.db, code, 30)).closed
  expect(await read()).toEqual({ week: [], dates: [], updatedAt: null })
  const v = { week: [[day(0), '0,3']], dates: [[day(1), day(2)]] }
  expect((await saveClosed(h.db, code, { ...v, week: [[day(0), '7']] }, A))._status).toBe(400)
  const r = await saveClosed(h.db, code, { ...v, baseUpdatedAt: null }, A)
  expect(await read()).toEqual({ ...v, updatedAt: r.closed.updatedAt })
  expect(await saveClosed(h.db, code, { week: [], dates: [], baseUpdatedAt: null }, B)).toMatchObject({ conflict: true, closed: v })
  expect((await saveClosed(h.db, code, { week: v.week, dates: [], baseUpdatedAt: r.closed.updatedAt }, A)).conflict).toBeUndefined()
  expect((await read()).dates).toEqual([])
  const log = h.rows("SELECT changes_json FROM change_log WHERE target_id = 'closed' ORDER BY seq")
  expect(log).toHaveLength(2)
  expect(JSON.parse(log[0].changes_json).closed[1]).toContain('日・水')
})
it('休業日を送らない古い端末の保存で「休業日にも出す」は消えない', async () => {
  const { h, get } = await setup({ onClosed: true })
  const { onClosed: _, ...c } = await get('c1')
  await handleChecklistUpsert(h.db, code, { ...c, name: '改', baseUpdatedAt: c.updatedAt }, A, { admin: false })
  expect(await get('c1')).toMatchObject({ name: '改', onClosed: true })
})
