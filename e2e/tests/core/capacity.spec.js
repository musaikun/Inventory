// 根幹: 品目の設定の大きさの上限（CAP-001 段1）。D1 の1行の上限（2MB）で落ちる前に、わかる形で断る
import { test, expect } from '@playwright/test'
import { api, newStore } from './client.js'

const names = n => [...Array(n)].map((_, i) => `国産キャベツ（業務用・大玉）産地直送品番号${i}`)
const bytes = v => new TextEncoder().encode(JSON.stringify(v)).length

test('1MB を超える取込（差分）も上限までは保存できる。超えると config_too_large で、前の設定のまま', async () => {
  const { code, token } = await newStore()
  const items = names(16000)
  const patch = { keys: { order: items } }
  expect(bytes(patch)).toBeGreaterThan(1_000_000)
  const first = await api('POST', `/store/${code}/config/patch`, { token, body: { _patch: patch, _base: 0 } })
  expect(first.status).toBe(200)
  const v = first.body.version

  const over = await api('POST', `/store/${code}/config/patch`, { token, body: { _patch: { keys: { axisItemOrderA: items.slice(0, 6000) } }, _base: v } })
  expect(over.status).toBe(413)
  expect(over.body).toMatchObject({ code: 'config_too_large', limit: 1_500_000 })

  const now = await api('GET', `/store/${code}/config`, { token })
  expect(now.body.order.length).toBe(16000)
  expect(now.body.axisItemOrderA ?? []).toEqual([])
})
