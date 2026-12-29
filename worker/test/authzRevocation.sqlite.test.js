/**
 * 権限の取り消しが次の要求から効く（SEC-16・G-SEC-4 の台帳 quality/authz-cases.json の revocation）。
 * 実の SQLite へ worker.fetch を通し、取り消す前は通る・取り消した後は同じトークンで断る、を見る。
 */
import { describe, it, expect } from 'vitest'
import { createD1 } from './d1Harness.js'
import worker from '../src/index.js'
import { handleRegister } from '../src/authHandler.js'
import { handleStaffInvite, handleStaffJoin, handleStaffPending } from '../src/staffHandler.js'
import { handleStaffAction } from '../src/staffAction.js'

const auth = (t) => new Request('https://w.test/', { headers: { Authorization: `Bearer ${t}` } })

async function setup(groups = ['inventory', 'tasks']) {
  const h = createD1()
  const { token: owner, shopCode: code } = await handleRegister(h.db, { storeName: '本店', pin: '583920' })
  const { invite } = await handleStaffInvite(h.db, auth(owner), code, { name: '山田', groups })
  const j = await handleStaffJoin(h.db, { token: invite.token, name: '山田', pin: '284713' })
  await handleStaffAction(h.db, auth(owner), { code: code, id: j.staffId }, 'approve')
  const { token: staff } = await handleStaffPending(h.db, j.pendingKey)
  const env = { DB: h.db, ALLOWED_ORIGIN: 'https://app.test' }
  const get = async (path, t) => (await worker.fetch(new Request(`https://w.test/store/${code}${path}`, { headers: { Authorization: `Bearer ${t}` } }), env, { waitUntil: () => {} })).status
  return { h, owner, staff, code, staffId: j.staffId, get }
}

describe('権限の取り消しは、同じトークンの次の要求から効く', () => {
  it('スタッフを止めると、店のデータを読めなくなる', async () => {
    const s = await setup()
    expect(await s.get('/history', s.staff)).toBe(200)
    await handleStaffAction(s.h.db, auth(s.owner), { code: s.code, id: s.staffId }, 'stop')
    expect(await s.get('/history', s.staff)).toBe(401)
    expect(await s.get('/tasks', s.staff)).toBe(401)
  })

  it('スタッフを消すと、店のデータを読めなくなる', async () => {
    const s = await setup()
    await handleStaffAction(s.h.db, auth(s.owner), { code: s.code, id: s.staffId }, 'delete')
    expect(await s.get('/history', s.staff)).toBe(401)
  })

  it('権限のまとまりを外すと、その権限の経路だけ断る', async () => {
    const s = await setup()
    expect(await s.get('/history', s.staff)).toBe(200)
    await handleStaffAction(s.h.db, auth(s.owner), { code: s.code, id: s.staffId }, 'grants', { groups: ['tasks'] })
    expect(await s.get('/history', s.staff)).toBe(403)
    expect(await s.get('/tasks', s.staff)).toBe(200)
  })
})
