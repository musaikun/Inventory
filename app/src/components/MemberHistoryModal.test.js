// 参加者の変更履歴: その人の記録だけを新しい順に出し、入力の件数を数え、品目を押すと直す画面へ渡す
import { describe, it, expect, afterEach } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'

let app = null, host = null
async function mount(props) {
  const { default: Modal } = await import('./MemberHistoryModal.vue')
  host = document.createElement('div'); document.body.appendChild(host)
  const ev = { edit: [], close: 0 }
  app = createApp({ render: () => h(Modal, { ...props, onEditItem: x => ev.edit.push(x), onClose: () => { ev.close++ } }) })
  app.mount(host); await nextTick()
  return ev
}
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null; document.body.innerHTML = '' })

const at = (h, m) => new Date(2026, 11, 22, h, m).getTime()
const LOG = [
  { id: 1, enteredById: 'u1', enteredBy: '佐藤', ingredient: 'トマト', action: 'add', totalQty: 3, unit: '個', delta: 3, timestamp: at(9, 5) },
  { id: 2, enteredById: 'u2', enteredBy: '鈴木', ingredient: '牛乳', action: 'set', totalQty: 2, unit: '本', timestamp: at(9, 6) },
  { id: 3, enteredById: 'u1', enteredBy: '佐藤', ingredient: '卵', action: 'flag_recount', totalQty: 10, unit: '個', timestamp: at(10, 30) },
  { id: 4, enteredBy: '佐藤', ingredient: '塩', action: 'remove', timestamp: 'こわれた時刻' },
]
const rows = () => [...document.querySelectorAll('.log-entry')].map(e => [
  e.querySelector('.log-time').textContent, e.querySelector('.log-item').textContent.replace('✎', '').trim(),
  e.querySelector('.log-qty')?.textContent ?? null, e.querySelector('.log-delta')?.textContent ?? null,
])

describe('参加者の変更履歴', () => {
  it('ID のある記録は ID で、無い記録は名前で拾い、新しい順に出す。入力の件数はフラグと削除を数えない', async () => {
    await mount({ participant: { id: 'u1', name: '佐藤' }, auditLog: LOG })
    expect(rows()).toEqual([
      ['', '塩', null, null],
      ['10:30', '卵', null, null],
      ['09:05', 'トマト', '3個', '+3'],
    ])
    expect(document.querySelector('.member-sub').textContent).toContain('入力 1件 ・ 履歴 3件')
    expect(document.querySelector('.member-avatar').textContent).toBe('佐')
    expect(document.querySelector('.member-live')).not.toBeNull()
  })

  it('match があればそれで拾う。退室済み・あなたの札', async () => {
    await mount({ participant: { id: 'x', name: '', isMe: true, present: false, match: e => e.id === 2 }, auditLog: LOG })
    expect(rows()).toEqual([['09:06', '牛乳', '2本', null]])
    expect(document.querySelector('.member-name').textContent).toContain('名前未設定')
    expect(document.querySelector('.member-me')).not.toBeNull()
    expect(document.querySelector('.member-left')).not.toBeNull()
    expect(document.querySelector('.member-avatar').textContent).toBe('?')
  })

  it('直せるときは品目を押すと渡す・記録が増えるとその場で出る・閉じる', async () => {
    const log = reactive(LOG.slice(0, 2))
    const ev = await mount({ participant: { id: 'u2', name: '鈴木' }, auditLog: log, editable: true })
    document.querySelector('.log-item-edit').click()
    expect(ev.edit).toEqual(['牛乳'])
    log.push({ id: 5, enteredById: 'u2', ingredient: '砂糖', action: 'add', totalQty: 1, unit: 'kg', timestamp: at(11, 0) })
    await nextTick()
    expect(rows().map(r => r[1])).toEqual(['砂糖', '牛乳'])
    document.querySelector('.member-close').click()
    document.querySelector('.modal-overlay').click()
    expect(ev.close).toBe(2)
  })

  it('直せないときは品目を押せない・記録が無ければ案内', async () => {
    await mount({ participant: { id: 'nobody', name: '田中' }, auditLog: LOG })
    expect(document.querySelector('.log-item-edit')).toBeNull()
    expect(document.querySelector('.member-empty').textContent).toContain('まだこのメンバーの入力はありません')
  })
})
