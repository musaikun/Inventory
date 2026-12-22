// レポートへ渡す棚卸の記録: 日付と品目の並びがある記録だけ。読む列は形を確かめ、ほかの列はそのまま
import { describe, it, expect } from 'vitest'
import { toReportSnap, toReportSnaps } from './reportSnap'

describe('レポートへ渡す棚卸の記録', () => {
  it('読む列の形を確かめ、ほかの列（savedAt など）は持ったまま', () => {
    const s = toReportSnap({
      date: '2026-12-01', savedAt: '2026-12-01T12:00:00Z', sessionId: 's1', totalValue: 1200, participants: [{ name: '佐藤' }], source: 'import', importBatchId: 'b1', activeMs: 60000,
      items: [
        { item: 'トマト', qty: 3, unit: '個', unitPrice: 100, subtotal: 300, category: '野菜', code: '4' },
        { item: '牛乳', qty: null, unit: '本', unitPrice: null, subtotal: null },
        { name: '名前の無い行', qty: 1 },
        'こわれた行',
      ],
    })
    expect(s).toEqual({
      date: '2026-12-01', savedAt: '2026-12-01T12:00:00Z', sessionId: 's1', totalValue: 1200, participants: [{ name: '佐藤' }], source: 'import', importBatchId: 'b1', activeMs: 60000,
      items: [
        { item: 'トマト', qty: 3, unit: '個', unitPrice: 100, subtotal: 300, category: '野菜', code: '4' },
        { item: '牛乳', qty: null, unit: '本', unitPrice: null, subtotal: null, category: null },
      ],
    })
  })

  it('形の合わない列は無いものとして読む', () => {
    const s = toReportSnap({ date: '2026-12-02', totalValue: '1200', sessionId: 5, participants: 'x', items: [{ item: 'トマト', qty: '3', unitPrice: '100', category: 7 }] })
    expect(s.totalValue).toBeNull()
    expect(s.sessionId).toBeUndefined()
    expect(s.participants).toBeUndefined()
    expect(s.items).toEqual([{ item: 'トマト', qty: null, unit: undefined, unitPrice: null, subtotal: null, category: null }])
  })

  it('日付が文字でない・品目の並びが無い記録は渡さない', () => {
    expect(toReportSnaps([null, 'x', { date: 20261201, items: [] }, { date: '2026-12-01' }, { date: '2026-12-03', items: [] }]))
      .toEqual([{ date: '2026-12-03', items: [], totalValue: null, activeMs: undefined, participants: undefined, source: undefined, importBatchId: undefined, sessionId: undefined }])
  })
})
