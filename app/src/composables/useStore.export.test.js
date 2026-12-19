// 記録の書き出し（RET-001）と最新の封（REC-001）を、サーバーの応答から読む（TS-001 段階3・utils/storeShape.ts）
import { describe, it, expect, beforeEach, vi } from 'vitest'

const apiFetch = vi.fn()
vi.mock('../utils/api.js', () => ({ HTTP_BASE: 'https://w.test', apiFetch: (...a) => apiFetch(...a), setAuthInvalidatedHandler: vi.fn() }))

beforeEach(() => { localStorage.clear(); localStorage.setItem('_shop_code', 'KEJPFC'); vi.resetModules(); apiFetch.mockReset() })

describe('loadExportFromD1', () => {
  it('続き（next）が無くなるまで読んでつなぐ', async () => {
    const { loadExportFromD1 } = await import('./useStore.js')
    apiFetch.mockResolvedValueOnce({ rows: [{ id: 1 }], next: 'p2' }).mockResolvedValueOnce({ rows: [{ id: 2 }] })
    expect(await loadExportFromD1('tasks', { from: '2026-12-01' })).toEqual([{ id: 1 }, { id: 2 }])
    expect(apiFetch.mock.calls[1][0]).toContain('next=p2')
    expect(apiFetch.mock.calls[0][0]).toContain('from=2026-12-01')
  })
  it('行が読めなければ投げる（途中までのファイルを作らない）', async () => {
    const { loadExportFromD1 } = await import('./useStore.js')
    apiFetch.mockResolvedValueOnce({ rows: [{ id: 1 }], next: 'p2' }).mockResolvedValueOnce({ error: 'x' })
    await expect(loadExportFromD1('tasks')).rejects.toThrow('記録を読めませんでした')
  })
  it('読み続けても終わらなければ投げる', async () => {
    const { loadExportFromD1 } = await import('./useStore.js')
    apiFetch.mockResolvedValue({ rows: [], next: 'again' })
    await expect(loadExportFromD1('changes', {}, 3)).rejects.toThrow('記録が多すぎます')
    expect(apiFetch).toHaveBeenCalledTimes(3)
  })
})

describe('loadLatestSealFromD1', () => {
  it('先頭の封・無い／読めなければ null', async () => {
    const { loadLatestSealFromD1 } = await import('./useStore.js')
    apiFetch.mockResolvedValueOnce({ seals: [{ hash: 'h2' }, { hash: 'h1' }] })
    expect(await loadLatestSealFromD1()).toEqual({ hash: 'h2' })
    apiFetch.mockResolvedValueOnce({ seals: [] })
    expect(await loadLatestSealFromD1()).toBeNull()
    apiFetch.mockRejectedValueOnce(new Error('offline'))
    expect(await loadLatestSealFromD1()).toBeNull()
  })
})
