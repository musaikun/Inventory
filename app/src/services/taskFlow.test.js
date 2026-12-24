// 要確認に出す理由（UX-001）
import { it, expect } from 'vitest'
import { attentionOf } from './taskFlow.js'

const base = { id: 't', text: '清掃', assign: 'person', startedAt: null }
const staff = { admin: false, creator: false, assigned: false }
const admin = { ...staff, admin: true }
const now = Date.parse('2026-12-24T00:00:00Z')

it('差し戻し・未定は、作った人と管理者だけに出る', () => {
  const t = { ...base, assign: 'none', returnedBy: 'A' }
  expect(attentionOf(t, staff, now)).toBe('')
  expect(attentionOf(t, { ...staff, creator: true }, now)).toContain('差し戻し')
  expect(attentionOf(t, admin, now)).toContain('差し戻し')
  expect(attentionOf({ ...t, assign: 'person' }, admin, now)).toBe('')
})
it('再対応: 期限超過と確認の依頼は管理者、回答は依頼した人', () => {
  const t = { ...base, doneAt: 'd', rework: 'pending', reworkLimit: '2026-12-23T00:00:00Z' }
  expect(attentionOf(t, staff, now)).toBe('')
  expect(attentionOf(t, admin, now)).toBe('再対応の期限超過')
  expect(attentionOf({ ...t, reworkLimit: '2026-12-25T00:00:00Z' }, admin, now)).toBe('')
  expect(attentionOf({ ...t, reworkLimit: null, reworkEscalated: true }, admin, now)).toBe('再対応の確認依頼')
  expect(attentionOf({ ...t, rework: 'sent', reworkAnswer: '済み' }, staff, now)).toBe('対応不要の回答')
})
it('古い Worker（新しい項目なし）でも今までの理由は出る', () => {
  const t = { id: 't', text: 'x' }
  expect(attentionOf(t, admin, now)).toBe('')
  expect(attentionOf({ ...t, rework: 'received' }, staff, now)).toBe('再対応の依頼')
  expect(attentionOf({ ...t, handoff: 'received' }, staff, now)).toBe('引き継ぎ依頼')
  expect(attentionOf({ ...t, reassignment: 'x' }, { ...staff, assigned: true }, now)).toContain('あなたが担当')
})
