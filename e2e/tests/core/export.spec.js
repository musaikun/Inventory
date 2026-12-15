// 根幹: 店の記録をサーバーから書き出せる（RET-001・復元）。権限は「レポート・過去の履歴」、見せ方は画面と同じ
import { test, expect } from '@playwright/test'
import { api, newStore, newStaff } from './client.js'

test('やること・変更の記録を期間で読める。権限の無い人は 403、金額を見られない人には単価の前後を出さない', async () => {
  const { code, token } = await newStore()
  const t = { id: 't_ex' + Math.random().toString(36).slice(2, 8), date: '2026-12-03', text: '仕込み', assign: 'anyone', updatedAt: new Date().toISOString() }
  await api('POST', `/store/${code}/tasks`, { token, body: t })
  await api('PUT', `/store/${code}/config`, { token, body: { order: ['トマト'], prices: { トマト: 100 } } })
  const v = (await api('GET', `/store/${code}/config`, { token })).body._version
  await api('POST', `/store/${code}/config/patch`, { token, body: { _base: v, _patch: { maps: { prices: { トマト: 120 }, units: { トマト: '個' } } } } })

  const tasks = await api('GET', `/store/${code}/export?kind=tasks&from=2026-12-01&to=2026-12-31`, { token })
  expect(tasks.status).toBe(200)
  expect(tasks.body.rows.map(r => r.body)).toEqual(['仕込み'])
  expect(tasks.body.next).toBeNull()
  expect((await api('GET', `/store/${code}/export?kind=tasks&from=2026-11-01&to=2026-11-30`, { token })).body.rows).toEqual([])

  const own = (await api('GET', `/store/${code}/export?kind=changes`, { token })).body.rows
  expect(own.filter(r => r.target === 'config' && r.changes.prices).map(r => r.changes.prices)).toContainEqual([100, 120])

  const noReport = await newStaff(code, token, '田中', { groups: ['tasks'] })
  expect((await api('GET', `/store/${code}/export?kind=changes`, { token: noReport.token })).status).toBe(403)
  const reporter = await newStaff(code, token, '鈴木', { groups: ['report'] })
  const seen = (await api('GET', `/store/${code}/export?kind=changes`, { token: reporter.token })).body.rows
  expect(seen.some(r => r.changes.prices)).toBe(false)
  expect(seen.some(r => r.target === 'staff')).toBe(false)
  expect((await api('GET', `/store/${code}/export?kind=x`, { token })).status).toBe(400)
})
