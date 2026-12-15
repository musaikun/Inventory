// 毎時の定期処理が、店をまたぐ大きな表を丸ごと読まないこと（スケーラビリティ点検 data-model-design.md §5.3・migration 0045）。
// 実際に関数を動かして出た SQL の実行計画を見る。全店のやること・出勤の記録が増えても、毎時の読みが増えないように。
import { describe, it, expect } from 'vitest'
import { createD1 } from './d1Harness.js'
import { remindStaleProgress, remindJoinTasks } from '../src/pushHandler.js'
import { cleanupStaffRecords } from '../src/staffHandler.js'

const BIG = ['tasks', 'work_sessions']

function recorder() {
  const h = createD1()
  const seen = []
  const prepare = h.db.prepare.bind(h.db)
  h.db.prepare = sql => { seen.push(sql); return prepare(sql) }
  const plan = sql => h.sqlite.prepare('EXPLAIN QUERY PLAN ' + sql).all(...Array((sql.match(/\?/g) ?? []).length).fill('x')).map(r => r.detail)
  return { h, seen, plan }
}

describe('毎時の定期処理は大きな表を丸ごと読まない', () => {
  it('進み具合の催促・参加申請の催促・出勤の記録の掃除', async () => {
    const { h, seen, plan } = recorder()
    await remindStaleProgress({ DB: h.db })
    await remindJoinTasks({ DB: h.db })
    await cleanupStaffRecords(h.db)
    const touched = seen.filter(sql => BIG.some(t => new RegExp(`\\b(FROM|UPDATE)\\s+${t}\\b`, 'i').test(sql)))
    expect(touched.length).toBeGreaterThanOrEqual(3)
    for (const sql of touched) {
      const p = plan(sql).join(' | ')
      for (const t of BIG) expect(p, sql).not.toMatch(new RegExp(`SCAN ${t}(?! USING)`))
      for (const t of BIG) expect(p, sql).not.toMatch(new RegExp(`SCAN ${t} USING`))
    }
  })
})
