// 店のお知らせ（0065・UX-001）
import { it, expect } from 'vitest'
import { createD1 } from './d1Harness.js'
import { ctxCan } from '../src/staffHandler.js'
import { handleNotices } from '../src/notices.js'

const code = 'SHOPAA', T = Date.parse('2026-12-24T03:00:00.000Z')
const owner = { shopCode: code, staffId: null, isAdmin: true, role: 'owner' }
const staff = id => ({ shopCode: code, staffId: id, isAdmin: false, role: 'arbeit', grants: [] })
function setup() {
  const h = createD1(); h.seedStore(code)
  const pushed = []
  const run = (ctx, input, now = T) => handleNotices(h.db, code, ctx, { name: '高木', input: input && { actor: ctx.staffId || 'owner', ...input }, notify: t => pushed.push(t), now: now })
  return { h, run, pushed, add: (x = {}) => run(owner, { op: 'add', id: 'n1', title: '年末の営業', body: '30日は17時まで', ...x }) }
}
it('全員に届き、読んだ印は本人だけ。送り直しても1件・通知も1回', async () => {
  const { h, run, pushed, add } = setup()
  expect(await add()).toMatchObject({ ok: true }); await add()
  expect(pushed).toEqual(['年末の営業'])
  expect((await run(owner)).notices).toMatchObject([{ id: 'n1', by: '高木', read: true, canRemove: true }])
  expect((await run(staff('s1'))).notices).toMatchObject([{ read: false, canRemove: false }])
  await run(staff('s1'), { op: 'read', ids: ['n1'] })
  expect((await run(staff('s1'))).notices[0].read).toBe(true)
  expect((await run(staff('s2'))).notices[0].read).toBe(false)
  expect(h.rows("select action from change_log where target='notice'")).toEqual([{ action: 'create' }])
})
it('取り下げは出した人と管理者だけ。行と記録は残る。30日を過ぎたら出さない', async () => {
  const { h, run, add } = setup()
  await add()
  expect(await run(staff('s1'), { op: 'remove', id: 'n1' })).toMatchObject({ _status: 403 })
  expect((await run(owner, undefined, T + 31 * 86400_000)).notices).toEqual([])
  expect(await run(owner, { op: 'remove', id: 'n1' })).toMatchObject({ ok: true })
  expect((await run(owner)).notices).toEqual([])
  expect(h.rows('select removed_at from notices')[0].removed_at).toBeTruthy()
  expect(h.rows("select action from change_log where target='notice' order by seq").map(x => x.action)).toEqual(['create', 'delete'])
})
it('他店・なりすまし・空の中身・長すぎる中身は断る', async () => {
  const { h, run, add } = setup()
  expect(await handleNotices(h.db, 'SHOPBB', owner, { name: '' })).toMatchObject({ _status: 403 })
  expect(await add({ actor: 's1' })).toMatchObject({ _status: 403 })
  expect(ctxCan(staff('s1'), 'task.create')).toBe(false)
  expect(await run(staff('s1'), { op: 'add', id: 'n2', title: 'a', body: 'b' })).toMatchObject({ _status: 403 })
  expect(await add({ body: ' ' })).toMatchObject({ _status: 400 })
  expect(await add({ title: 'あ'.repeat(61) })).toMatchObject({ _status: 400 })
  expect(await run(owner, { op: 'read', ids: [] })).toMatchObject({ _status: 400 })
})
