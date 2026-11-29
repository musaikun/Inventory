// 根幹: だれが入れるか・何ができるか。画面を通さず API だけで確かめる。
// 守るもの: オーナーのログインは1か所（入り直すと前のトークンは無効）、スタッフは本人のトークンで入りオーナーを切らない、
// 権限の無い操作はサーバーが断る（D-032）、店の削除はオーナーだけ（D-031）で、削除後は何も読めず入れない。
import { test, expect } from '@playwright/test'
import { api, newStore, login, newStaff, completeStocktake, roomSocket, OWNER_PIN } from './client.js'

test('オーナーが入り直すと前のトークンは使えない。スタッフが入ってもオーナーは切れない', async () => {
  const { code, token: first } = await newStore()
  expect((await api('GET', `/store/${code}/history`, { token: first })).status).toBe(200)

  const again = await login(code)
  expect(again.status).toBe(200)
  expect((await api('GET', `/store/${code}/history`, { token: first })).status).toBe(401)
  const owner = again.body.token

  const staff = await newStaff(code, owner, '鈴木')
  expect((await api('GET', `/store/${code}/history`, { token: staff.token })).status).toBe(200)
  expect((await api('GET', `/store/${code}/history`, { token: owner })).status).toBe(200)

  // 間違った暗証番号では入れない
  expect((await login(code, '111111')).status).toBe(401)
})

test('権限の無い操作はサーバーが断る（画面で隠すだけに頼らない）', async () => {
  const { code, token: owner } = await newStore()
  await completeStocktake(code, owner, { トマト: 7 })
  // タスク管理だけのスタッフ: 過去の棚卸・進行中の数・入出庫・発注は触れない
  const tasksOnly = await newStaff(code, owner, '田中', { groups: ['tasks'] })
  const t = tasksOnly.token
  expect((await api('GET', `/store/${code}/history`, { token: t })).status).toBe(403)
  expect((await api('PUT', `/store/${code}/inventory`, { token: t, body: { inventory: {} } })).status).toBe(403)
  expect((await api('POST', `/store/${code}/movements`, { token: t, body: { type: 'in', lines: [{ item: 'トマト', qty: 1 }] } })).status).toBe(403)
  expect((await api('POST', `/store/${code}/sessions`, { token: t, body: { type: 'stock' } })).status).toBe(403)
  // スタッフの管理はオーナー・管理者だけ
  expect((await api('GET', `/store/${code}/staff`, { token: t })).status).toBe(403)
  // 金額: 在庫管理のスタッフには単価が届くが、レポートだけの人には届かない
  await api('PUT', `/store/${code}/config`, { token: owner, body: { order: ['トマト'], prices: { トマト: 120 } } })
  const reporter = await newStaff(code, owner, '佐藤', { groups: ['report'] })
  expect((await api('GET', `/store/${code}/config`, { token: reporter.token })).body.prices).toEqual({})
  expect((await api('GET', `/store/${code}/config`, { token: owner })).body.prices).toEqual({ トマト: 120 })
})

test('店の削除はオーナーだけ。削除後はデータを読めず、入れず、ルームにもつながらない', async () => {
  const { code, token: owner } = await newStore()
  await completeStocktake(code, owner, { トマト: 7 })
  const staff = await newStaff(code, owner, '鈴木')
  const body = { requestId: crypto.randomUUID(), pin: OWNER_PIN, confirmation: code }

  // スタッフは店舗の暗証番号を知っていても消せない
  const byStaff = await api('DELETE', '/auth/account', { token: staff.token, body })
  expect(byStaff.status).toBe(403)
  expect(byStaff.body.code).toBe('owner_only')

  const byOwner = await api('DELETE', '/auth/account', { token: owner, body })
  expect(byOwner.status).toBe(200)
  // 同じ要求の再送は「削除済み」を返す（応答を受け取れなかった端末の送り直し）
  expect((await api('DELETE', '/auth/account', { token: owner, body })).body.alreadyDeleted).toBe(true)

  expect((await api('GET', `/store/${code}/history`, { token: owner })).status).toBe(401)
  expect((await api('GET', `/store/${code}/history`, { token: staff.token })).status).toBe(401)
  expect((await login(code)).status).toBe(401)
  // ルームの入口も閉じている
  const r = await fetch(`http://127.0.0.1:${Number(process.env.E2E_WORKER_PORT || 8787)}/room/${code}/status`)
  expect([401, 403, 404, 410]).toContain(r.status)
  await expect(roomSocket(code)).rejects.toThrow()
})
