// 記録を書き出す（RET-001・復元）。サーバーの表から期間で読み、続きは next で読む。見せ方は画面と同じ
import { describe, it, expect } from 'vitest'
import { createD1 } from './d1Harness.js'
import { handleExportGet, jstDayStartIso, EXPORT_PAGE } from '../src/exportHandler.js'

function setup() {
  const h = createD1()
  const run = (sql, ...a) => h.sqlite.prepare(sql).run(...a)
  run("INSERT INTO stores (shop_code, created_at, updated_at) VALUES ('S1', '2026-12-03', '2026-12-03')")
  return { ...h, run }
}
const task = (run, id, date, extra = {}) => run(
  `INSERT INTO tasks (id, shop_code, task_date, body, created_by, created_at, updated_at, done_at, done_by, deleted_at, visibility)
   VALUES (?, 'S1', ?, ?, '山田', '2026-12-01T00:00:00Z', '2026-12-01T00:00:00Z', ?, ?, ?, ?)`,
  id, date, extra.body ?? `やること${id}`, extra.doneAt ?? null, extra.doneBy ?? null, extra.deletedAt ?? null, extra.visibility ?? null)
const admin = { money: true, admin: true }
const staff = { money: false, admin: false }

describe('書き出し: やること', () => {
  it('期間で絞り、消したもの・済んだものも出す。経過も付く。管理者だけのものは管理者だけ', async () => {
    const { db, run } = setup()
    task(run, 't1', '2026-11-30')
    task(run, 't2', '2026-12-01', { doneAt: '2026-12-01T03:00:00Z', doneBy: '佐藤' })
    task(run, 't3', '2026-12-02', { deletedAt: '2026-12-02T01:00:00Z' })
    task(run, 't4', '2026-12-02', { visibility: 'admins' })
    task(run, 't5', '2026-12-04')
    run("INSERT INTO task_notes (id, shop_code, task_id, body, by_name, created_at) VALUES ('n1', 'S1', 't2', '業者に電話した', '佐藤', '2026-12-01T02:00:00Z')")
    const a = await handleExportGet(db, 'S1', { kind: 'tasks', from: '2026-12-01', to: '2026-12-03' }, admin)
    expect(a.rows.map(r => r.id)).toEqual(['t2', 't3', 't4'])
    expect(a.rows[0]).toMatchObject({ doneBy: '佐藤', notes: [{ body: '業者に電話した', by: '佐藤' }] })
    expect(a.rows[1].deletedAt).toBe('2026-12-02T01:00:00Z')
    expect(a.next).toBeNull()
    const s = await handleExportGet(db, 'S1', { kind: 'tasks', from: '2026-12-01', to: '2026-12-03' }, staff)
    expect(s.rows.map(r => r.id)).toEqual(['t2', 't3'])
  })

  it('多いときは続き（next）で全部読める。同じ日が続いても漏れも重なりも無い', async () => {
    const { db, run } = setup()
    const n = EXPORT_PAGE + 5
    for (let i = 0; i < n; i++) task(run, `t${String(i).padStart(5, '0')}`, '2026-12-01')
    const seen = []
    let next = ''
    for (let guard = 0; guard < 5; guard++) {
      const r = await handleExportGet(db, 'S1', { kind: 'tasks', next }, admin)
      seen.push(...r.rows.map(x => x.id))
      if (!r.next) break
      next = r.next
    }
    expect(seen.length).toBe(n)
    expect(new Set(seen).size).toBe(n)
  })

  it('種類が違えば 400', async () => {
    const { db } = setup()
    expect((await handleExportGet(db, 'S1', { kind: 'x' }, admin))._status).toBe(400)
  })
})

describe('書き出し: チェック表の記録', () => {
  it('項目ごとに、済み・飛ばし（理由）・未・した人・時刻。表の名前も付く', async () => {
    const { db, run } = setup()
    run(`INSERT INTO checklists (id, shop_code, name, items_json, start_date, created_at, updated_at)
         VALUES ('c1', 'S1', '冷蔵庫の温度', '[]', '2026-12-01', '2026-12-01', '2026-12-01')`)
    run(`INSERT INTO checklist_runs (shop_code, checklist_id, run_date, run_slot, items_json, marks_json, updated_at)
         VALUES ('S1', 'c1', '2026-12-01', '10:00', ?, ?, '2026-12-01')`,
    JSON.stringify([{ id: 'a', text: '5℃以下' }, { id: 'b', text: '扉の閉まり' }, { id: 'c', text: '霜' }]),
    JSON.stringify({ a: { s: 'done', by: '山田', at: '2026-12-01T01:00:00Z' }, b: { s: 'skip', by: '山田', at: '2026-12-01T01:01:00Z', reason: '故障中' } }))
    const r = await handleExportGet(db, 'S1', { kind: 'checklists', from: '2026-12-01', to: '2026-12-01' }, admin)
    expect(r.rows).toHaveLength(1)
    expect(r.rows[0]).toMatchObject({ name: '冷蔵庫の温度', date: '2026-12-01', slot: '10:00' })
    expect(r.rows[0].lines).toEqual([
      { text: '5℃以下', state: 'done', by: '山田', at: '2026-12-01T01:00:00Z', reason: '' },
      { text: '扉の閉まり', state: 'skip', by: '山田', at: '2026-12-01T01:01:00Z', reason: '故障中' },
      { text: '霜', state: '', by: '', at: '', reason: '' },
    ])
  })
})

describe('書き出し: 変更の記録', () => {
  it('日本時間の日付で絞る。古い順。金額を見られない人には単価の前後を出さない・スタッフの記録は管理者だけ', async () => {
    const { db, run } = setup()
    const log = (at, target, changes) => run(`INSERT INTO change_log (shop_code, at, actor_name, target, target_id, action, changes_json)
      VALUES ('S1', ?, '山田', ?, 'x', 'edit', ?)`, at, target, JSON.stringify(changes))
    log('2026-11-30T14:59:59.000Z', 'config', { units: ['個', '袋'] })          // JST 11/30 23:59
    log('2026-11-30T15:00:00.000Z', 'config', { prices: [100, 120], units: ['個', 'kg'] })   // JST 12/1 0:00
    log('2026-12-01T10:00:00.000Z', 'staff', { role: ['arbeit', 'shain'] })
    log('2026-12-01T15:00:00.000Z', 'config', { units: ['g', 'kg'] })          // JST 12/2
    const a = await handleExportGet(db, 'S1', { kind: 'changes', from: '2026-12-01', to: '2026-12-01' }, admin)
    expect(a.rows.map(r => r.target)).toEqual(['config', 'staff'])
    expect(a.rows[0].changes.prices).toEqual([100, 120])
    const s = await handleExportGet(db, 'S1', { kind: 'changes', from: '2026-12-01', to: '2026-12-01' }, staff)
    expect(s.rows.map(r => r.target)).toEqual(['config'])
    expect(s.rows[0].changes).toEqual({ units: ['個', 'kg'] })
  })

  it('JST の日の始まり', () => {
    expect(jstDayStartIso('2026-12-01')).toBe('2026-11-30T15:00:00.000Z')
    expect(jstDayStartIso('2026-12-31', 1)).toBe('2026-12-31T15:00:00.000Z')
  })
})
