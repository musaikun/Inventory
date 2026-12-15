// 棚卸の行を左右に払う（D-067・User 2026-12-05）: 右＝あとで数える・左＝0。非表示は行の操作から外した
import { describe, it, expect, afterEach } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import InventoryTable from './InventoryTable.vue'

let app = null, host = null, events = []
const tick = async () => { for (let i = 0; i < 3; i++) await nextTick() }
function mountTable(props = {}) {
  events = []
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(InventoryTable, {
    inventory: {}, filledCount: 0, configSource: { order: ['トマト', '塩'], units: {}, categories: {} },
    swipeActions: true, recountFlags: {},
    'onSwipe-zero': i => events.push(['zero', i]), 'onSwipe-later': i => events.push(['later', i]),
    onTap: i => events.push(['tap', i]),
    ...props,
  }) })
  app.mount(host)
}
const row = n => host.querySelector(`.item-row[data-item="${n}"]`)
const touch = (type, x, y = 100) => new TouchEvent(type, { bubbles: true, cancelable: true, changedTouches: [{ clientX: x, clientY: y, identifier: 1, target: document.body }] })
async function swipe(el, dx, { end = true } = {}) {
  el.dispatchEvent(touch('touchstart', 200))
  el.dispatchEvent(touch('touchmove', 200 + Math.sign(dx) * 10))
  el.dispatchEvent(touch('touchmove', 200 + dx))
  await tick()
  if (end) { el.dispatchEvent(touch('touchend', 200 + dx)); await tick() }
}
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null })

describe('棚卸の行スワイプ', () => {
  it('左へ払い切ると 0（swipe-zero）。途中では「0」の帯が出ている', async () => {
    mountTable()
    await swipe(row('トマト'), -150, { end: false })
    expect(row('トマト').querySelector('.row-action.left').textContent).toBe('離すと 0')
    row('トマト').dispatchEvent(touch('touchend', 50)); await tick()
    expect(events).toEqual([['zero', 'トマト']])
  })

  it('右へ払い切ると あとで数える（swipe-later）。付いていれば「外す」と出る', async () => {
    mountTable({ recountFlags: { 塩: { by: 'a' } } })
    await swipe(row('塩'), 150, { end: false })
    expect(row('塩').querySelector('.row-action.right').textContent).toContain('あとで を外す')
    row('塩').dispatchEvent(touch('touchend', 350)); await tick()
    expect(events).toEqual([['later', '塩']])
  })

  it('浅く払って離すと何も決めず、タップも起こさない', async () => {
    mountTable()
    await swipe(row('トマト'), -50)
    row('トマト').dispatchEvent(new MouseEvent('click', { bubbles: true })); await tick()
    expect(events).toEqual([])
  })

  it('発注でも払える: 左は「発注 0」、右は「あとで」（User 2026-12-07）', async () => {
    mountTable({ orderMode: true, orderMap: {} })
    await swipe(row('トマト'), -150, { end: false })
    expect(row('トマト').querySelector('.row-action.left').textContent).toBe('離すと 発注 0')
    row('トマト').dispatchEvent(touch('touchend', 50)); await tick()
    await swipe(row('塩'), 150, { end: false })
    expect(row('塩').querySelector('.row-action.right').textContent).toBe('離すとあとで')
    row('塩').dispatchEvent(touch('touchend', 350)); await tick()
    expect(events).toEqual([['zero', 'トマト'], ['later', '塩']])
  })

  it('読み取り専用・swipeActions なしでは払えない（非表示の帯も出ない）', async () => {
    for (const p of [{ readOnly: true }, { swipeActions: false }]) {
      mountTable(p)
      await swipe(row('トマト'), -150)
      expect(events.filter(e => e[0] !== 'tap')).toEqual([])
      expect(host.textContent).not.toContain('非表示')
      app.unmount(); host.remove()
    }
    app = null; host = null
  })
})
