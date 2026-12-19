// 長押しでまとめて（User 2026-12-05）: 長押し → 操作を選ぶ → 品目を選ぶ → 帯で決める。棚卸だけ
import { describe, it, expect, afterEach, vi } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'
import InventoryTable from './InventoryTable.vue'
import { consumeModalLayerBack } from '../composables/appMenuState.js'

let app = null, host = null, events = []
const tick = async () => { for (let i = 0; i < 3; i++) await nextTick() }
function mountTable(props = {}) {
  events = []
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(InventoryTable, {
    inventory: {}, filledCount: 0, configSource: { order: ['トマト', '塩', '砂糖'], units: {}, categories: {} },
    swipeActions: true, recountFlags: {},
    onBulk: p => events.push(['bulk', p]), onTap: i => events.push(['tap', i]),
    ...props,
  }) })
  app.mount(host)
}
const row = n => document.querySelector(`.item-row[data-item="${n}"]`)
const touch = (type, x = 100, y = 100) => new TouchEvent(type, { bubbles: true, cancelable: true, changedTouches: [{ clientX: x, clientY: y, identifier: 1, target: document.body }] })
async function longPress(el) {
  el.dispatchEvent(touch('touchstart'))
  vi.advanceTimersByTime(550)
  el.dispatchEvent(touch('touchend'))
  el.click()   // 長押しのあとに来る click は捨てる
  await tick()
}
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null; vi.useRealTimers() })

describe('長押しでまとめて', () => {
  it('長押しで操作を選ぶシート → 0 を選び、他の品目を押して足し、帯で決める', async () => {
    vi.useFakeTimers()
    mountTable()
    await longPress(row('トマト'))
    expect(events).toEqual([])
    const sheet = document.querySelector('.bk-sheet')
    expect(sheet.textContent).toContain('トマト')
    ;[...sheet.querySelectorAll('.bk-b')].find(b => b.textContent === '0 にする').click(); await tick()
    expect(document.querySelector('.bk-sheet')).toBeNull()
    row('塩').click(); await tick()
    expect(events).toEqual([])   // 選んでいる間はタップ（入力）にならない
    expect(row('塩').classList.contains('picked')).toBe(true)
    expect(row('砂糖').classList.contains('picked')).toBe(false)
    const go = document.querySelector('.bk-go')
    expect(go.textContent).toBe('2品目を 0 にする')
    go.click(); await tick()
    expect(events).toEqual([['bulk', { action: 'zero', items: ['トマト', '塩'] }]])
    expect(document.querySelector('.bk-bar')).toBeNull()
  })

  it('押し直すと外れる。0 品目なら決められない', async () => {
    vi.useFakeTimers()
    mountTable()
    await longPress(row('塩'))
    ;[...document.querySelectorAll('.bk-b')].find(b => b.textContent === 'あとで数える').click(); await tick()
    row('塩').click(); await tick()
    expect(document.querySelector('.bk-go').disabled).toBe(true)
  })

  it('指が動いたら長押しにしない（スクロール・払うと取り違えない）', async () => {
    vi.useFakeTimers()
    mountTable()
    row('トマト').dispatchEvent(touch('touchstart'))
    row('トマト').dispatchEvent(touch('touchmove', 100, 130))
    vi.advanceTimersByTime(600); await tick()
    expect(document.querySelector('.bk-sheet')).toBeNull()
  })

  it('発注・読み取り専用・スワイプ操作なしでは長押ししても出ない', async () => {
    vi.useFakeTimers()
    mountTable({ swipeActions: false })
    await longPress(row('トマト'))
    expect(document.querySelector('.bk-sheet')).toBeNull()
  })

  it('右クリック（contextmenu）でも開く', async () => {
    mountTable()
    row('砂糖').dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); await tick()
    expect(document.querySelector('.bk-sheet')).not.toBeNull()
  })
})

describe('長押しの細かい決まり', () => {
  const sheet = () => document.querySelector('.bk-sheet')
  const pick = async label => { [...document.querySelectorAll('.bk-b')].find(b => b.textContent === label).click(); await tick() }
  const ctx = async el => { el.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); await tick() }

  it('指が横へ動いても長押しにしない', async () => {
    vi.useFakeTimers()
    mountTable()
    row('トマト').dispatchEvent(touch('touchstart'))
    row('トマト').dispatchEvent(touch('touchmove', 130, 100))
    vi.advanceTimersByTime(600); await tick()
    expect(sheet()).toBeNull()
  })

  it('シートを出している間の長押し・右クリックは、最初の品目を変えない', async () => {
    vi.useFakeTimers()
    mountTable()
    await longPress(row('トマト'))
    row('塩').dispatchEvent(touch('touchstart'))   // シートの下の行へは click が届かないので、指を置いて離すだけ
    vi.advanceTimersByTime(550)
    row('塩').dispatchEvent(touch('touchend')); await tick()
    await ctx(row('砂糖'))
    await pick('0 にする')
    document.querySelector('.bk-go').click(); await tick()
    expect(events).toEqual([['bulk', { action: 'zero', items: ['トマト'] }]])
  })

  it('選んでいる間の右クリックではシートを出さない', async () => {
    mountTable()
    await ctx(row('トマト'))
    await pick('0 にする')
    await ctx(row('塩'))
    expect(sheet()).toBeNull()
  })

  it('長押しのあと click が来なくても、少し経てば次のタップは効く', async () => {
    vi.useFakeTimers()
    mountTable()
    row('トマト').dispatchEvent(touch('touchstart'))
    vi.advanceTimersByTime(550)
    row('トマト').dispatchEvent(touch('touchend'))
    vi.advanceTimersByTime(400); await tick()
    document.querySelector('.bk-cancel').click(); await tick()
    row('塩').click(); await tick()
    expect(events).toEqual([['tap', '塩']])
  })

  it('端末の戻るで選ぶのをやめる。読み取り専用に変わってもやめる', async () => {
    mountTable()
    await ctx(row('トマト'))
    await pick('0 にする')
    expect(consumeModalLayerBack()).toBe(true); await tick()
    expect(document.querySelector('.bk-bar')).toBeNull()
    app.unmount(); host.remove()

    const p = reactive({ readOnly: false })
    host = document.createElement('div')
    document.body.appendChild(host)
    app = createApp({ render: () => h(InventoryTable, {
      inventory: {}, filledCount: 0, configSource: { order: ['トマト', '塩'], units: {}, categories: {} },
      swipeActions: true, recountFlags: {}, readOnly: p.readOnly,
    }) })
    app.mount(host); await tick()
    await ctx(row('トマト'))
    await pick('0 にする')
    expect(document.querySelector('.bk-bar')).not.toBeNull()
    p.readOnly = true; await tick()
    expect(document.querySelector('.bk-bar')).toBeNull()
  })
})
