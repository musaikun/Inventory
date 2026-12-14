// ルームの操作ログのチャンク保存（RoomDO の _appendAudit・_readAudit・_nextRev）。
// 1つの値の上限（128KiB）に当たらないよう AUDIT_CHUNK_SIZE 件ずつ別キーへ分け、旧形式（auditLog の1キー）は初回の追記で移し、
// MAX_AUDIT_LOG を超えた分は古いチャンクごと捨てる。.ts へ移しても同じであること（REF-001）
import { describe, it, expect } from 'vitest'
import { RoomDO } from '../src/RoomDO.js'
import { makeState } from './doState.js'
import { AUDIT_CHUNK_SIZE, MAX_AUDIT_LOG } from '../src/constants.js'

const key = (i) => `audit:${String(i).padStart(6, '0')}`
const auditKeys = (state) => [...state._store.keys()].filter((k) => k.startsWith('audit:')).sort()
const mk = (initial = {}) => { const state = makeState([], initial); return { state, room: new RoomDO(state, {}) } }

describe('操作ログのチャンク', () => {
  it('id は時刻・連番・乱数。fields で上書きでき、チャンクがいっぱいなら次のキーへ', async () => {
    const { state, room } = mk()
    const first = await room._appendAudit({ ingredient: 'トマト', timestamp: 5 })
    expect(first.id).toMatch(/^\d+-01[0-9a-f]{10}$/)
    expect(first).toMatchObject({ ingredient: 'トマト', timestamp: 5 })
    for (let i = 1; i < AUDIT_CHUNK_SIZE; i++) await room._appendAudit({ n: i })
    expect(auditKeys(state)).toEqual([key(0)])
    const next = await room._appendAudit({ n: 'next', id: 'given' })
    expect(next.id).toBe('given')
    expect(auditKeys(state)).toEqual([key(0), key(1)])
    expect(state._store.get(key(1))).toEqual([next])
    const all = await room._readAudit()
    expect(all).toHaveLength(AUDIT_CHUNK_SIZE + 1)
    expect(all[0]).toBe(first)
    expect(all.at(-1)).toBe(next)
  })

  it('旧形式（auditLog）は初回の追記でチャンクへ移し、旧キーを消す。読むときは旧形式を先に置く', async () => {
    const legacy = Array.from({ length: AUDIT_CHUNK_SIZE + 3 }, (_, i) => ({ id: `old-${i}` }))
    const { state, room } = mk({ auditLog: legacy })
    expect((await room._readAudit()).map((e) => e.id)).toEqual(legacy.map((e) => e.id))
    const added = await room._appendAudit({ n: 1 })
    expect(state._store.has('auditLog')).toBe(false)
    expect(auditKeys(state)).toEqual([key(0), key(1)])
    expect(state._store.get(key(1)).map((e) => e.id)).toEqual(['old-' + AUDIT_CHUNK_SIZE, 'old-' + (AUDIT_CHUNK_SIZE + 1), 'old-' + (AUDIT_CHUNK_SIZE + 2), added.id])
    expect((await room._readAudit()).map((e) => e.id)).toEqual([...legacy.map((e) => e.id), added.id])
  })

  it('上限を超えたら古いチャンクから捨てる', async () => {
    const maxChunks = Math.ceil(MAX_AUDIT_LOG / AUDIT_CHUNK_SIZE)
    const initial = {}
    for (let i = 0; i < maxChunks; i++) initial[key(i)] = Array.from({ length: AUDIT_CHUNK_SIZE }, (_, j) => ({ id: `${i}-${j}` }))
    const { state, room } = mk(initial)
    await room._appendAudit({ n: 1 })
    const keys = auditKeys(state)
    expect(keys).toHaveLength(maxChunks)
    expect(keys[0]).toBe(key(1))
    expect(keys.at(-1)).toBe(key(maxChunks))
  })

  it('在庫の版は保存した値から1つずつ進む', async () => {
    const { state, room } = mk({ rev: 7 })
    expect(await room._nextRev()).toBe(8)
    expect(await room._nextRev()).toBe(9)
    expect(state._store.get('rev')).toBe(9)
    expect(await mk().room._nextRev()).toBe(1)
  })
})
