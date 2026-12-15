// @vitest-environment node
// ↑ ブラウザの機能を使わないテスト。jsdom の用意を省いて速く回す（関門の時間）
import { describe, it, expect } from 'vitest'
import { snapshotInventory, snapshotFlags, snapshotFilledCount, snapshotAuditLog } from './snapshotView.js'

const items = [
  { item: 'A', qty: 3, unit: '個' },
  { item: 'B', qty: 0 },
  { item: 'C', qty: null, flagged: true },
  { item: 'D' },
]

describe('完了した記録を一覧へ', () => {
  it('数量のある品目だけ（0 は入れる・null と未定義は入れない）', () => {
    expect(snapshotInventory(items)).toEqual({ A: { qty: 3, unit: '個' }, B: { qty: 0, unit: '' } })
    expect(snapshotFilledCount(items)).toBe(2)
  })
  it('あとで数える印は、無ければ null', () => {
    expect(snapshotFlags(items)).toEqual({ C: true })
    expect(snapshotFlags([{ item: 'A' }])).toBeNull()
  })
  it('変更履歴は新しい順で、元の配列を変えない', () => {
    const snap = { auditLog: [{ id: 1 }, { id: 2 }] }
    expect(snapshotAuditLog(snap).map(e => e.id)).toEqual([2, 1])
    expect(snap.auditLog.map(e => e.id)).toEqual([1, 2])
    expect(snapshotAuditLog({})).toEqual([])
  })
})
