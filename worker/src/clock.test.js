// 端末の時刻を受けるときの丸め（CLOCK-001）
import { describe, it, expect } from 'vitest'
import { clampClientMs, clampClientIso } from './workerUtils.js'
import { mergeInventoryPayload } from './storeHandler.js'

const NOW = Date.parse('2026-12-03T12:00:00.000Z')

describe('未来すぎる端末の時刻は今に丸める', () => {
  it('1分までのずれはそのまま、それより先は今。過去（オフラインで付けた）はそのまま', () => {
    expect(clampClientMs(NOW + 30_000, NOW)).toBe(NOW + 30_000)
    expect(clampClientMs(NOW + 3_600_000, NOW)).toBe(NOW)
    expect(clampClientMs(NOW - 86_400_000, NOW)).toBe(NOW - 86_400_000)
    expect(clampClientMs('x', NOW)).toBe(NOW)
    expect(clampClientIso('2030-01-01T00:00:00Z', NOW)).toBe('2026-12-03T12:00:00.000Z')
    expect(clampClientIso('2026-12-01T00:00:00Z', NOW)).toBe('2026-12-01T00:00:00.000Z')
  })
  it('在庫: 時計の進んだ端末の数が、あとから入れた正しい数にいつまでも勝つことはない', () => {
    const prev = { sessionId: 's1', inventory: { トマト: { qty: 9, updatedAt: NOW + 10 * 86_400_000 } } }
    // 進んだ時計の値は、ここで受けたときに今へ丸めてある前提（保存のたびに丸める）
    const stored = mergeInventoryPayload(null, prev, NOW)
    const later = mergeInventoryPayload(stored, { sessionId: 's1', inventory: { トマト: { qty: 5, updatedAt: NOW + 1000 } } }, NOW + 2000)
    expect(later.inventory.トマト.qty).toBe(5)
  })
})
