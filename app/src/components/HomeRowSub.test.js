// ホームの業務の2行目: 時刻 → 担当 → そのほか の順だけ（User 2026-12-28）
import { describe, it, expect, afterEach } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import HomeRowSub from './HomeRowSub.vue'

let app = null, host = null
async function mount(props) {
  host = document.createElement('div'); document.body.appendChild(host)
  app = createApp({ render: () => h(HomeRowSub, props) }); app.mount(host); await nextTick()
}
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null })

describe('ホームの業務の2行目', () => {
  it('時刻・担当・そのほかを、いつも同じ順に出す。遅れだけ赤', async () => {
    await mount({ time: '2日遅れ', tone: 'late', who: '佐藤', sub: 'サブタスク 1/2' })
    expect([...host.querySelectorAll('.hrs > span')].map(x => x.textContent)).toEqual(['2日遅れ', '佐藤', 'サブタスク 1/2'])
    expect(host.querySelector('.hrs-time').classList.contains('late')).toBe(true)
    expect(host.querySelector('svg')).toBeNull()
  })
  it('何も無ければ出さない', async () => {
    await mount({})
    expect(host.querySelector('.hrs')).toBeNull()
  })
})
