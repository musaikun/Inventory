// REC-003: 完了した棚卸の操作ログは消さない（取込の上書きでも残し、記録帳に replace を足す）。
// REC-004: 完了した棚卸の操作ログの指紋を、変更の記録（action 'seal'）へ足して記録の封の鎖に入れる。
import { describe, it, expect } from 'vitest'
import { createD1 } from './d1Harness.js'
import { sealSessionAudits, sealCompletedSession, auditSealRow } from '../src/auditSeal.js'
import { auditDigest } from '../../shared/auditDigest.js'
import { handlePastImportCreate, handlePastImportCancel } from '../src/pastImport.js'
import { handleAuditAppend, handleAuditGet } from '../src/storeHandler.js'
import { handleChangeLogGet, logChanges } from '../src/changeLog.js'

const CODE = 'SHOPAA'
const actor = { id: 'owner', name: '山田' }
const T0 = Date.now()   // 操作ログの created_at は今なので、完了もいまにする

function setup() {
  const h = createD1()
  h.seedStore(CODE)
  const session = (id, status, startedAt = '2026-12-07T09:00:00.000Z') => h.sqlite.prepare(
    "INSERT INTO sessions (id, shop_code, started_at, status, item_count, type) VALUES (?, ?, ?, ?, 1, 'stock')").run(id, CODE, startedAt, status)
  const complete = (id, at = '2026-12-07T10:00:00.000Z') => h.sqlite.prepare(
    "INSERT INTO session_completions (shop_code, session_id, fingerprint, type, taken_at, item_count, total_value, completed_at) VALUES (?, ?, 'fp', 'stock', '2026-12-07', 1, 0, ?)").run(CODE, id, at)
  const audit = (sid, n) => handleAuditAppend(h.db, CODE, sid, { entries: Array.from({ length: n }, (_, i) => ({
    id: `${1000 + i}-a${i}`, ingredient: `品目${i}`, action: 'new', delta: i + 1, totalQty: i + 1, unit: '個', enteredBy: '田中', enteredById: 'dev-a', timestamp: 1000 + i,
  })) })
  const auditCount = sid => h.rows('SELECT COUNT(*) AS n FROM session_audit WHERE session_id = ?', sid)[0].n
  const logs = () => h.rows("SELECT target, target_id, action, changes_json FROM change_log ORDER BY seq").map(r => ({ ...r, changes: JSON.parse(r.changes_json) }))
  return { ...h, session, complete, audit, auditCount, logs }
}

describe('操作ログの指紋（REC-004）', () => {
  it('完了の直後に足す。送り直しでは足さず、遅れて届いた行は毎時の処理が次の指紋に入れる。一覧には出さない', async () => {
    const h = setup()
    h.session('s1', 'active'); await h.audit('s1', 3)
    h.sqlite.prepare("UPDATE sessions SET status = 'completed' WHERE id = 's1'").run()
    h.complete('s1', new Date(T0 - 1000).toISOString())

    expect(await sealCompletedSession(h.db, CODE, 's1')).toBe(true)
    expect(await sealCompletedSession(h.db, CODE, 's1')).toBe(false)          // 同じ完了の送り直し
    expect((await sealSessionAudits(h.db)).sealed).toBe(0)                     // 拾い直すものも無い

    const seal = h.logs().find(l => l.action === 'seal')
    expect(seal.target_id).toBe('s1')
    expect(seal.changes.count[1]).toBe(3)
    const rows = h.rows('SELECT * FROM session_audit WHERE session_id = ?', 's1').map(auditSealRow)
    expect(seal.changes.digest[1]).toBe(await auditDigest(rows))
    // 端末が GET /audit から計算しても同じ
    const got = await handleAuditGet(h.db, CODE, 's1')
    const fromApi = got.map(e => ({ id: e.id, item: e.ingredient, action: e.action, delta: e.delta, totalQty: e.totalQty, unit: e.unit, enteredBy: e.enteredBy, enteredById: e.enteredById, at: e.timestamp }))
    expect(await auditDigest(fromApi)).toBe(seal.changes.digest[1])
    expect(got.every(e => typeof e.createdAt === 'string')).toBe(true)

    // 遅れて届いた行（指紋の後）
    h.sqlite.prepare(`INSERT INTO session_audit (id, shop_code, session_id, item_name, action, delta, total_qty, unit, entered_by, entered_by_id, at, created_at)
      VALUES ('9999-z', ?, 's1', 'おそい', 'new', 1, 1, '個', '田中', 'dev-a', 9999, ?)`).run(CODE, new Date(Date.now() + 5000).toISOString())
    expect((await sealSessionAudits(h.db, { nowMs: Date.now() + 10_000 })).sealed).toBe(1)
    const seals = h.logs().filter(l => l.action === 'seal')
    expect(seals.map(x => x.changes.count[1])).toEqual([3, 4])
    expect((await sealSessionAudits(h.db, { nowMs: Date.now() + 20_000 })).sealed).toBe(0)

    const list = await handleChangeLogGet(h.db, CODE, {}, { money: true, admin: true })
    expect(list.changes.some(c => c.action === 'seal')).toBe(false)
    // marks=0 はチェック1つごとの記録だけを除く
    await logChanges(h.db, CODE, { id: 'u', name: '田中' }, ['mark', 'edit'].map(action => ({ target: 'checklist', targetId: 'c1', action, changes: { name: ['a', 'b'] } })))
    const actions = async q => (await handleChangeLogGet(h.db, CODE, { target: 'checklist', ...q }, { money: true, admin: true })).changes.map(c => c.action)
    expect(await actions({})).toEqual(['edit', 'mark'])
    expect(await actions({ marks: '0' })).toEqual(['edit'])
  })

  it('完了から30日より前の棚卸は毎時の処理で見ない', async () => {
    const h = setup()
    h.session('old', 'completed'); await h.audit('old', 1)
    h.complete('old', new Date(T0 - 31 * 86400_000).toISOString())
    expect((await sealSessionAudits(h.db)).sealed).toBe(0)
  })
})

describe('完了した棚卸の操作ログは消さない（REC-003）', () => {
  it('完了・再開中の棚卸の操作ログは消せない。進行中・取込は消せる', async () => {
    const h = setup()
    h.session('done', 'completed'); await h.audit('done', 2)
    h.session('live', 'active'); await h.audit('live', 2)
    expect(() => h.sqlite.prepare("DELETE FROM session_audit WHERE session_id = 'done'").run()).toThrow(/kept/)
    h.sqlite.prepare("UPDATE sessions SET status = 'active', reopened_at = '2026-12-08' WHERE id = 'done'").run()
    expect(() => h.sqlite.prepare("DELETE FROM session_audit WHERE session_id = 'done'").run()).toThrow(/kept/)
    h.sqlite.prepare("DELETE FROM session_audit WHERE session_id = 'live'").run()
    expect(h.auditCount('live')).toBe(0)
  })

  it('取込で上書きしても、上書きされた棚卸の操作ログは残り、記録帳に上書きと取り消しが残る', async () => {
    const h = setup()
    h.session('normal-1', 'completed', '2026-07-01T09:00:00.000Z'); await h.audit('normal-1', 2)
    const r = await handlePastImportCreate(h.db, CODE, 'imp_test001', {
      date: '2026-07-01', items: [{ item: 'トマト', qty: 3, unit: '個', unitPrice: 100 }], replaceSessionIds: ['normal-1'],
    }, { actor })
    expect(r.replaced).toBe(1)
    expect(h.rows("SELECT id FROM sessions WHERE id = 'normal-1'")).toEqual([])
    expect(h.auditCount('normal-1')).toBe(2)
    const rep = h.logs().find(l => l.action === 'replace')
    expect(rep.target_id).toBe('normal-1')
    expect(rep.changes._by).toBe(r.sessionId)

    const c = await handlePastImportCancel(h.db, CODE, 'imp_test001', { actor })
    expect(c.removed).toBe(1)
    expect(h.logs().filter(l => l.target === 'import' && l.action === 'cancel')).toHaveLength(1)
    // 2回目（消すものが無い）は記録を足さない
    await handlePastImportCancel(h.db, CODE, 'imp_test001', { actor })
    expect(h.logs().filter(l => l.target === 'import')).toHaveLength(1)
    // 上書きで行が消えた棚卸の操作ログも消せない
    expect(() => h.sqlite.prepare("DELETE FROM session_audit WHERE session_id = 'normal-1'").run()).toThrow(/kept/)
  })
})
