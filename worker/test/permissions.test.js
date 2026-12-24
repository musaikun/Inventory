// 権限のまとまりの読み替え（shared/permissions・D-032）。保存の形（staff.grants_json）は D1 から読んだ JSON なので、
// 新しい形 { v: 2, groups } でない値はどれも以前の形として役割から読み替える（TS-001 段階1 で型を付ける前の動きを留める）
import { describe, it, expect } from 'vitest'
import { groupsOf, can, normalizeGroups } from '../../shared/permissions.js'

describe('permissions の保存の形', () => {
  it('新しい形でない値は以前の形として読む（アルバイトは在庫管理だけ・社員は全部）', () => {
    for (const g of [null, undefined, '', 'x', 0, 5, true, {}, { v: 1, groups: ['data'] }, { v: '2', groups: ['data'] }]) {
      expect(groupsOf('arbeit', g)).toEqual(['inventory'])
      expect(groupsOf('shain', g)).toEqual(['inventory', 'tasks', 'data', 'report'])
    }
  })
  it('新しい形は groups だけを見る（配列でなければ何も無い・知らないまとまりは捨てる）', () => {
    expect(groupsOf('arbeit', { v: 2, groups: 'data' })).toEqual([])
    expect(groupsOf('arbeit', { v: 2 })).toEqual([])
    expect(groupsOf('shain', { v: 2, groups: ['report', 'x', 'data'] })).toEqual(['data', 'report'])
  })
  it('オーナーと管理者は形によらず全部・知らない役割は何もできない', () => {
    expect(groupsOf('owner', null)).toEqual(['inventory', 'tasks', 'data', 'report', 'taskEdit'])
    expect(can('admin', { v: 2, groups: [] }, 'staff')).toBe(true)
    expect(can('admin', null, 'nope')).toBe(false)
    expect(can('guest', { v: 2, groups: ['inventory'] }, 'count')).toBe(false)
    expect(can('arbeit', 'x', 'task.complete')).toBe(true)
  })
  it('保存する形は知らないまとまりを捨てる', () => {
    expect(normalizeGroups(['report', 'x', 'inventory'])).toEqual({ v: 2, groups: ['inventory', 'report'] })
    expect(normalizeGroups('inventory')).toEqual({ v: 2, groups: [] })
  })
})
