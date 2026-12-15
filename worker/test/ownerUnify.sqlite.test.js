// オーナーを1人にまとめるときの「全員」の印の読み方（TS-001 で型を付ける前の動き）— 実SQLite
import { describe, it, expect } from 'vitest'
import { createD1 } from './d1Harness.js'
import { ensureOwnerUnified, setOwnerName } from '../src/ownerHandler.js'

const SHOP = 'ABCDEF'

function setup(doneList) {
  const h = createD1()
  h.seedStore(SHOP)
  const q = (sql, ...a) => h.sqlite.prepare(sql).run(...a)
  q(`INSERT INTO staff (id, shop_code, name, role, status, created_at, updated_at) VALUES ('st1', ?, '佐藤', 'staff', 'active', '2026-12-01', '2026-12-01')`, SHOP)
  q(`INSERT INTO tasks (id, shop_code, task_date, body, created_by, created_by_id, created_at, updated_at, assign_mode, done_list_json)
     VALUES ('t1', ?, '2026-12-01', 'やること', 'A', 'dev1', '2026-12-01', '2026-12-01', 'all', ?)`, SHOP, doneList)
  return h
}
const doneList = (h) => JSON.parse(h.sqlite.prepare("SELECT done_list_json FROM tasks WHERE id = 't1'").get().done_list_json)

describe('オーナーの印をまとめる', () => {
  it('端末ごとの印を1つの owner にまとめ、形の崩れた印は落とす。スタッフの印は残す', async () => {
    const h = setup(JSON.stringify([null, 'x', 5, { id: 5 }, { id: 'dev1', name: 'A', at: 1 }, { id: 'dev2', name: 'A2', at: 2 }, { id: 'st1', name: '佐藤', at: 3 }]))
    expect(await ensureOwnerUnified(h.db, SHOP, '店長')).toBe('店長')
    expect(doneList(h)).toEqual([{ id: 'owner', name: '店長', at: 1 }, { id: 'st1', name: '佐藤', at: 3 }])
  })
  it('名前を変えると owner の印の名前もそろう', async () => {
    const h = setup(JSON.stringify([{ id: 'owner', name: '旧', at: 1 }, 'junk']))
    await ensureOwnerUnified(h.db, SHOP, '旧')
    expect(await setOwnerName(h.db, SHOP, ' 新しい名前 ')).toEqual({ ok: true, name: '新しい名前' })
    expect(doneList(h)).toEqual([{ id: 'owner', name: '新しい名前', at: 1 }])
  })
  it('読めない JSON の印は触らない', async () => {
    const h = setup('{oops')
    await ensureOwnerUnified(h.db, SHOP, '')
    expect(h.sqlite.prepare("SELECT done_list_json FROM tasks WHERE id = 't1'").get().done_list_json).toBe('{oops')
  })
})
