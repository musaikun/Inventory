// 記録の封を端末で確かめる（REC-001）。覚えた封から今の封まで、hash のつながりを計算し直す
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { verifyLedger } from './useLedgerCheck.js'
import { rowsHash, sealHash } from '../services/ledgerHash.js'

vi.mock('../utils/errorReport.js', () => ({ reportError: () => {} }))

const body = p => readFileSync(fileURLToPath(new URL(p, import.meta.url)), 'utf8').split('\n').filter(l => !l.includes('と同じ中身')).join('\n')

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

describe('ledgerHash', () => {
  it('サーバーと同じ中身', () => {
    expect(body('../services/ledgerHash.js')).toBe(body('../../../worker/src/ledgerHash.js'))
  })
})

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
