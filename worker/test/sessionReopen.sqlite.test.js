/**
 * 完了した棚卸を続きから再開する（User決定 2026-11-30・migration 0039）。
 * 実SQLite（全migration適用）で、完了 → 再開 → 完了し直す と、再開できない条件・再開中を守る処理を固定する。
 */
import { describe, it, expect } from 'vitest'
import { createD1 } from './d1Harness.js'
import {
  handleSessionComplete, handleSessionsGet, handleSessionDelete, handleHistoryDelete, handlePurgeUnfinished,
  handleInventoryGet, handleHistoryGet,
} from '../src/storeHandler.js'
import { handleSessionReopen, reopenInventoryPayload } from '../src/sessionReopen.js'

const CODE = 'SHOPAA'
const SID  = '11111111-1111-4111-8111-111111111111'
const SID2 = '22222222-2222-4222-8222-222222222222'
const ADMIN = { name: '店長', id: 'owner', admin: true }

const body = (inv, takenAt = '2026-08-09') => ({
  inventory: inv, prices: { トマト: 100, レタス: 200 }, takenAt,
  snapshot: {
    sessionId: SID, date: takenAt,
    items: Object.entries(inv).map(([item, v]) => ({ item, qty: v.qty, unit: v.unit, at: 1754700000000, flagged: item === 'レタス' })),
    participants: [{ name: 'はぶ', items: Object.keys(inv).map(item => ({ item })) }],
  },
})
const INV1 = { トマト: { qty: 3, unit: '個' }, レタス: { qty: 2, unit: '玉' } }
const INV2 = { トマト: { qty: 5, unit: '個' }, レタス: { qty: 2, unit: '玉' } }

async function completed() {
  const h = createD1()
  h.seedStore(CODE, { sessionId: SID })
  const done = await handleSessionComplete(h.db, CODE, SID, body(INV1))
  expect(done.ok).toBe(true)
  h.sqlite.prepare("UPDATE sessions SET completed_by = 'はぶ', completed_by_id = 'st_habu' WHERE id = ?").run(SID)
  return h
}
const row = h => h.rows('SELECT * FROM sessions WHERE id = ?', SID)[0]

describe('完了した棚卸を再開する', () => {
  it('進行中に戻り、取り消した完了は控えに残る。進行中の在庫は記録の数で作り直す', async () => {
    const h = await completed()
    const endedAt = row(h).ended_at
    const res = await handleSessionReopen(h.db, CODE, SID, ADMIN)
    expect(res.ok).toBe(true)
    expect(res.session.reopenAsOf).toBe(endedAt)
    expect(row(h)).toMatchObject({ status: 'active', ended_at: null, completed_by: null, reopen_as_of: endedAt })
    expect(row(h).reopened_at).toBeTruthy()
    expect(h.rows('SELECT * FROM session_completions WHERE session_id = ?', SID)).toEqual([])
    const kept = h.rows('SELECT * FROM session_reopens WHERE session_id = ?', SID)
    expect(kept).toHaveLength(1)
    expect(kept[0]).toMatchObject({ reopened_by: '店長', prev_completed_at: endedAt, prev_completed_by: 'はぶ', prev_item_count: 2 })
    expect(kept[0].prev_fingerprint).toBeTruthy()
    expect(JSON.parse(kept[0].prev_snapshot_json).items).toHaveLength(2)
    // 元の明細・記録は完了し直すまで残す
    expect(h.rows('SELECT * FROM inventory_lines WHERE session_id = ?', SID)).toHaveLength(2)
    expect((await handleHistoryGet(h.db, CODE)).map(s => s.sessionId)).toContain(SID)
    // 進行中の在庫（別の端末・ルームが続きから入る）
    const inv = await handleInventoryGet(h.db, CODE)
    expect(inv.sessionId).toBe(SID)
    expect(inv.inventory.トマト).toMatchObject({ qty: 3, unit: '個', enteredBy: 'はぶ' })
    expect(inv.recountFlags.レタス).toBeTruthy()
    // 一覧には中断中として出る（再開中の印つき）
    const s = (await handleSessionsGet(h.db, CODE)).find(x => x.id === SID)
    expect(s).toMatchObject({ status: 'active', reopenAsOf: endedAt, reopenCount: 1 })
    expect(s.reopenedAt).toBeTruthy()
  })

  it('完了し直すと新しい内容で確定する。もう一度再開しても「この時点」は最初の完了のまま', async () => {
    const h = await completed()
    const first = row(h).ended_at
    await handleSessionReopen(h.db, CODE, SID, ADMIN)
    const again = await handleSessionComplete(h.db, CODE, SID, body(INV2))
    expect(again.ok).toBe(true)
    expect(row(h)).toMatchObject({ status: 'completed', reopened_at: null, reopen_as_of: first })
    expect(h.rows("SELECT qty FROM inventory_lines WHERE session_id = ? AND item_name = 'トマト'", SID)[0].qty).toBe(5)
    const res = await handleSessionReopen(h.db, CODE, SID, ADMIN)
    expect(res.session.reopenAsOf).toBe(first)
    expect(h.rows('SELECT * FROM session_reopens WHERE session_id = ?', SID)).toHaveLength(2)
  })

  it('完了させた本人は再開できる。ほかのスタッフはできない', async () => {
    const h = await completed()
    expect((await handleSessionReopen(h.db, CODE, SID, { name: '鈴木', id: 'st_suzuki', admin: false }))._status).toBe(403)
    expect((await handleSessionReopen(h.db, CODE, SID, { name: 'はぶ', id: 'st_habu', admin: false })).ok).toBe(true)
  })

  it('完了から3日を過ぎたもの・あとに別の棚卸を完了したもの・ほかに進行中があるものは再開しない', async () => {
    const h = await completed()
    const later = Date.parse(row(h).ended_at) + 3 * 86400_000 + 1000
    expect((await handleSessionReopen(h.db, CODE, SID, ADMIN, later)).code).toBe('reopen_expired')
    h.seedSession(CODE, SID2, { status: 'active', type: 'order' })
    expect((await handleSessionReopen(h.db, CODE, SID, ADMIN)).code).toBe('active_exists')
    h.sqlite.prepare("UPDATE sessions SET status = 'completed', type = 'stock', ended_at = '2999-01-01T00:00:00.000Z' WHERE id = ?").run(SID2)
    expect((await handleSessionReopen(h.db, CODE, SID, ADMIN)).code).toBe('reopen_locked')
    expect(row(h).status).toBe('completed')
  })

  it('完了していないもの・発注は再開しない', async () => {
    const h = createD1()
    h.seedStore(CODE, { sessionId: SID })
    expect((await handleSessionReopen(h.db, CODE, SID, ADMIN)).code).toBe('not_completed')
    h.seedSession(CODE, SID2, { status: 'completed', type: 'order' })
    expect((await handleSessionReopen(h.db, CODE, SID2, ADMIN)).code).toBe('not_reopenable')
    expect((await handleSessionReopen(h.db, 'ZZZZZZ', SID, ADMIN))._status).toBe(404)
  })
})

describe('再開中の棚卸を守る', () => {
  it('破棄・記録の削除・品目の一括削除に伴う掃除で、元の完了の記録を消さない', async () => {
    const h = await completed()
    await handleSessionReopen(h.db, CODE, SID, ADMIN)
    expect((await handleSessionDelete(h.db, CODE, SID)).code).toBe('session_reopened')
    expect((await handleHistoryDelete(h.db, CODE, SID))._status).toBe(409)
    expect((await handlePurgeUnfinished(h.db, CODE)).ok).toBe(true)
    expect(row(h)).toMatchObject({ status: 'active', deleted_at: null })
    expect(h.rows('SELECT * FROM inventory_lines WHERE session_id = ?', SID)).toHaveLength(2)
    expect(h.rows('SELECT * FROM store_history WHERE session_id = ?', SID)).toHaveLength(1)
    expect((await handleInventoryGet(h.db, CODE)).sessionId).toBe(SID)
  })
})

describe('reopenInventoryPayload', () => {
  it('入れた時刻は「この時点」より後にしない。時刻の無い品目は「この時点」', () => {
    const p = reopenInventoryPayload(SID, { items: [{ item: 'a', qty: 1, at: 900 }, { item: 'b', qty: 2, at: 2000 }, { item: 'c', qty: 3 }, { item: 'd', qty: null }] }, 1000, 5000)
    expect(p.inventory).toEqual({
      a: { qty: 1, unit: '', enteredBy: '', updatedAt: 900 },
      b: { qty: 2, unit: '', enteredBy: '', updatedAt: 1000 },
      c: { qty: 3, unit: '', enteredBy: '', updatedAt: 1000 },
    })
    expect(p.sessionId).toBe(SID)
  })
})
