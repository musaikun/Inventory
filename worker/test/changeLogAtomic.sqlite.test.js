// 変更の記録は本体と同じ batch（DATA-001・AUDIT-001）。全マイグレーションを当てた SQLite で、
// batch を1トランザクションとして（D1 と同じく途中で失敗したら全部戻す）確かめる。
import { beforeEach, describe, expect, it } from 'vitest'
import { DatabaseSync } from 'node:sqlite'
import { readdirSync, readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'
import { handleTaskUpsert } from '../src/storeHandler.js'
import { taskChange, logStatements, batchWithLog } from '../src/changeLog.js'

const migrationsDir = fileURLToPath(new URL('../migrations/', import.meta.url))
let sqlite, db
function makeDb() {
  sqlite = new DatabaseSync(':memory:')
  for (const f of readdirSync(migrationsDir).filter(n => n.endsWith('.sql')).sort()) sqlite.exec(readFileSync(join(migrationsDir, f), 'utf8'))
  const prepare = sql => {
    let v = []
    const st = {
      sql,
      bind(...a) { v = a; return st },
      async first() { return sqlite.prepare(sql).get(...v) ?? null },
      async all() { return { results: sqlite.prepare(sql).all(...v) } },
      async run() { const r = sqlite.prepare(sql).run(...v); return { success: true, meta: { changes: Number(r.changes) } } },
    }
    return st
  }
  return {
    prepare,
    async batch(list) {
      sqlite.exec('BEGIN')
      try { const out = []; for (const s of list) out.push(await s.run()); sqlite.exec('COMMIT'); return out } catch (e) { sqlite.exec('ROLLBACK'); throw e }
    },
  }
}
const logs = () => sqlite.prepare('SELECT target, target_id, action, changes_json FROM change_log ORDER BY seq').all()
const who = { id: 'owner', name: 'オーナー' }
const logFor = prev => (t, guard) => {
  const ch = taskChange(prev, t)
  return ch ? logStatements(db, 'S1', who, [{ target: 'task', targetId: t.id, ...ch }], undefined, guard) : []
}

beforeEach(() => {
  db = makeDb()
  sqlite.prepare("INSERT INTO stores (shop_code, created_at, updated_at) VALUES ('S1', '2026-12-03', '2026-12-03')").run()
})

describe('業務の保存と記録は一緒', () => {
  it('保存できたら記録も1行', async () => {
    const t = { id: 't_a1', date: '2026-12-03', text: 'ゴミ出し', assign: 'anyone', updatedAt: '2026-12-03T01:00:00.000Z' }
    await handleTaskUpsert(db, 'S1', t, null, { logFor: logFor(null) })
    expect(logs().map(r => [r.target_id, r.action])).toEqual([['t_a1', 'create']])
  })
  it('古い保存（書かれなかった）には記録を足さない', async () => {
    const t = { id: 't_a2', date: '2026-12-03', text: 'ゴミ出し', assign: 'anyone', updatedAt: '2026-12-03T02:00:00.000Z' }
    await handleTaskUpsert(db, 'S1', t, null, { logFor: logFor(null) })
    const r = await handleTaskUpsert(db, 'S1', { ...t, text: '古い', updatedAt: '2026-12-03T01:00:00.000Z' }, null, { logFor: logFor(t) })
    expect(r.stale).toBe(true)
    expect(logs().length).toBe(1)
  })
  it('記録が書けなければ本体も書かない（片方だけにならない）', async () => {
    const bad = (t, guard) => [db.prepare('INSERT INTO change_log (shop_code) VALUES (?)').bind('S1')]   // NOT NULL 違反
    const t = { id: 't_a3', date: '2026-12-03', text: 'ゴミ出し', assign: 'anyone', updatedAt: '2026-12-03T01:00:00.000Z' }
    await expect(handleTaskUpsert(db, 'S1', t, null, { logFor: bad })).rejects.toThrow()
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM tasks WHERE id = 't_a3'").get().n).toBe(0)
  })
  it('記録の表が無い（マイグレーション前）ときは本体だけ書く', async () => {
    sqlite.exec('DROP TABLE change_log')
    const w = db.prepare("INSERT INTO tasks (id, shop_code, task_date, body, created_at, updated_at) VALUES ('t_a4', 'S1', '2026-12-03', 'x', 'a', 'a')")
    await batchWithLog(db, w, logStatements(db, 'S1', who, [{ target: 'task', targetId: 't_a4', action: 'create', changes: {} }]))
    expect(sqlite.prepare("SELECT COUNT(*) AS n FROM tasks WHERE id = 't_a4'").get().n).toBe(1)
  })
})
