// メニューの「AI とつなぐ」（User 2026-12-15）: 管理者に1枚出し、押すと画面を開く。つないでいる AI の一覧と外す
import { describe, it, expect, beforeEach, vi } from 'vitest'
import { ref, computed } from 'vue'

const authed = ref(false), admin = ref(true)
const apiFetch = vi.fn()
vi.mock('../utils/api.js', () => ({ HTTP_BASE: 'https://w.test', apiFetch: (...a) => apiFetch(...a) }))
vi.mock('./useAuth.js', () => ({ isAuthenticated: computed(() => authed.value), isAdmin: computed(() => admin.value) }))
vi.mock('./storeShopCode.js', () => ({ shopCode: ref('SHOPAA') }))

const m = await import('./aiMenu.js')
beforeEach(() => { apiFetch.mockReset(); authed.value = false; admin.value = true; m.aiMenuOpen.value = false })

describe('メニューの AI とつなぐ', () => {
  it('つなぐ・外すができる管理者にだけ1枚出す（印も特別な色も付けない・User 2026-12-25・2027-01-01）', () => {
    expect(m.aiTiles.value).toEqual([])
    authed.value = true
    expect(m.aiTiles.value.map(t => [t.key, t.label, 'hot' in t, 'badge' in t])).toEqual([['ai', 'AI とつなぐ', false, false]])
    admin.value = false
    expect(m.aiTiles.value).toEqual([])
  })
  it('押すと画面を開く。ほかの枚は持たない', () => {
    expect(m.openMenuExtra('settings')).toBe(false)
    expect(m.aiMenuOpen.value).toBe(false)
    expect(m.openMenuExtra('ai')).toBe(true)
    expect(m.aiMenuOpen.value).toBe(true)
  })
  it('MCP の URL は Worker の /mcp', () => { expect(m.MCP_URL).toBe('https://w.test/mcp') })
  it('つないでいる AI: 取り消したものは出さない', async () => {
    apiFetch.mockResolvedValue({ keys: [
      { id: 'aik_1', name: 'Claude', scopes: ['read', 'tasks.add'], createdAt: '2026-12-15T00:00:00Z', lastUsedAt: null, revokedAt: null },
      { id: 'aik_2', name: 'ChatGPT', scopes: ['read'], createdAt: '2026-12-14T00:00:00Z', lastUsedAt: '2026-12-15T01:00:00Z', revokedAt: '2026-12-15T02:00:00Z' },
    ] })
    const got = await m.listConnectedAis()
    expect(apiFetch).toHaveBeenCalledWith('/store/SHOPAA/ai-keys')
    expect(got).toEqual([{ id: 'aik_1', name: 'Claude', scopes: ['read', 'tasks.add'], createdAt: '2026-12-15T00:00:00Z', lastUsedAt: null }])
  })
  it('外すは取り消しの経路を呼ぶ', async () => {
    apiFetch.mockResolvedValue({ ok: true })
    await m.disconnectAi('aik_1')
    expect(apiFetch).toHaveBeenCalledWith('/store/SHOPAA/ai-keys/aik_1/revoke', { method: 'POST' })
  })
})
