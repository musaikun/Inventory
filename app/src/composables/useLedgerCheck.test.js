// 記録の封を端末で確かめる（REC-001）。覚えた封から今の封まで、hash のつながりを計算し直す
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { verifyLedger } from './useLedgerCheck.js'
import { rowsHash, sealHash } from '../../../shared/ledgerHash.js'

vi.mock('../utils/errorReport.js', () => ({ reportError: () => {} }))

const row = (seq, extra = {}) => ({ seq, shop_code: 'S1', at: '2026-12-03T00:00:00.000Z', actor_id: 'owner', actor_name: '山田', target: 'task', target_id: 't1', action: 'edit', changes_json: '{}', ...extra })
async function chain(groups) {
  const seals = [], rowsOf = {}
  let prev = '', from = 0
  for (const [i, rows] of groups.entries()) {
    const n = i + 1, upto = rows[rows.length - 1].seq, rh = await rowsHash(rows)
    const hash = await sealHash(prev, n, upto, rh)
    seals.push({ n, from_seq: from, upto_seq: upto, rows: rows.length, rows_hash: rh, prev_hash: prev, hash, at: '' })
    rowsOf[n] = rows; prev = hash; from = upto
  }
  return { seals, rowsOf }
}
const fakeApi = ({ seals, rowsOf }) => async path => {
  const rows = path.match(/ledger\/(\d+)\/rows$/)
  if (rows) return { rows: rowsOf[rows[1]] }
  const m = path.match(/from=(\d+)/)
  return { seals: m ? seals.filter(s => s.n >= Number(m[1])) : seals.slice(-1) }
}

beforeEach(() => localStorage.clear())

describe('verifyLedger', () => {
  it('初めては今の封を覚えるだけ。次はつながりを確かめ、管理者は中身も計算する', async () => {
    const c = await chain([[row(1), row(2)]])
    expect(await verifyLedger('S1', { api: fakeApi(c) })).toEqual({ ok: true, checked: 0 })
    const c2 = await chain([[row(1), row(2)], [row(5)], [row(9)]])
    expect(await verifyLedger('S1', { admin: true, api: fakeApi(c2) })).toEqual({ ok: true, checked: 2 })
    expect(JSON.parse(localStorage.getItem('_ledger_anchor_v1')).n).toBe(3)
  })

  it('覚えた封が書き換わった・消えた・中身が合わない は合わない', async () => {
    const c = await chain([[row(1)], [row(2)]])
    await verifyLedger('S1', { api: fakeApi({ seals: c.seals.slice(0, 1), rowsOf: c.rowsOf }) })
    // 1番目の封から作り直された（記録を書き換えて封を計算し直した）
    const forged = await chain([[row(1, { actor_name: '佐藤' })], [row(2)]])
    expect(await verifyLedger('S1', { api: fakeApi(forged) })).toMatchObject({ ok: false, reason: 'changed', n: 1 })
    // 封が消えた
    expect(await verifyLedger('S1', { api: fakeApi({ seals: [], rowsOf: {} }) })).toMatchObject({ ok: false, reason: 'missing' })
    // 新しい封の中身だけ書き換え（封はそのまま）: 管理者の端末で見つかる
    const tampered = { seals: c.seals, rowsOf: { ...c.rowsOf, 2: [row(2, { action: 'delete' })] } }
    expect(await verifyLedger('S1', { api: fakeApi(tampered) })).toEqual({ ok: true, checked: 0 })   // スタッフは中身を読まない
    localStorage.clear()
    await verifyLedger('S1', { api: fakeApi({ seals: c.seals.slice(0, 1), rowsOf: c.rowsOf }) })
    expect(await verifyLedger('S1', { admin: true, api: fakeApi(tampered) })).toMatchObject({ ok: false, reason: 'rows', n: 2 })
  })

  it('つながらない封（前の hash が違う）は合わない。読めないときは次に', async () => {
    const c = await chain([[row(1)], [row(2)]])
    await verifyLedger('S1', { api: fakeApi({ seals: c.seals.slice(0, 1), rowsOf: c.rowsOf }) })
    const bad = { seals: [c.seals[0], { ...c.seals[1], prev_hash: 'x' }], rowsOf: c.rowsOf }
    expect(await verifyLedger('S1', { api: fakeApi(bad) })).toMatchObject({ ok: false, reason: 'broken' })
    expect(await verifyLedger('S1', { api: async () => null })).toEqual({ ok: true, checked: 0 })
  })
})

// REC-004: 封の行にある操作ログの指紋を、今の操作ログと突き合わせる
import { checkAuditSeals } from './useLedgerCheck.js'
import { auditDigest } from '../../../shared/auditDigest.js'

describe('checkAuditSeals', () => {
  const entries = [
    { id: '1-a', ingredient: 'トマト', action: 'new', delta: 3, totalQty: 3, unit: '個', enteredBy: '田中', enteredById: 'd', timestamp: 1, createdAt: '2026-12-08T00:00:00.000Z' },
    { id: '2-b', ingredient: 'なす', action: 'new', delta: 1, totalQty: 1, unit: '本', enteredBy: '田中', enteredById: 'd', timestamp: 2, createdAt: '2026-12-08T00:00:01.000Z' },
  ]
  const asRow = e => ({ id: e.id, item: e.ingredient, action: e.action, delta: e.delta, totalQty: e.totalQty, unit: e.unit, enteredBy: e.enteredBy, enteredById: e.enteredById, at: e.timestamp })
  async function sealRow(list) {
    const digest = await auditDigest(list.map(asRow))
    return row(9, { target: 'session', target_id: 's1', action: 'seal', changes_json: JSON.stringify({ count: [null, list.length], upto: [null, '2026-12-08T00:10:00.000Z'], digest: [null, digest] }) })
  }

  it('合えば null。あとから届いた行（upto より後）は数えない', async () => {
    const r = await sealRow(entries)
    const later = { ...entries[0], id: '3-c', createdAt: '2026-12-08T01:00:00.000Z' }
    expect(await checkAuditSeals('S1', [r], { api: async () => [...entries, later] })).toBe(null)
  })

  it('書き換えた・消した は合わない', async () => {
    const r = await sealRow(entries)
    expect(await checkAuditSeals('S1', [r], { api: async () => [{ ...entries[0], totalQty: 30 }, entries[1]] })).toBe('s1')
    expect(await checkAuditSeals('S1', [r], { api: async () => [entries[0]] })).toBe('s1')
  })

  it('読めないときは判断しない', async () => {
    const r = await sealRow(entries)
    expect(await checkAuditSeals('S1', [r], { api: async () => { throw new Error('offline') } })).toBe(null)
  })
})

// REC-005: 一度確かめた古い封も、開くたびに無作為に選んで計算し直す
describe('抜き取り検査', () => {
  async function setupChain() {
    const c = await chain([[row(1)], [row(2)], [row(3)], [row(4)]])
    await verifyLedger('S1', { api: fakeApi(c) })            // 4番を覚える
    return c
  }

  it('古い封の中身があとから書き換えられていたら見つける', async () => {
    const c = await setupChain()
    const tampered = { ...c.rowsOf, 2: [row(2, { changes_json: '{"x":1}' })] }
    const r = await verifyLedger('S1', { admin: true, spot: 1, rand: () => 0.4, api: fakeApi({ seals: c.seals, rowsOf: tampered }) })
    expect(r).toEqual({ ok: false, reason: 'rows', n: 2 })
  })

  it('古い封ごと作り直されていたら、つながりで見つける', async () => {
    const c = await setupChain()
    const forged = await chain([[row(1)], [row(2, { changes_json: '{"x":1}' })], [row(3)], [row(4)]])
    const r = await verifyLedger('S1', { admin: true, spot: 1, rand: () => 0.4, api: fakeApi(forged) })
    expect(r.ok).toBe(false)
  })

  it('合っていれば何も言わない。管理者でなければ抜き取らない', async () => {
    const c = await setupChain()
    expect(await verifyLedger('S1', { admin: true, spot: 2, rand: () => 0, api: fakeApi(c) })).toEqual({ ok: true, checked: 0 })
    const tampered = { ...c.rowsOf, 1: [row(1, { action: 'delete' })] }
    expect((await verifyLedger('S1', { spot: 2, rand: () => 0, api: fakeApi({ seals: c.seals, rowsOf: tampered }) })).ok).toBe(true)
  })
})
