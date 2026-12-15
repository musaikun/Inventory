// 破棄できるのは、始めた人と管理者以上だけ（User決定 2026-12-08）
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ref } from 'vue'

const h = vi.hoisted(() => ({ admin: null, perms: null, me: 'staff-a' }))
vi.mock('./useAuth.js', () => {
  h.admin = ref(false); h.perms = ref(['stock.discard'])
  return { isAdmin: h.admin, can: p => h.perms.value.includes(p) }
})
vi.mock('./useDeviceId.js', () => ({ isMeId: id => id === h.me }))

const { canDiscardSession } = await import('./sessionRights.js')

describe('canDiscardSession', () => {
  beforeEach(() => { h.admin.value = false; h.perms.value = ['stock.discard'] })
  it('始めた本人は破棄できる', () => {
    expect(canDiscardSession({ id: 's', startedById: 'staff-a' })).toBe(true)
  })
  it('ほかのスタッフが始めたものは破棄できない', () => {
    expect(canDiscardSession({ id: 's', startedById: 'staff-b' })).toBe(false)
    expect(canDiscardSession({ id: 's' })).toBe(false)
  })
  it('管理者以上は誰が始めたものでも破棄できる', () => {
    h.admin.value = true
    expect(canDiscardSession({ id: 's', startedById: 'staff-b' })).toBe(true)
  })
  it('破棄の権限が無ければ本人でも管理者でもできない', () => {
    h.perms.value = []
    h.admin.value = true
    expect(canDiscardSession({ id: 's', startedById: 'staff-a' })).toBe(false)
    expect(canDiscardSession(null)).toBe(false)
  })
})
