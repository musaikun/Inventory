/**
 * チェック表の項目の ID は端末が決める（[\w-]+）ので、constructor・__proto__ のような Object の項目の名前も来うる。
 * その項目にも✓が残り、付いていない✓を外す（送り直し）のが断られないこと（BUG-007）。実SQLite（全migration適用）で動かす。
 */
import { describe, it, expect } from 'vitest'
import { createD1 } from './d1Harness.js'
import { handleChecklistMark } from '../src/checklistHandler.js'

const CODE = 'SHOPAA'
const IDS = ['constructor', '__proto__', 'toString', 'hasOwnProperty', 'a-1']
const DATE = '2026-12-03'
const opt = { admin: false, nowIso: '2026-12-03T01:00:00.000Z' }
const who = { id: 'st_1', name: '佐藤' }

function setup() {
  const h = createD1(); h.seedStore(CODE)
  const items = JSON.stringify(IDS.map(id => ({ id, text: `項目${id}` })))
  h.sqlite.prepare(`INSERT INTO checklists (id, shop_code, name, items_json, start_date, created_at, updated_at)
    VALUES ('c1', ?, '開店前', ?, '2026-12-01', '2026-12-01', '2026-12-01')`).run(CODE, items)
  const marks = () => JSON.parse(h.sqlite.prepare("SELECT marks_json FROM checklist_runs WHERE checklist_id = 'c1'").get()?.marks_json ?? '{}')
  return { ...h, marks }
}

describe('項目の ID が Object の名前でも✓を残す（BUG-007）', () => {
  it('どの項目の✓も保存した印に残る', async () => {
    const { db, marks } = setup()
    for (const id of IDS) {
      const r = await handleChecklistMark(db, { code: CODE, id: 'c1', date: DATE }, { itemId: id, state: 'done' }, who, opt)
      expect([id, r.ok]).toEqual([id, true])
    }
    const m = marks()
    expect(Object.keys(m).sort()).toEqual([...IDS].sort())
    for (const id of IDS) expect([id, m[id].s, m[id].byId]).toEqual([id, 'done', 'st_1'])
  })

  it('付いていない✓を外すのは、何もせず ok（付けた人でなくても断らない）', async () => {
    const { db, marks } = setup()
    for (const id of IDS) {
      const r = await handleChecklistMark(db, { code: CODE, id: 'c1', date: DATE }, { itemId: id, state: null }, who, opt)
      expect([id, r.ok, r._status]).toEqual([id, true, undefined])
    }
    expect(marks()).toEqual({})
  })
})
