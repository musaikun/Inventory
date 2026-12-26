// 業務名の日付の候補: 押すまで何も変えない。押すと日付・繰り返しに入り、名前から言葉が消える（UX-001）
import { it, expect, vi, afterEach } from 'vitest'
import { createApp, h, nextTick } from 'vue'
vi.mock('../utils/api.js', () => ({ HTTP_BASE: '', WS_BASE: '', ApiError: Error, apiFetch: vi.fn(async () => ({ ok: true })), setAuthInvalidatedHandler: vi.fn() }))
let app, host
afterEach(() => { app?.unmount(); host?.remove() })
async function mount() {
  const { default: TaskAddSheet } = await import('./TaskAddSheet.vue')
  const { localDateKey } = await import('../utils/localDate.js')
  host = document.createElement('div'); document.body.append(host)
  app = createApp({ render: () => h(TaskAddSheet, { quick: true, date: localDateKey() }) }); app.mount(host); await nextTick()
}
const q = s => document.querySelector('.quick ' + s)
const type = async v => { const i = q('.ta-name'); i.value = v; i.dispatchEvent(new Event('input')); await nextTick() }
it('明日の候補を押すと、日付が明日になり、名前から消える', async () => {
  await mount(); await type('明日 ビールの発注')
  expect(q('.dates [aria-pressed=true]').textContent).toBe('今日')
  expect(q('.hint').textContent).toMatch(/^\d+\/\d+（.）にする$/)
  q('.hint').click(); await nextTick()
  expect(q('.dates [aria-pressed=true]').textContent).toBe('明日')
  expect(q('.ta-name').value).toBe('ビールの発注')
  expect(q('.hint')).toBeNull()
})
it('毎週の候補を押すと繰り返しになる。もう繰り返しなら候補は出さない', async () => {
  await mount(); await type('毎週月・木曜 ゴミ出し')
  expect(q('.hint').textContent).toBe('毎週 月・木にする')
  q('.hint').click(); await nextTick()
  expect(q('.chips').textContent).toContain('毎週 月・木')
  expect(q('.ta-name').value).toBe('ゴミ出し')
  await type('明日 ゴミ出し')
  expect(q('.hint')).toBeNull()
})
it('選んである日と同じ・日付の言葉が無ければ出さない', async () => {
  await mount()
  for (const v of ['今日の日報', '3日分の仕込み', 'ビールの発注']) { await type(v); expect(q('.hint'), v).toBeNull() }
})
