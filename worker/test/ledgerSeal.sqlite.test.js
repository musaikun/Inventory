// 記録の封（REC-001・migration 0047）。店ごとにハッシュの鎖で封をし、1行でも書き換えると合わなくなる
import { describe, it, expect } from 'vitest'
import { createD1 } from './d1Harness.js'
import { sealLedgers, handleLedgerGet, handleLedgerRows, rowsHash, sealHash } from '../src/ledgerSeal.js'

function setup() {
  const h = createD1()
  const run = (sql, ...a) => h.sqlite.prepare(sql).run(...a)
  for (const c of ['S1', 'S2']) run("INSERT INTO stores (shop_code, created_at, updated_at) VALUES (?, '2026-12-03', '2026-12-03')", c)
  const log = (code, action = 'edit') => run(`INSERT INTO change_log (shop_code, at, actor_id, actor_name, target, target_id, action, changes_json)
    VALUES (?, '2026-12-03T00:00:00.000Z', 'owner', '山田', 'task', 't1', ?, '{"text":["a","b"]}')`, code, action)
  return { ...h, run, log }
}

/** 端末と同じ確かめ方: 行から rows_hash、前の封から hash を計算し直す */
async function verify(db, code) {
  const { seals } = await handleLedgerGet(db, code, { from: 1 })
  let prev = ''
  for (const s of seals) {
    const { rows } = await handleLedgerRows(db, code, s.n)
    const rh = await rowsHash(rows)
    if (s.prev_hash !== prev || rh !== s.rows_hash || await sealHash(prev, s.n, s.upto_seq, rh) !== s.hash) return false
    prev = s.hash
  }
  return true
}

describe('記録の封', () => {
  it('店ごとに封をつなぐ。2回目は前の封の続き', async () => {
    const { db, log } = setup()
    log('S1'); log('S2'); log('S1')
    expect(await sealLedgers(db)).toEqual({ sealed: 2, rows: 3 })
    log('S1', 'done')
    expect(await sealLedgers(db)).toEqual({ sealed: 1, rows: 1 })
    expect(await sealLedgers(db)).toEqual({ sealed: 0, rows: 0 })
    const { seals } = await handleLedgerGet(db, 'S1', { from: 1 })
    expect(seals.map(s => [s.n, s.rows])).toEqual([[1, 2], [2, 1]])
    expect(seals[1].prev_hash).toBe(seals[0].hash)
    expect((await handleLedgerGet(db, 'S1', {})).seals[0].n).toBe(2)
    expect(await verify(db, 'S1')).toBe(true)
    expect(await verify(db, 'S2')).toBe(true)
  })

  it('記録を書き換えると、封と合わなくなる（トリガーを外して書き換えた場合）', async () => {
    const { db, log, sqlite } = setup()
    log('S1'); log('S1')
    await sealLedgers(db)
    expect(() => sqlite.prepare("UPDATE change_log SET actor_name = '佐藤'").run()).toThrow(/append-only/)
    sqlite.prepare('DROP TRIGGER trg_change_log_no_update').run()
    sqlite.prepare("UPDATE change_log SET actor_name = '佐藤' WHERE seq = 1").run()
    expect(await verify(db, 'S1')).toBe(false)
  })

  it('封をした記録を1行消すと、封と合わなくなる（トリガーを外して消した場合）', async () => {
    const { db, log, sqlite } = setup()
    log('S1'); log('S1'); log('S1')
    await sealLedgers(db)
    expect(() => sqlite.prepare('DELETE FROM change_log WHERE seq = 2').run()).toThrow(/append-only/)
    sqlite.prepare('DROP TRIGGER trg_change_log_no_delete').run()
    sqlite.prepare('DELETE FROM change_log WHERE seq = 2').run()
    expect(await verify(db, 'S1')).toBe(false)
  })

  it('封をした記録の順を入れ替えると、封と合わなくなる', async () => {
    const { db, log, sqlite } = setup()
    log('S1', 'add'); log('S1', 'done')
    await sealLedgers(db)
    expect(await verify(db, 'S1')).toBe(true)
    sqlite.prepare('DROP TRIGGER trg_change_log_no_update').run()
    sqlite.prepare("UPDATE change_log SET action = CASE seq WHEN 1 THEN 'done' ELSE 'add' END WHERE seq IN (1, 2)").run()
    expect(await verify(db, 'S1')).toBe(false)
  })

  it('封は書き換え・削除できない（消している最中の店だけ消せる）', async () => {
    const { db, log, sqlite, run } = setup()
    log('S1')
    await sealLedgers(db)
    expect(() => sqlite.prepare("UPDATE ledger_seals SET hash = 'x'").run()).toThrow(/append-only/)
    expect(() => sqlite.prepare('DELETE FROM ledger_seals').run()).toThrow(/append-only/)
    run("UPDATE stores SET deletion_pending_at = '2026-12-03' WHERE shop_code = 'S1'")
    sqlite.prepare("DELETE FROM ledger_seals WHERE shop_code = 'S1'").run()
  })

  it('1回に読む量を超えても、続きから漏れなく封をする', async () => {
    const { db, log } = setup()
    for (let i = 0; i < 7; i++) log('S1')
    await sealLedgers(db, { readRows: 3 })
    await sealLedgers(db, { readRows: 3 })
    await sealLedgers(db, { readRows: 3 })
    const { seals } = await handleLedgerGet(db, 'S1', { from: 1 })
    expect(seals.map(s => s.rows)).toEqual([3, 3, 1])
    expect(await verify(db, 'S1')).toBe(true)
  })

  it('封の無い番号は 404', async () => {
    const { db } = setup()
    expect((await handleLedgerRows(db, 'S1', 1))._status).toBe(404)
  })
})
