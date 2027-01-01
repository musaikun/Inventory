// 根幹: 変更は「誰が・いつ・何を・前→後」で残り、あとから消せない（AUDIT-001・User決定 2026-12-03）
import { test, expect } from '@playwright/test'
import { api, newStore, newStaff } from './client.js'

const changes = async (code, token, q = '') => (await api('GET', `/store/${code}/changes${q}`, { token })).body.changes

test('業務の作る・直す・済みが、前後の値と共に新しい順で残る', async () => {
  const { code, token } = await newStore()
  const t = { id: 't_log' + Math.random().toString(36).slice(2, 8), date: '2026-12-03', text: 'ゴミ出し', assign: 'anyone', updatedAt: new Date().toISOString() }
  await api('POST', `/store/${code}/tasks`, { token, body: t })
  await api('POST', `/store/${code}/tasks`, { token, body: { ...t, text: '燃えるゴミ出し', changed: ['text'], base: { text: t.text } } })
  await api('POST', `/store/${code}/tasks`, { token, body: { ...t, text: '燃えるゴミ出し', doneAt: new Date().toISOString(), changed: ['doneAt'] } })
  const rows = await changes(code, token, `?target=task&id=${t.id}`)
  expect(rows.map(r => r.action)).toEqual(['done', 'edit', 'create'])
  expect(rows[1].changes.text).toEqual(['ゴミ出し', '燃えるゴミ出し'])
  expect(rows[0].at).toBeTruthy()
})

test('2人が別のサブタスクに同時に✓を付けても、どちらも残り、誰が付けたかも記録に残る（UX-001）', async () => {
  const { code, token } = await newStore()
  const steps = (a, b) => [{ id: 'a', text: '火の元', done: a }, { id: 'b', text: '施錠', done: b }]
  const t = { id: 't_st' + Math.random().toString(36).slice(2, 8), date: '2026-12-03', text: '閉店作業', note: '鍵は棚', assign: 'anyone', steps: steps(false, false), updatedAt: new Date().toISOString() }
  await api('POST', `/store/${code}/tasks`, { token, body: t })
  const tick = s => api('POST', `/store/${code}/tasks`, { token, body: { ...t, steps: s, changed: ['steps'], base: { steps: t.steps } } })
  await tick(steps(true, false))
  const r = await tick(steps(false, true))
  expect([r.body.task.steps, r.body.task.note]).toEqual([steps(true, true), '鍵は棚'])
  expect((await changes(code, token, `?target=task&id=${t.id}`)).filter(x => x.changes?.steps).length).toBe(2)
})

test('済みの取り消しは「済み」を消さずに「取り消し」を足し、理由（任意）も残る（User 2026-12-07）', async () => {
  const { code, token } = await newStore()
  const t = { id: 't_undo' + Math.random().toString(36).slice(2, 8), date: '2026-12-03', text: '床掃除', assign: 'anyone', updatedAt: new Date().toISOString() }
  await api('POST', `/store/${code}/tasks`, { token, body: t })
  await api('POST', `/store/${code}/tasks`, { token, body: { ...t, doneAt: new Date().toISOString(), changed: ['doneAt'] } })
  await api('POST', `/store/${code}/tasks`, { token, body: { ...t, doneAt: null, changed: ['doneAt'], undoReason: '押し間違い' } })
  const rows = await changes(code, token, `?target=task&id=${t.id}`)
  expect(rows.map(r => r.action)).toEqual(['undo', 'done', 'create'])
  expect(rows[0].changes.reason).toEqual([null, '押し間違い'])
})

test('設定は品目ごと。単価の前後は金額を見られない人には見せない。スタッフの記録は管理者だけ', async () => {
  const { code, token } = await newStore()
  await api('PUT', `/store/${code}/config`, { token, body: { order: ['トマト'], units: { トマト: '個' }, prices: { トマト: 100 } } })
  const v = (await api('GET', `/store/${code}/config`, { token })).body._version
  await api('POST', `/store/${code}/config/patch`, { token, body: { _base: v, _patch: { maps: { prices: { トマト: 120 }, reorderPoints: { トマト: 3 } } } } })
  const own = await changes(code, token, '?target=config')
  expect(own[0].changes).toMatchObject({ prices: [100, 120], reorderPoints: [null, 3] })

  const staff = await newStaff(code, token, '田中', { groups: ['tasks'] })
  const seen = await changes(code, staff.token, '?target=config')
  expect(seen[0].changes.prices).toBeUndefined()
  expect(seen[0].changes.reorderPoints).toEqual([null, 3])
  expect((await changes(code, token, '?target=staff')).length).toBeGreaterThan(0)
  expect(await changes(code, staff.token, '?target=staff')).toEqual([])
})
