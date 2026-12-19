// メニューの「AI とつなぐ」: つないでいる AI の行を押しても、「許可」を押しても、許可の欄が開く（User 2026-12-15）
import { describe, it, expect, afterEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

vi.mock('../composables/useAuth.js', async () => { const { computed } = await import('vue'); return { isAdmin: computed(() => true) } })
const { updateAiScopes } = vi.hoisted(() => ({ updateAiScopes: vi.fn(async () => {}) }))
vi.mock('../composables/aiMenu.js', () => ({
  MCP_URL: 'https://example.test/mcp',
  listConnectedAis: vi.fn(async () => [{ id: 'aik_0123456789abcdef', name: 'Claude', scopes: ['read', 'tasks.add'], createdAt: '2026-12-15T00:00:00Z', lastUsedAt: null }]),
  disconnectAi: vi.fn(async () => {}),
  updateAiScopes,
}))

let app = null, host = null
const tick = async () => { for (let i = 0; i < 6; i++) await nextTick() }
async function mount() {
  const { default: AiMenuPage } = await import('./AiMenuPage.vue')
  host = document.createElement('div'); document.body.appendChild(host)
  app = createApp({ render: () => h(AiMenuPage) }); app.mount(host); await tick()
}
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null; document.body.innerHTML = '' })

describe('つないでいる AI の許可', () => {
  it('行（名前）を押すと許可の欄が開き、もう一度押すと閉じる', async () => {
    await mount()
    const row = host.querySelector('.am-tx')
    expect(row.textContent).toContain('Claude')
    expect(host.querySelector('.am-scopes')).toBeNull()
    row.click(); await tick()
    expect(host.querySelector('.am-scopes')).not.toBeNull()
    expect(row.getAttribute('aria-expanded')).toBe('true')
    row.click(); await tick()
    expect(host.querySelector('.am-scopes')).toBeNull()
  })
  it('「許可」でも開き、保存すると読むを入れて送る', async () => {
    await mount()
    host.querySelector('.am-edit').click(); await tick()
    const boxes = [...host.querySelectorAll('.am-scopes input')]
    expect(boxes.filter(b => b.checked).length).toBe(1)   // 今の許可（やることを足す）に印
    host.querySelector('.am-scopes .am-copy').click(); await tick()
    expect(updateAiScopes).toHaveBeenCalledWith('aik_0123456789abcdef', ['read', 'tasks.add'])
  })
})
