// 根幹: 時計はサーバーが正（CLOCK-001・User決定 2026-12-03）。端末の時計が狂っていても、順番と「新しい方」は崩れない
import { test, expect } from '@playwright/test'
import { api, newStore } from './client.js'

test('応答にサーバーの時刻が付く（端末はこれで時計のずれを直す）', async () => {
  const { code, token } = await newStore()
  const r = await api('GET', `/store/${code}/tasks`, { token })
  const t = Number(r.headers.get('x-server-time'))
  expect(Math.abs(t - Date.now())).toBeLessThan(60_000)
})

test('チェック表: 他の人が先に直していたら上書きせず、今の表を返す。時計の進んだ端末の時刻は使わない', async () => {
  const { code, token } = await newStore()
  const cl = { id: 'cl_clock1', name: '開店前', repeat: 'daily', startDate: '2026-12-01', items: [{ id: 'a1', text: '鍵' }], updatedAt: '2030-01-01T00:00:00.000Z' }
  const first = await api('POST', `/store/${code}/checklists`, { token, body: cl })
  expect(first.status).toBe(200)
  const v1 = first.body.checklist.updatedAt
  expect(v1 < '2030').toBe(true)
  const a = await api('POST', `/store/${code}/checklists`, { token, body: { ...cl, name: '開店前A', baseUpdatedAt: v1 } })
  expect(a.body.checklist.name).toBe('開店前A')
  const b = await api('POST', `/store/${code}/checklists`, { token, body: { ...cl, name: '開店前B', baseUpdatedAt: v1 } })
  expect(b.body).toMatchObject({ stale: true, conflict: true })
  expect(b.body.checklist.name).toBe('開店前A')
})

test('在庫の控え: 時計の進んだ端末の数が、あとの正しい数にいつまでも勝たない', async () => {
  const { code, token } = await newStore()
  const future = Date.now() + 10 * 86_400_000
  await api('PUT', `/store/${code}/inventory`, { token, body: { sessionId: 's_clock', inventory: { トマト: { qty: 9, unit: '個', updatedAt: future } } } })
  await new Promise(r => setTimeout(r, 20))
  await api('PUT', `/store/${code}/inventory`, { token, body: { sessionId: 's_clock', inventory: { トマト: { qty: 5, unit: '個', updatedAt: Date.now() } } } })
  const inv = (await api('GET', `/store/${code}/inventory`, { token })).body
  expect(inv.inventory.トマト.qty).toBe(5)
})
