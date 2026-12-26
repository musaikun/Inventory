// 表示（絞り込み・並び順）: 押して離すと開いたまま・押したまま滑らせて選ぶ・離した直後の click では閉じない（UX-001）
import { it, expect, afterEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import HomeOrder from './HomeOrder.vue'
let app, host, picks
function mount(props = {}) {
  picks = []; host = document.createElement('div'); document.body.appendChild(host)
  app = createApp({ render: () => h(HomeOrder, { filter: 0, task: 0, counts: [5, 2, 0, 3, 1, 1], ...props, onChoose: (g, i) => picks.push([g, i]) }) }); app.mount(host)
  trigger().setPointerCapture = () => {}
}
const trigger = () => host.querySelector('.trigger')
const fire = async (type, x, y) => { trigger().dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, clientX: x, clientY: y, button: 0 }), { isPrimary: true, pointerId: 1 })); await nextTick() }
const at = el => { document.elementFromPoint = () => el }
const shade = () => host.querySelector('.shade')
afterEach(() => { app.unmount(); host.remove(); delete document.elementFromPoint; vi.restoreAllMocks() })

it('押して離すと開いたまま。押して選ぶ', async () => {
  mount(); at(null)
  await fire('pointerdown', 300, 700); await fire('pointerup', 301, 701)
  shade().click(); await nextTick()                       // iOS が離した位置へ送る click
  expect(shade()).toBeTruthy()
  host.querySelector('[data-order="0-2"]').click(); await nextTick()
  expect(picks).toEqual([[0, 2]]); expect(shade()).toBeNull()
})
it('しばらくして外を押すと閉じる', async () => {
  mount(); at(null)
  await fire('pointerdown', 300, 700); await fire('pointerup', 300, 700)
  const now = Date.now(); vi.spyOn(Date, 'now').mockReturnValue(now + 1000)
  shade().click(); await nextTick()
  expect(shade()).toBeNull(); expect(picks).toEqual([])
})
it('押したまま滑らせて離すと選び、枠の外で離すと取り消す', async () => {
  mount(); at(null)
  await fire('pointerdown', 300, 700); at(host.querySelector('[data-order="1-2"]'))
  await fire('pointermove', 250, 500); await fire('pointerup', 250, 500)
  expect(picks).toEqual([[1, 2]]); expect(shade()).toBeNull()
  at(null); await fire('pointerdown', 300, 700); await fire('pointerup', 100, 100)
  expect(picks).toHaveLength(1); expect(shade()).toBeNull()
})
it('絞り込みに残りの数を出し、選んでいる間はボタンの名前と色で分かる。一人の店では担当の区別を出さない', async () => {
  mount({ filter: 3, solo: true }); at(null)
  expect(trigger().getAttribute('aria-label')).toBe('表示（タスクだけ）')
  expect(trigger().classList.contains('on')).toBe(true)
  await fire('pointerdown', 300, 700); await fire('pointerup', 300, 700)
  expect(host.querySelector('[data-order="0-3"]').textContent).toBe('タスクだけ3')
  expect(host.querySelector('[data-order="0-3"]').getAttribute('aria-pressed')).toBe('true')
  const off = [...host.querySelectorAll('[data-order]')].filter(b => b.style.display === 'none').map(b => b.dataset.order)
  expect(off).toEqual(['0-1', '1-1', '1-4'])
})
