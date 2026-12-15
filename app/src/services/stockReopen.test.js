// @vitest-environment node
// ↑ ブラウザの機能を使わないテスト。jsdom の用意を省いて速く回す（関門の時間）
import { describe, it, expect } from 'vitest'
import { reopenAsOfOf, movesSince, moveCounts, clampItemsAt } from './stockReopen.js'

describe('棚卸の再開（User決定 2026-11-30）', () => {
  it('どの時点として直すか: 再開中は最初の完了、まだならいま完了している時刻', () => {
    expect(reopenAsOfOf({ reopenAsOf: '2026-11-30T03:00:00Z', endedAt: '2026-12-02T01:00:00Z' })).toBe('2026-11-30T03:00:00Z')
    expect(reopenAsOfOf({ endedAt: '2026-11-30T03:00:00Z' })).toBe('2026-11-30T03:00:00Z')
    expect(reopenAsOfOf(null, { savedAt: '2026-11-30T03:00:00Z' })).toBe('2026-11-30T03:00:00Z')
  })
  it('その時点より後の入出庫だけ（同じ日はそれより後に保存したもの・消したものは除く）', () => {
    const asOf = new Date(2026, 10, 30, 12, 0).toISOString()
    const ms = [
      { id: 1, date: '2026-11-29', savedAt: asOf, type: 'in' },
      { id: 2, date: '2026-11-30', savedAt: new Date(2026, 10, 30, 11, 0).toISOString(), type: 'in' },
      { id: 3, date: '2026-11-30', savedAt: new Date(2026, 10, 30, 13, 0).toISOString(), type: 'out' },
      { id: 4, date: '2026-12-01', savedAt: '', type: 'in' },
      { id: 5, date: '2026-12-02', savedAt: '', type: 'out', deletedAt: 'x' },
    ]
    const after = movesSince(ms, asOf)
    expect(after.map(m => m.id)).toEqual([3, 4])
    expect(moveCounts(after)).toEqual({ in: 1, out: 1, all: 2 })
    expect(movesSince(ms, '')).toEqual([])
  })
  it('完了し直すとき、品目の数えた時刻はその時点より後にしない', () => {
    const asOf = '2026-11-30T03:00:00.000Z', t = Date.parse(asOf)
    const s = clampItemsAt({ items: [{ item: 'a', at: t - 10 }, { item: 'b', at: t + 99999 }, { item: 'c', at: null }] }, asOf)
    expect(s.items.map(i => i.at)).toEqual([t - 10, t, null])
  })
})
