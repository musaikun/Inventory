// 変更の記録を画面の言葉に（AUDIT-001）
import { describe, it, expect } from 'vitest'
import { changeLines, changeName, actionWord } from './changeWords.js'

describe('変更の記録の言葉', () => {
  it('前 → 後。単価は円、無いは「なし」', () => {
    const r = { action: 'edit', target: 'config', id: 'i_1', changes: { name: ['トマト', 'トマト'], prices: [100, 120], reorderPoints: [null, 3] } }
    expect(changeLines(r)).toEqual(['単価 ¥100 → ¥120', '発注点 なし → 3'])
    expect(changeName(r)).toBe('トマト')
  })
  it('業務は _name で名前、内部の項目は出さない', () => {
    const r = { action: 'done', target: 'task', id: 't1', changes: { _name: 'ゴミ出し' } }
    expect(changeLines(r)).toEqual([])
    expect(changeName(r)).toBe('ゴミ出し')
    expect(actionWord('done')).toBe('済みにした')
  })
  it('スタッフの状態・役割は画面の言葉', () => {
    const r = { action: 'stop', target: 'staff', changes: { name: ['田中', '田中'], status: ['active', 'stopped'] } }
    expect(changeLines(r)).toEqual(['状態 使える → 停止中'])
  })
  it('まとめて変えたときは数', () => {
    const r = { action: 'bulk', target: 'config', id: '*', changes: { items: [null, 250], created: [null, 250], removed: [null, 0] } }
    expect(changeLines(r)).toEqual(['項目 250', '足した品目 250', '消した品目 0'])
  })
})
