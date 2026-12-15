// 変更の記録（AUDIT-001・User 2026-12-03「変更履歴は確り残す」）
import { describe, it, expect } from 'vitest'
import { taskChange, withUndoReason, configChanges, checklistChange, logChanges } from './changeLog.js'

const t = (o = {}) => ({ id: 't1', text: 'ゴミ出し', date: '2026-12-03', assign: 'anyone', doneAt: null, deletedAt: null, steps: [], ...o })

describe('業務', () => {
  it('作る・直す・済み・取り消し・消す・戻す', () => {
    expect(taskChange(null, t()).action).toBe('create')
    const e = taskChange(t(), t({ text: '燃えるゴミ出し', date: '2026-12-04' }))
    expect(e).toEqual({ action: 'edit', changes: { text: ['ゴミ出し', '燃えるゴミ出し'], date: ['2026-12-03', '2026-12-04'], _name: '燃えるゴミ出し' } })
    expect(taskChange(t(), t({ doneAt: 'x' })).action).toBe('done')
    expect(taskChange(t({ doneAt: 'x' }), t()).action).toBe('undo')
    expect(taskChange(t(), t({ deletedAt: 'x' })).action).toBe('delete')
    expect(taskChange(t({ deletedAt: 'x' }), t()).action).toBe('restore')
  })
  it('済みの取り消しには理由を添えられる（任意・User 2026-12-07）', () => {
    const u = taskChange(t({ doneAt: 'x' }), t())
    expect(withUndoReason(u, '押し間違い').changes.reason).toEqual([null, '押し間違い'])
    expect(withUndoReason(u, '').changes.reason).toBeUndefined()
    expect(withUndoReason(taskChange(t(), t({ doneAt: 'x' })), '理由').changes.reason, '取り消しのときだけ').toBeUndefined()
    expect(withUndoReason(null, '理由')).toBeNull()
  })
  it('変わっていなければ残さない。手順は文で前後', () => {
    expect(taskChange(t(), t())).toBeNull()
    const s = taskChange(t({ steps: [{ text: '袋', done: false }] }), t({ steps: [{ text: '袋', done: true }] }))
    expect(s.changes.steps).toEqual(['・袋', '✓袋'])
  })
})

describe('設定', () => {
  const base = { order: ['トマト', 'なす'], units: { トマト: '個', なす: '本' }, prices: { トマト: 100 }, itemIds: { トマト: 'i_1', なす: 'i_2' } }
  it('品目ごとに1行。ID があれば ID で引ける', () => {
    const rows = configChanges(base, { ...base, prices: { トマト: 120 }, reorderPoints: { なす: 3 } })
    expect(rows).toEqual([
      { targetId: 'i_1', action: 'edit', changes: { name: ['トマト', 'トマト'], prices: [100, 120] } },
      { targetId: 'i_2', action: 'edit', changes: { name: ['なす', 'なす'], reorderPoints: [null, 3] } },
    ])
  })
  it('品目を足す・消す', () => {
    const rows = configChanges(base, { ...base, order: ['トマト', 'ピーマン'], units: { トマト: '個', ピーマン: '袋' } })
    expect(rows.find(r => r.targetId === 'ピーマン')).toMatchObject({ action: 'create', changes: { name: [null, 'ピーマン'], units: [null, '袋'] } })
    expect(rows.find(r => r.targetId === 'i_2')).toMatchObject({ action: 'delete', changes: { name: ['なす', null] } })
  })
  it('取込などで多くの品目に触れたら、まとめて1行', () => {
    const order = Array.from({ length: 250 }, (_, i) => `品${i}`)
    const rows = configChanges({}, { order })
    expect(rows[0]).toMatchObject({ targetId: '*', action: 'bulk', changes: { items: [null, 250], created: [null, 250] } })
  })
  it('品目に付かない設定は1行', () => {
    const rows = configChanges(base, { ...base, axisNames: ['保管場所'] })
    expect(rows).toEqual([{ targetId: '*', action: 'edit', changes: { axisNames: [null, ['保管場所']] } }])
  })
})

describe('チェック表', () => {
  const row = { name: '開店前', items_json: '[{"id":"a","text":"鍵"}]', paused: 0, deleted_at: null }
  it('項目・お休みの前後', () => {
    expect(checklistChange(null, row).action).toBe('create')
    expect(checklistChange(row, { ...row, paused: 1, items_json: '[{"id":"a","text":"鍵"},{"id":"b","text":"窓"}]' }).changes)
      .toEqual({ items: ['鍵', '鍵 / 窓'], paused: [false, true], _name: '開店前' })
    expect(checklistChange(row, { ...row })).toBeNull()
  })
})

describe('書く', () => {
  it('時刻はサーバー。多い行は分けて1回の batch', async () => {
    const stmts = []
    const db = { prepare: sql => ({ bind: (...b) => { stmts.push({ sql, b }); return {} } }), batch: async s => s }
    const rows = Array.from({ length: 13 }, (_, i) => ({ target: 'config', targetId: `i_${i}`, action: 'edit', changes: {} }))
    expect(await logChanges(db, 'S1', { id: 'owner', name: 'オーナー' }, rows, '2026-12-03T00:00:00.000Z')).toBe(13)
    expect(stmts.length).toBe(2)
    expect(stmts[0].b.slice(0, 4)).toEqual(['S1', '2026-12-03T00:00:00.000Z', 'owner', 'オーナー'])
  })
})
