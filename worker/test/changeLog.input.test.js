// 変更の記録が崩れた入力をどう読むかの固定（TS へ移す前の JS の動きに合わせる。TS-001）
import { describe, it, expect } from 'vitest'
import { taskChange, configChanges, checklistChange, logStatements, handleChangeLogGet } from '../src/changeLog.js'

describe('業務の手順・値', () => {
  it('手順の崩れた行は空の文として数える。配列でなければ手順なし', () => {
    const prev = { text: 'a', steps: [null, 'x', { text: ' t ', done: 1 }] }
    const next = { text: 'a', steps: 'nope' }
    expect(taskChange(prev, next)).toEqual({ action: 'edit', changes: { steps: ['・ / ・ / ✓t', null], _name: 'a' } })
  })
  it('長い値は切り、物の値は短ければそのまま', () => {
    const long = 'x'.repeat(310)
    expect(taskChange({ text: 'a' }, { text: long }).changes.text[1]).toBe('x'.repeat(300) + '…')
    expect(taskChange({ text: 'a', assign: null }, { text: 'a', assign: { id: 1 } }).changes.assign).toEqual([null, { id: 1 }])
    expect(taskChange(null, null)).toBeNull()
  })
})

describe('設定の前後', () => {
  it('前・後が物でなくても落ちない', () => {
    expect(configChanges(null, { units: { a: '個' } })).toEqual([{ targetId: 'a', action: 'edit', changes: { name: ['a', 'a'], units: [null, '個'] } }])
    expect(configChanges('x', { order: ['a'] })).toEqual([{ targetId: 'a', action: 'create', changes: { name: [null, 'a'] } }])
  })
  it('前の表が表でなければ、後の表と比べる', () => {
    expect(configChanges({ prices: 'bad' }, { prices: { a: 100 } })).toEqual([{ targetId: 'a', action: 'edit', changes: { name: ['a', 'a'], prices: [null, 100] } }])
  })
  it('品目の ID は前と後の itemIds から引く（文字の itemIds は1字ずつの鍵）', () => {
    expect(configChanges({ itemIds: { a: 'it_1' } }, { itemIds: 'xy', units: { a: '個', 0: '袋' } }).map(r => r.targetId).sort()).toEqual(['it_1', 'x'])
  })
  it('品目名が __proto__ でも、その品目の ID を引く', () => {
    const prev = JSON.parse('{"order":[],"itemIds":{"__proto__":"it_p"}}')
    const next = JSON.parse('{"order":["__proto__"],"itemIds":{"__proto__":"it_p"}}')
    expect(configChanges(prev, next).map(r => r.targetId)).toEqual(['it_p'])
  })
  it('並びの名前が文字でなくても、そのまま名前として持つ', () => {
    const rows = configChanges({ order: [] }, { order: [5] })
    expect(rows).toEqual([{ targetId: 5, action: 'create', changes: { name: [null, 5] } }])
  })
})

describe('チェック表の前後', () => {
  it('項目の JSON が読めない・配列でなければ空の文', () => {
    const base = { name: 'n', items_json: '[{"text":"a"}]', repeat_mode: 'none', paused: 0 }
    expect(checklistChange(base, { ...base, items_json: '{"a":1}' }).changes.items).toEqual(['a', null])
    expect(checklistChange(base, { ...base, items_json: '{oops' }).changes.items).toEqual(['a', null])
    expect(checklistChange({ ...base, items_json: '[null, 3, {"name":"b"}]' }, base).changes.items).toEqual([' / 3 / b', 'a'])
    expect(checklistChange(base, { ...base, paused: 1 }).changes.paused).toEqual([false, true])
  })
})

describe('記録の文', () => {
  const fakeDb = () => ({ prepare: sql => ({ sql, bind: (...binds) => ({ sql, binds }) }) })
  it('欠けた行は書かない。名前は40字、ID は120字まで', () => {
    const rows = [null, { target: 't' }, { target: 't', targetId: 0, action: 'a' }, { target: 't', targetId: 'x'.repeat(130), action: 'a' }]
    const st = logStatements(fakeDb(), 'S', { id: 'u', name: 'n'.repeat(50) }, rows, { nowIso: 'NOW' })
    expect(st).toHaveLength(1)
    expect(st[0].binds).toEqual(['S', 'NOW', 'u', 'n'.repeat(40), 't', 'x'.repeat(120), 'a', '{}'])
    expect(logStatements(fakeDb(), 'S', null, null)).toEqual([])
  })
})

describe('記録を読む', () => {
  const dbWith = (rows) => ({ prepare: () => ({ bind: () => ({ all: async () => ({ results: rows }) }) }) })
  it('読めない changes は空・金額を見られない人には単価だけの行を出さない', async () => {
    const rows = [
      { seq: 3, at: 't', target: 'config', target_id: 'a', action: 'edit', changes_json: '{"prices":[1,2],"name":["a","a"]}' },
      { seq: 2, at: 't', target: 'config', target_id: 'b', action: 'edit', changes_json: '{"prices":[1,2],"units":[null,"個"]}' },
      { seq: 1, at: 't', target: 'task', target_id: 'c', action: 'edit', changes_json: '{oops' },
      { seq: 0, at: 't', target: 'config', target_id: 'd', action: 'edit', changes_json: '"str"' },
    ]
    const r = await handleChangeLogGet(dbWith(rows), 'S', {}, { money: false, admin: true })
    expect(r.changes.map(x => [x.seq, x.changes])).toEqual([[2, { units: [null, '個'] }], [1, {}], [0, 'str']])
  })
})
