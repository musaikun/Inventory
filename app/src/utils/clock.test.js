// @vitest-environment node
// ↑ ブラウザの機能を使わないテスト。jsdom の用意を省いて速く回す（関門の時間）
// 端末の時計のずれを直す（CLOCK-001）
import { describe, it, expect, beforeEach } from 'vitest'
import { noteServerTime, serverNow, clockOffset, _resetClock } from './clock.js'
import { localDateKey } from './localDate.js'

beforeEach(() => _resetClock(0))

describe('サーバーの時刻でずれを見積もる', () => {
  it('端末が1時間遅れていれば、直した時刻はサーバーの時刻', () => {
    const now = Date.now()
    noteServerTime(String(now + 3_600_000 + 100), now - 200, now)   // 往復200ms、サーバーは受けた時点で+1時間
    expect(Math.abs(clockOffset() - 3_600_000)).toBeLessThan(500)
    expect(Math.abs(serverNow() - (Date.now() + 3_600_000))).toBeLessThan(1000)
  })
  it('遅すぎる応答・ヘッダの無い応答（古いサーバー）は使わない', () => {
    const now = Date.now()
    noteServerTime(String(now + 60_000), now - 20_000, now)
    noteServerTime(null, now - 100, now)
    expect(clockOffset()).toBe(0)
  })
  it('「今日」もずれを直した日付', () => {
    _resetClock(2 * 86_400_000)
    expect(localDateKey()).toBe(localDateKey(new Date(Date.now() + 2 * 86_400_000)))
  })
})
