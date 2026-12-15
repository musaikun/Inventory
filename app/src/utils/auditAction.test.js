// @vitest-environment node
// ↑ ブラウザの機能を使わないテスト。jsdom の用意を省いて速く回す（関門の時間）
import { describe, it, expect } from 'vitest'
import { auditActionLabel, auditActionClass } from './auditAction.js'

describe('変更履歴の操作の呼び名と色', () => {
  it('知っている操作は日本語の呼び名、知らない操作はそのまま', () => {
    expect(auditActionLabel('overwrite')).toBe('上書き')
    expect(auditActionLabel('order_clear')).toBe('発注取消')
    expect(auditActionLabel('mystery')).toBe('mystery')
  })
  it('色は4種類と、それ以外（フラグ・発注など）', () => {
    expect(auditActionClass('remove')).toBe('act-remove')
    expect(auditActionClass('overwrite')).toBe('act-over')
    expect(auditActionClass('flag_recount')).toBe('act-flag')
    expect(auditActionClass('order_set')).toBe('act-flag')
  })
})
