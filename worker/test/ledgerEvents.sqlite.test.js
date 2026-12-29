// 記録帳へ足す出来事（REC-001 段2）。入出庫とチェック表の✓が、本体と同じ batch で変更の記録に残る
import { describe, it, expect } from 'vitest'
import { createD1 } from './d1Harness.js'
import { handleMovementCreate, handleMovementDelete, handleOrderCreate, handleOrderDelete } from '../src/storeHandler.js'
import { handleChecklistMark } from '../src/checklistHandler.js'

function setup() {
  const h = createD1()
  h.sqlite.prepare("INSERT INTO stores (shop_code, created_at, updated_at) VALUES ('S1', '2026-12-03', '2026-12-03')").run()
  const logs = () => h.sqlite.prepare('SELECT target, target_id, action, changes_json FROM change_log ORDER BY seq').all()
    .map(r => ({ ...r, changes: JSON.parse(r.changes_json) }))
  return { ...h, logs }
}
const actor = { id: 'owner', name: '山田' }
const move = (o = {}) => ({ id: 'mv_1', date: '2026-12-03', type: 'in', lines: [{ item: 'トマト', qty: 3, unit: '箱' }], ...o })

describe('入出庫', () => {
  it('記録・送り直し（足さない）・直す・取り消す・戻す・消す が、中身の指紋と共に残る', async () => {
    const { db, logs } = setup()
    expect((await handleMovementCreate(db, 'S1', move(), { actor })).ok).toBe(true)
    await handleMovementCreate(db, 'S1', move(), { actor })
    await handleMovementCreate(db, 'S1', move({ lines: [{ item: 'トマト', qty: 4, unit: '箱' }] }), { actor })
    await handleMovementCreate(db, 'S1', move({ lines: [{ item: 'トマト', qty: 4, unit: '箱' }], deletedAt: 'x' }), { actor })
    await handleMovementCreate(db, 'S1', move({ lines: [{ item: 'トマト', qty: 4, unit: '箱' }] }), { actor })
    expect((await handleMovementDelete(db, 'S1', 'mv_1', { actor })).ok).toBe(true)
    const l = logs()
    expect(l.map(x => x.action)).toEqual(['create', 'edit', 'delete', 'restore', 'purge'])
    expect(l.every(x => x.target === 'movement' && x.target_id === 'mv_1')).toBe(true)
    expect(l[0].changes.digest[1]).toMatch(/^[0-9a-f]{64}$/)
    expect(l[1].changes.digest[0]).toBe(l[0].changes.digest[1])
    expect(l[1].changes.digest[1]).not.toBe(l[0].changes.digest[1])
    expect(l[4].changes.digest).toEqual([l[1].changes.digest[1], null])
  })

  it('actor が無い呼び方（古い経路）は記録を足さない', async () => {
    const { db, logs } = setup()
    await handleMovementCreate(db, 'S1', move())
    expect(logs()).toEqual([])
  })
})

describe('発注', () => {
  it('保存（入力中から何度も走る）は足さず、消したときだけ日付と明細の数を残す', async () => {
    const { db, logs } = setup()
    const r = await handleOrderCreate(db, 'S1', { id: 'od_1', date: '2026-12-03', lines: [{ item: 'トマト', qty: 2, unit: '箱' }, { item: '玉ねぎ', qty: 1, unit: '袋' }] })
    expect(r.ok).toBe(true)
    expect(logs()).toEqual([])
    expect((await handleOrderDelete(db, 'S1', r.id, { actor })).ok).toBe(true)
    const l = logs()
    expect(l.map(x => [x.target, x.action])).toEqual([['order', 'purge']])
    expect(l[0].changes).toEqual({ date: ['2026-12-03', null], lines: [2, null] })
  })
})

describe('チェック表の✓', () => {
  it('✓・飛ばし（理由）・外した が、項目・日・回と共に残る。同じ印の送り直しは足さない', async () => {
    const { db, sqlite, logs } = setup()
    sqlite.prepare(`INSERT INTO checklists (id, shop_code, name, items_json, start_date, created_at, updated_at)
      VALUES ('c1', 'S1', '冷蔵庫', '[{"id":"a","text":"5℃以下"}]', '2026-12-01', '2026-12-01', '2026-12-01')`).run()
    const who = { id: 'owner', name: '山田' }
    const opt = { admin: true, nowIso: '2026-12-03T01:00:00.000Z' }
    await handleChecklistMark(db, { code: 'S1', id: 'c1', date: '2026-12-03' }, { itemId: 'a', state: 'done', slot: '10:00' }, who, opt)
    await handleChecklistMark(db, { code: 'S1', id: 'c1', date: '2026-12-03' }, { itemId: 'a', state: 'done', slot: '10:00' }, who, opt)
    await handleChecklistMark(db, { code: 'S1', id: 'c1', date: '2026-12-03' }, { itemId: 'a', state: 'skip', reason: '故障', slot: '10:00' }, who, { ...opt, nowIso: '2026-12-03T01:01:00.000Z' })
    await handleChecklistMark(db, { code: 'S1', id: 'c1', date: '2026-12-03' }, { itemId: 'a', state: null, slot: '10:00' }, who, { ...opt, nowIso: '2026-12-03T01:02:00.000Z' })
    const l = logs()
    expect(l.map(x => x.changes.mark)).toEqual([[null, 'done'], ['done', 'skip'], ['skip', null]])
    expect(l[1].changes.reason).toEqual([null, '故障'])
    expect(l[0].changes).toMatchObject({ _name: '冷蔵庫', _item: '5℃以下', _date: '2026-12-03', _slot: '10:00' })
  })
})
