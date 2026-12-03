// 品目の設定の上限（CAP-001 段1）。D1 の1行の上限（2MB）で落ちる前に、わかる言葉で止める
import { describe, it, expect } from 'vitest'
import { createD1 } from './d1Harness.js'
import { handleConfigPatch, handleConfigPut, handleConfigGetVersioned } from '../src/storeHandler.js'
import { MAX_CONFIG_BYTES } from '../src/constants.js'

function setup() {
  const h = createD1()
  h.sqlite.prepare("INSERT INTO stores (shop_code, created_at, updated_at) VALUES ('S1', '2026-12-03', '2026-12-03')").run()
  return h
}
const names = n => [...Array(n)].map((_, i) => `国産キャベツ（業務用・大玉）産地直送品番号${i}`)
const bytes = v => new TextEncoder().encode(JSON.stringify(v)).length
const ok = async (prev, next) => next

describe('設定の大きさの上限', () => {
  it('上限より小さい取込（差分が大きい）は 1MB を超えても保存できる', async () => {
    const { db } = setup()
    const items = names(16000)
    const patch = { keys: { order: items } }
    expect(bytes(patch)).toBeGreaterThan(1_000_000)
    expect(bytes(patch)).toBeLessThan(MAX_CONFIG_BYTES)
    const r = await handleConfigPatch(db, 'S1', patch, ok)
    expect(r.ok).toBe(true)
    expect((await handleConfigGetVersioned(db, 'S1')).config.order.length).toBe(16000)
  })

  it('重ねた後が上限を超えるなら保存せず config_too_large', async () => {
    const { db } = setup()
    const items = names(16000)
    await handleConfigPatch(db, 'S1', { keys: { order: items } }, ok)
    const before = await handleConfigGetVersioned(db, 'S1')
    const r = await handleConfigPatch(db, 'S1', { keys: { axisItemOrderA: items.slice(0, 6000) } }, ok)
    expect(r).toMatchObject({ _status: 413, code: 'config_too_large', limit: MAX_CONFIG_BYTES })
    expect(r.bytes).toBeGreaterThan(MAX_CONFIG_BYTES)
    expect((await handleConfigGetVersioned(db, 'S1')).version).toBe(before.version)
  })

  it('丸ごとの保存（古い端末）も 1MB を超えて上限までは保存できる', async () => {
    const { db } = setup()
    const body = { order: names(16000) }
    expect(bytes(body)).toBeGreaterThan(1_000_000)
    expect(await handleConfigPut(db, 'S1', body)).toEqual({ ok: true })
  })

  it('丸ごとの保存（古い端末）も上限で止める', async () => {
    const { db } = setup()
    const items = names(16000)
    const r = await handleConfigPut(db, 'S1', { order: items, axisItemOrderA: items })
    expect(r).toMatchObject({ _status: 413, code: 'config_too_large' })
  })
})
