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

// Worker の設定の置き方（CAP-001 段2）。関門は本番と同じ dual で回し（QA-08）、続けてこのファイルだけ on でも回す（npm run test:split）
const MODE = process.env.E2E_CONFIG_SPLIT || 'dual'

test(`品目の表が 1.5MB を超えるとき（CONFIG_SPLIT=${MODE}）: on は行へ分けて保存でき同じ形で読める。dual は塊に全部残すので config_too_large で、前の設定のまま`, async () => {
  const { code, token } = await newStore()
  const items = names(9000)
  let v = 0
  const statuses = []
  for (const patch of [
    { keys: { order: items } },
    { maps: { units: Object.fromEntries(items.map(n => [n, 'ケース'])) } },
    { maps: { codes: Object.fromEntries(items.map((n, i) => [n, 'A' + i])) } },
  ]) {
    const r = await api('POST', `/store/${code}/config/patch`, { token, body: { _patch: patch, _base: v } })
    statuses.push(r.status)
    if (r.status !== 200) { expect(r.body).toMatchObject({ code: 'config_too_large', limit: 1_500_000 }); break }
    v = r.body.version
  }
  const got = await api('GET', `/store/${code}/config`, { token })
  if (MODE !== 'on') {
    // 本番（dual）: どこかで断られ、断られる前の版のまま読める（壊れた半端な設定にならない）
    expect(statuses.at(-1)).toBe(413)
    expect(got.body.version ?? v).toBe(v)
    expect(got.body.order.length).toBe(9000)
    expect(got.body._split ?? false).toBe(false)
    return
  }
  expect(statuses).toEqual([200, 200, 200])
  expect(got.body._split).toBe(true)
  expect(bytes(got.body)).toBeGreaterThan(1_500_000)
  expect(got.body.units[items[0]]).toBe('ケース')
  expect(got.body.codes[items[8999]]).toBe('A8999')
  // 1品目だけ直す
  const one = await api('POST', `/store/${code}/config/patch`, { token, body: { _patch: { maps: { units: { [items[5]]: '箱' } } }, _base: v } })
  expect(one.status).toBe(200)
  expect((await api('GET', `/store/${code}/config`, { token })).body.units[items[5]]).toBe('箱')
})
