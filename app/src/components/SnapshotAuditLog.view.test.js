// 完了した棚卸の変更履歴: 1行ずつ 時刻・人・品目・操作・数を出す。フラグには数を出さない。壊れた行でも落ちない
import { describe, it, expect, afterEach } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import SnapshotAuditLog from './SnapshotAuditLog.vue'

let app = null, host = null
async function mount(entries) {
  host = document.createElement('div'); document.body.appendChild(host)
  app = createApp({ render: () => h(SnapshotAuditLog, { entries }) }); app.mount(host); await nextTick()
}
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null })

describe('変更履歴', () => {
  it('無ければ「変更履歴がありません」', async () => {
    await mount([])
    expect(host.textContent).toContain('変更履歴がありません')
  })
  it('追加は数と増えた分、フラグは数を出さない', async () => {
    const t = new Date(2026, 11, 21, 9, 5).getTime()
    await mount([
      { id: 'a', timestamp: t, enteredBy: '田中', ingredient: '玉ねぎ', action: 'add', totalQty: 5, unit: '個', delta: 2 },
      { id: 'b', timestamp: String(t), enteredBy: '', ingredient: '人参', action: 'flag_recount', totalQty: 3, unit: '本' },
    ])
    const rows = host.querySelectorAll('.log-entry')
    expect(rows).toHaveLength(2)
    expect(rows[0].textContent).toContain('09:05')
    expect(rows[0].textContent).toContain('田中')
    expect(rows[0].querySelector('.action-badge').textContent).toBe('追加')
    expect(rows[0].querySelector('.log-qty').textContent.trim()).toBe('5個')
    expect(rows[0].querySelector('.log-delta').textContent).toBe('+2')
    expect(rows[1].textContent).toContain('09:05')
    expect(rows[1].textContent).toContain('—')
    expect(rows[1].querySelector('.log-qty')).toBeNull()
    expect(rows[1].querySelector('.action-badge').className).toContain('act-flag')
  })
  it('値でない行・操作の無い行も1行として出し、落ちない', async () => {
    await mount([null, { id: 'c', ingredient: '塩' }])
    expect(host.querySelectorAll('.log-entry')).toHaveLength(2)
    expect(host.textContent).toContain('塩')
  })
})
