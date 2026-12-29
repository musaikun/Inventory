// 定期の持ち越しと、1日だけの変更（0064・UX-001）
import { it, expect } from 'vitest'
import { createD1 } from './d1Harness.js'
import { handleChecklistUpsert, handleChecklistsGet, handleChecklistMark } from '../src/checklistHandler.js'
import { handleChecklistOnce } from '../src/checklistOnce.js'

const code = 'SHOPAA', NOW = '2026-12-24T03:00:00.000Z', me = { id: 'u1', name: '高木' }
async function setup(extra = {}) {
  const h = createD1(); h.seedStore(code)
  const save = b => handleChecklistUpsert(h.db, code, { id: 'c1', name: '開店', repeat: 'daily', startDate: '2026-12-01', items: [{ id: 'a', text: '看板' }], ...b }, me)
  const { checklist } = await save(extra)
  const once = (b = {}, o = {}) => handleChecklistOnce(h.db, code, { id: 'c1', onceId: 'c2', onlyDate: '2026-12-25', name: '開店（短縮）', items: [{ id: 'b', text: '鍵' }], dueTimes: ['09:00'], baseUpdatedAt: checklist.updatedAt, ...b }, o.who ?? me, { admin: !!o.admin, nowIso: NOW })
  const lists = async () => (await handleChecklistsGet(h.db, code, 400)).checklists
  return { h, save, once, lists, checklist }
}
it('持ち越しは入れた日から。送らない端末の保存では残り、外せば無くなる。1回だけの表は持たない', async () => {
  const { save, lists } = await setup({ carryOver: true })
  const from = (await lists())[0].carryFrom
  expect(from).toMatch(/^\d{4}-\d\d-\d\d$/)
  await save({ name: '開店2' }); expect((await lists())[0].carryFrom).toBe(from)
  await save({ carryOver: false }); expect((await lists())[0].carryFrom).toBeNull()
  await save({ id: 'c9', repeat: 'none', carryOver: true }); expect((await lists()).find(x => x.id === 'c9').carryFrom).toBeNull()
})
it('1日だけ直すと、元はその日だけ休み、同じ日に1回だけの表ができる。記録にも残る', async () => {
  const { h, once, lists } = await setup({ carryOver: true })
  const r = await once()
  expect(r).toMatchObject({ ok: true, checklist: { id: 'c1', name: '開店', breaks: [['2026-12-25', '2026-12-25']] }, once: { id: 'c2', repeat: 'none', startDate: '2026-12-25', name: '開店（短縮）', dueTimes: ['09:00'], createdById: 'u1' } })
  expect(await lists()).toHaveLength(2)
  expect((await lists())[0].carryFrom).toBeTruthy()
  expect(h.rows("select target_id, action from change_log where target='checklist' order by rowid").slice(-2).map(x => `${x.target_id}:${x.action}`)).toEqual(['c1:edit', 'c2:create'])
})
it('古い版・権限の無い人・過ぎた日・休みの日・✓の付いた日では、どちらも書かない', async () => {
  const { h, once, lists, checklist } = await setup({ breaks: [['2026-12-30', '2026-12-31']] })
  expect(await once({ baseUpdatedAt: '2026-01-01T00:00:00.000Z' })).toMatchObject({ conflict: true })
  expect(await once({}, { who: { id: 'u2', name: '佐藤' } })).toMatchObject({ _status: 403 })
  expect(await once({ onlyDate: '2026-12-23' })).toMatchObject({ _status: 400 })
  expect(await once({ onlyDate: '2026-12-30' })).toMatchObject({ _status: 409 })
  await handleChecklistMark(h.db, { code: code, id: 'c1', date: '2026-12-24' }, { itemId: 'a', state: 'done' }, me, { nowIso: NOW })
  expect(await once({ onlyDate: '2026-12-24' })).toMatchObject({ _status: 409 })
  expect(await handleChecklistOnce(h.db, 'SHOPBB', { id: 'c1', onceId: 'c3', onlyDate: '2026-12-25', name: 'x', baseUpdatedAt: checklist.updatedAt }, me, { admin: true, nowIso: NOW })).toMatchObject({ _status: 404 })
  expect((await lists()).map(x => x.id)).toEqual(['c1'])
  expect(await once({}, { who: { id: 'u2', name: '佐藤' }, admin: true })).toMatchObject({ ok: true, once: { id: 'c2' } })
})
