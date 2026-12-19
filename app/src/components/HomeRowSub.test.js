// ホームのカードの2行目: 担当は名前、メモは文ではなく線のアイコン（User 2026-12-15）
import { describe, it, expect, afterEach } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import HomeRowSub from './HomeRowSub.vue'

let app = null, host = null
async function mount(props) {
  host = document.createElement('div'); document.body.appendChild(host)
  app = createApp({ render: () => h(HomeRowSub, props) }); app.mount(host); await nextTick()
}
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null })

describe('ホームのカードの2行目', () => {
  it('担当の名前とメモの印を出す。メモの文は出さない', async () => {
    await mount({ who: '佐藤', memo: true, sub: '子タスク 1/2' })
    expect(host.querySelector('.hrs-who').textContent).toBe('佐藤')
    expect(host.querySelector('.hrs-memo').getAttribute('aria-label')).toBe('メモあり')
    expect(host.querySelector('.hrs-memo svg')).not.toBeNull()
    expect(host.querySelector('.hrs-sub').textContent).toBe('子タスク 1/2')
  })
  it('担当もメモも一言も無ければ何も出さない', async () => {
    await mount({ who: '', memo: false, sub: '' })
    expect(host.querySelector('.hrs')).toBeNull()
  })
})
