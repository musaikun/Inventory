// ホームの業務の1行。○で済みにできない行は ○ を出さず →、参加申請はその場で承認・お断り（User 2026-12-25）
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createApp, nextTick } from 'vue'

const h = vi.hoisted(() => ({ act: vi.fn(), pull: vi.fn(), ask: vi.fn(), admin: { value: true } }))
vi.mock('../composables/useAuth.js', async orig => ({ ...await orig(), staffAction: h.act, isAdmin: (h.admin = (await import('vue')).ref(true)) }))
vi.mock('../composables/useTasks.js', async orig => ({ ...await orig(), pullTasks: h.pull }))
vi.mock('../composables/askConfirm.js', async orig => ({ ...await orig(), askConfirm: h.ask }))
import HomeTaskCard from './HomeTaskCard.vue'

let app, host
const row = { key: 'k', title: '題', pct: 0, right: '', ref: { type: 'task', id: 'k' } }
const JOIN = { id: 't_join_st_1', kind: 'staff_join', refId: 'st_1', date: '2026-12-25', text: '山田さんから参加の申請がありました。承認するか決めてください' }
const ev = { check: vi.fn(), open: vi.fn() }
function mount(props) {
  host = document.createElement('div'); document.body.append(host)
  app = createApp(HomeTaskCard, { r: row, onCheck: ev.check, onOpen: ev.open, ...props }); app.mount(host)
}
const flush = async () => { for (let i = 0; i < 8; i++) { await Promise.resolve(); await nextTick() } }
const press = async label => { [...host.querySelectorAll('button')].find(b => b.textContent.trim() === label).click(); await flush() }
beforeEach(() => { vi.clearAllMocks(); h.admin.value = true; h.act.mockResolvedValue({}); h.pull.mockResolvedValue(true); h.ask.mockResolvedValue(true) })
afterEach(() => { app?.unmount(); host?.remove() })

describe('ホームの業務の1行', () => {
  it('○で済みにできる行だけ ○。できない行は → で、押すと開く', () => {
    mount({ quick: true })
    host.querySelector('.ht-ck').click()
    expect(ev.check).toHaveBeenCalledOnce()
    app.unmount(); host.remove()
    mount({ quick: false })
    expect(host.querySelector('.ht-ck')).toBeNull()
    host.querySelector('.ht-to').click()
    host.querySelector('.ht-nm').click()
    expect(ev.open).toHaveBeenCalledTimes(2)
    expect(ev.check).toHaveBeenCalledOnce()
  })
  it('参加申請はその場で承認でき、業務を読み直す', async () => {
    mount({ quick: false, task: JOIN })
    await press('承認')
    expect(h.act).toHaveBeenCalledWith('st_1', 'approve')
    expect(h.ask).not.toHaveBeenCalled()
    expect(h.pull).toHaveBeenCalledOnce()
  })
  it('断る前に確かめ、やめたら送らない', async () => {
    h.ask.mockResolvedValueOnce(false)
    mount({ quick: false, task: JOIN })
    await press('断る')
    expect(h.act).not.toHaveBeenCalled()
    await press('断る')
    expect(h.act).toHaveBeenCalledWith('st_1', 'reject')
  })
  it('失敗は行に出し、ボタンは押せるまま。管理者でなければ出さない', async () => {
    h.act.mockRejectedValueOnce(new Error('x'))
    mount({ quick: false, task: JOIN })
    await press('承認')
    expect(host.querySelector('[role=alert]').textContent).not.toBe('')
    expect(host.querySelector('.ja-b.pri').disabled).toBe(false)
    app.unmount(); host.remove()
    h.admin.value = false
    mount({ quick: false, task: JOIN })
    expect(host.querySelector('.ja')).toBeNull()
  })
})
