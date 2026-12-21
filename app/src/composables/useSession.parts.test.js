// 完了要求の intent（端末に残す・段階・別セッションの分は捨てる）と失敗の読み分け（429・画面に出す内訳）
// （REF-001 で intent の保存と失敗の読み分けを別のファイルへ移す前に今の動きを留めた）。
// 以下は useSession.test.js と同じ前提:
//
// 第1修正セッションが確定した契約に合わせる。
//  - 完了は `POST /sessions/:id/complete` だけ。汎用 PUT で completed にしない
//    （server は `409 use_complete_endpoint` で塞いでいる）
//  - 完了中・結果不明中・完了済みに `active` を書かない
//  - 再送は組み立て済みの body をそのまま送る（fingerprint が一致しないと 409）
import { describe, it, expect, beforeEach, vi } from 'vitest'

const mocks = vi.hoisted(() => ({
  isAuthenticated: { value: true },
  updateSession:   vi.fn(async () => ({ ok: true })),
  completeSession: vi.fn(async () => ({ ok: true, sessionId: 'abc-123', type: 'stock', itemCount: 2, snapshotSaved: true })),
  getSessions:     vi.fn(async () => []),
  shopCode:        { value: 'ABCDEF' },
}))

vi.mock('./useAuth.js', () => ({
  isAuthenticated: mocks.isAuthenticated,
  updateSession:   mocks.updateSession,
  completeSession: mocks.completeSession,
  getSessions:     mocks.getSessions,
}))
vi.mock('./useStore.js', () => ({ shopCode: mocks.shopCode }))

import { useSession, resetLocalData } from './useSession.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'

// 再読込の再現: module registry を捨てて作り直す（localStorage はそのまま）
async function reloadSession() {
  vi.resetModules()
  const mod = await import('./useSession.js')
  return mod.useSession()
}

const SESSION = { id: 'abc-123', shopCode: 'ABCDEF', startedAt: '2026-06-11', status: 'active', itemCount: 0 }

// services/sessionCompletion.js の戻り値と同じ形
const STOCK_REQ = {
  ok: true, type: 'stock',
  snapshot: { sessionId: 'abc-123', date: '2026-08-17', items: [{ item: '玉ねぎ', qty: 5 }] },
  body: {
    inventory: { 玉ねぎ: { qty: 5, unit: '箱' } },
    prices:    { 玉ねぎ: 300 },
    takenAt:   '2026-08-17',
    snapshot:  { sessionId: 'abc-123', date: '2026-08-17', items: [{ item: '玉ねぎ', qty: 5 }] },
  },
}
const ORDER_REQ = { ok: true, type: 'order', snapshot: null, body: { itemCount: 12 } }

function httpError(status, code) {
  const e = new Error(code ?? `HTTP ${status}`)
  e.status = status
  e.code   = code
  return e
}

const savedIntent = () => JSON.parse(localStorage.getItem(STORAGE_KEYS.completionIntent) || 'null')

beforeEach(() => {
  localStorage.clear()
  vi.clearAllMocks()
  mocks.isAuthenticated.value = true
  mocks.shopCode.value = 'ABCDEF'
  resetLocalData()
})

describe('失敗の読み分け', () => {
  it('429 は混んでいるだけ。サーバーの状態は分からないので結果不明・再試行できる・intent を残す', async () => {
    const s = useSession(); s.begin({ ...SESSION })
    mocks.completeSession.mockRejectedValueOnce(httpError(429, 'rate_limited'))
    const r = await s.complete(STOCK_REQ)
    expect(r).toMatchObject({ ok: false, reason: 'save_failed', unknown: true, retryable: true, detail: 'HTTP 429 / rate_limited' })
    expect(s.completionUnknown.value).toBe(true)
    expect(savedIntent().body).toEqual(STOCK_REQ.body)
  })

  it('画面に出す内訳: コードの有無・サーバーの原因の要約・通信断', async () => {
    const s = useSession(); s.begin({ ...SESSION })
    mocks.completeSession.mockRejectedValueOnce(httpError(503))
    expect((await s.complete(STOCK_REQ)).detail).toBe('HTTP 503')
    const withDetail = httpError(500, 'internal'); withDetail.body = { detail: 'D1 が応答しない' }
    mocks.completeSession.mockRejectedValueOnce(withDetail)
    expect((await s.complete(STOCK_REQ)).detail).toBe('HTTP 500 / internal — D1 が応答しない')
    mocks.completeSession.mockRejectedValueOnce(new TypeError('Failed to fetch'))
    expect((await s.complete(STOCK_REQ)).detail).toBe('通信エラー: Failed to fetch')
    mocks.completeSession.mockRejectedValueOnce({})
    expect((await s.complete(STOCK_REQ)).detail).toBe('通信エラー: unknown')
  })

  it('サーバーが「再試行しない」と返した 5xx は、結果不明でも再試行に出さない', async () => {
    const s = useSession(); s.begin({ ...SESSION })
    const e = httpError(503); e.body = { retryable: false }
    mocks.completeSession.mockRejectedValueOnce(e)
    expect(await s.complete(STOCK_REQ)).toMatchObject({ unknown: true, retryable: false })
  })
})

describe('intent の段階', () => {
  it('送っている間は sending、受け付けられたら confirmed と結果を残す', async () => {
    const s = useSession(); s.begin({ ...SESSION })
    let release
    mocks.completeSession.mockImplementationOnce(() => new Promise(r => { release = r }))
    const p = s.complete(STOCK_REQ)
    await Promise.resolve()
    expect(savedIntent()).toMatchObject({ v: 1, phase: 'sending', sessionId: 'abc-123', shopCode: 'ABCDEF', type: 'stock' })
    expect(typeof savedIntent().at).toBe('string')
    release({ ok: true, snapshotSaved: true, itemCount: 1 })
    await p
    expect(savedIntent()).toMatchObject({ phase: 'confirmed', result: { ok: true, snapshotSaved: true, itemCount: 1 }, body: STOCK_REQ.body })
  })
})

describe('復帰', () => {
  it('同じ店でも別セッションの intent は復帰させず、端末からも消す', async () => {
    localStorage.setItem(STORAGE_KEYS.pendingSession, JSON.stringify({ ...SESSION }))
    localStorage.setItem(STORAGE_KEYS.completionIntent, JSON.stringify({ v: 1, sessionId: 'other', shopCode: 'ABCDEF', type: 'stock', body: { x: 1 }, phase: 'sending' }))
    const s = await reloadSession()
    s.restore()
    expect(s.completionUnknown.value).toBe(false)
    expect(localStorage.getItem(STORAGE_KEYS.completionIntent)).toBeNull()
  })

  it('壊れた intent は読まずに進む（進行中のセッションは戻る）', async () => {
    localStorage.setItem(STORAGE_KEYS.pendingSession, JSON.stringify({ ...SESSION }))
    localStorage.setItem(STORAGE_KEYS.completionIntent, '{broken')
    const s = await reloadSession()
    expect(s.restore().id).toBe('abc-123')
    expect(s.completionUnknown.value).toBe(false)
  })

  it('intent を書けない端末では送らず、結果不明にもしない', async () => {
    const s = useSession(); s.begin({ ...SESSION })
    const spy = vi.spyOn(Storage.prototype, 'setItem').mockImplementation((k) => { if (k === STORAGE_KEYS.completionIntent) throw new DOMException('full', 'QuotaExceededError') })
    try {
      const r = await s.complete(STOCK_REQ)
      expect(r).toMatchObject({ ok: false, reason: 'intent_not_persisted', unknown: false, retryable: true })
      expect(mocks.completeSession).not.toHaveBeenCalled()
      expect(s.completionUnknown.value).toBe(false)
    } finally { spy.mockRestore() }
  })
})
