// 設定は変えたところだけ送る（SYNC-1b・D-053・User 2026-12-03）
import { describe, it, expect, beforeEach, vi } from 'vitest'

async function freshStore() {
  vi.stubEnv('VITE_SYNC_WORKER_URL', 'https://sync.example.dev')
  vi.resetModules()
  return import('./useStore.js')
}
const base = { order: ['トマト', 'なす'], units: { トマト: '個', なす: '本' }, reorderPoints: {} }

describe('設定の保存', () => {
  let calls
  beforeEach(() => { localStorage.clear(); vi.unstubAllGlobals(); calls = [] })
  const stub = (respond) => vi.stubGlobal('fetch', async (url, init) => {
    calls.push({ url: String(url), method: init?.method, body: init?.body ? JSON.parse(init.body) : null })
    const r = respond(calls.at(-1))
    return { ok: r.status ? r.status < 400 : true, status: r.status ?? 200, json: async () => r.body ?? r }
  })

  it('前に受けた版が無ければ、これまでどおり丸ごと PUT', async () => {
    const store = await freshStore()
    store.shopCode.value = 'ABCDEF'
    stub(() => ({ ok: true }))
    await store.saveConfigToD1(base)
    expect(calls[0].method).toBe('PUT')
    expect(calls[0].url).toMatch(/\/config$/)
  })

  it('受けた版があれば、差分だけを /config/patch へ。返った版を次の基にする', async () => {
    const store = await freshStore()
    store.shopCode.value = 'ABCDEF'
    store.noteConfigBase(base, 4)
    stub(() => ({ ok: true, version: 5 }))
    await store.saveConfigToD1({ ...base, reorderPoints: { トマト: 3 } })
    expect(calls[0].method).toBe('POST')
    expect(calls[0].url).toMatch(/\/config\/patch$/)
    expect(calls[0].body).toEqual({ _patch: { maps: { reorderPoints: { トマト: 3 } } }, _base: 4 })
    expect(store._configBase().version).toBe(5)
  })

  it('変えていなければ送らない', async () => {
    const store = await freshStore()
    store.shopCode.value = 'ABCDEF'
    store.noteConfigBase(base, 4)
    stub(() => ({ ok: true }))
    expect(await store.saveConfigToD1({ ...base })).toBe(true)
    expect(calls).toEqual([])
  })

  it('その間に他の人が変えていたら、重ねた設定でそろえる（フック）', async () => {
    const store = await freshStore()
    store.shopCode.value = 'ABCDEF'
    store.noteConfigBase(base, 4)
    const got = []
    store.setConfigRebaseHook((srv, v) => got.push([srv, v]))
    const merged = { ...base, units: { トマト: '個', なす: '袋' }, reorderPoints: { トマト: 3 } }
    stub(() => ({ ok: true, version: 7, config: { ...merged, _version: 7 } }))
    await store.saveConfigToD1({ ...base, reorderPoints: { トマト: 3 } })
    expect(got).toEqual([[merged, 7]])
  })

  it('差分を知らない古い Worker（404）なら、丸ごとで送り直す', async () => {
    const store = await freshStore()
    store.shopCode.value = 'ABCDEF'
    store.noteConfigBase(base, 4)
    stub(c => (c.url.endsWith('/patch') ? { status: 404, body: { error: 'Not found' } } : { ok: true }))
    expect(await store.saveConfigToD1({ ...base, reorderPoints: { トマト: 3 } })).toBe(true)
    expect(calls.map(c => c.method)).toEqual(['POST', 'PUT'])
    expect(calls[1].body.reorderPoints).toEqual({ トマト: 3 })
  })
})
