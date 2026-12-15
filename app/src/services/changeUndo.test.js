// @vitest-environment node
// ↑ ブラウザの機能を使わないテスト。jsdom の用意を省いて速く回す（関門の時間）
// 「この変更を戻す」の計画（復元）。今の値が記録の「後」と同じ項目だけ、前へ戻す
import { describe, it, expect } from 'vitest'
import { undoPlan, itemNameOf, isCutValue } from './changeUndo.js'

const config = () => ({
  order: ['トマト', '塩'], itemIds: { トマト: 'it_0000000000000001', 消した: 'it_0000000000000009' },
  units: { トマト: '箱' }, prices: { トマト: 120 }, categories: {}, lotSizes: { トマト: '10' }, hiddenItems: ['塩'],
})

describe('品目の変更', () => {
  it('ID でも名前でも品目を探す。消した品目は戻さない', () => {
    expect(itemNameOf('it_0000000000000001', config())).toBe('トマト')
    expect(itemNameOf('塩', config())).toBe('塩')
    expect(itemNameOf('it_0000000000000009', config())).toBe('')
    expect(undoPlan({ target: 'config', id: 'it_0000000000000009', action: 'edit', changes: { units: ['個', '箱'] } }, { config: config() })).toBeNull()
  })

  it('今の値が「後」と同じ項目だけ前へ。数と文字の違い（10 と "10"）は同じとみる', () => {
    const row = { target: 'config', id: 'it_0000000000000001', action: 'edit',
      changes: { name: ['トマト', 'トマト'], units: ['個', '箱'], prices: [100, 110], lotSizes: [null, 10] } }
    expect(undoPlan(row, { config: config() })).toEqual({ kind: 'config', name: 'トマト', fields: { units: '個', lotSizes: null }, skipped: ['prices'] })
  })

  it('非表示も戻せる。品目を足した・消した・まとめての変更は戻さない', () => {
    expect(undoPlan({ target: 'config', id: '塩', action: 'edit', changes: { hidden: [false, true] } }, { config: config() }))
      .toEqual({ kind: 'config', name: '塩', fields: {}, hidden: false, skipped: [] })
    for (const action of ['create', 'delete', 'bulk']) {
      expect(undoPlan({ target: 'config', id: 'トマト', action, changes: { units: ['個', '箱'] } }, { config: config() })).toBeNull()
    }
  })

  it('記録で切られた長い値は戻さない', () => {
    const cut = 'あ'.repeat(300) + '…'
    expect(isCutValue(cut)).toBe(true)
    expect(undoPlan({ target: 'config', id: 'トマト', action: 'edit', changes: { units: [cut, '箱'] } }, { config: config() })).toBeNull()
  })
})

describe('業務の変更', () => {
  const task = { id: 't1', text: '仕込み', date: '2026-12-03', dueTime: null, note: 'メモ', deletedAt: null }
  it('文面・日付・メモを前へ。進みなど値が1つでないものは戻さない', () => {
    const row = { target: 'task', id: 't1', action: 'edit', changes: { text: ['下ごしらえ', '仕込み'], date: ['2026-12-02', '2026-12-04'], progress: [null, 'doing'], note: [null, 'メモ'], _name: '仕込み' } }
    expect(undoPlan(row, { task })).toEqual({ kind: 'task', id: 't1', fields: { text: '下ごしらえ', note: null }, skipped: ['date', 'progress'] })
  })
  it('消した業務は戻す。もう戻っていれば何もしない', () => {
    const row = { target: 'task', id: 't1', action: 'delete', changes: { text: ['仕込み', null] } }
    expect(undoPlan(row, { task: { ...task, deletedAt: '2026-12-03T00:00:00Z' } })).toEqual({ kind: 'taskRestore', id: 't1' })
    expect(undoPlan(row, { task })).toBeNull()
    expect(undoPlan(row, { task: null })).toBeNull()
  })
  it('チェック表・スタッフは戻さない', () => {
    expect(undoPlan({ target: 'checklist', id: 'c1', action: 'edit', changes: { name: ['a', 'b'] } }, {})).toBeNull()
    expect(undoPlan({ target: 'staff', id: 's1', action: 'role', changes: { role: ['arbeit', 'shain'] } }, {})).toBeNull()
  })
})
