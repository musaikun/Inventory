// 品目シート: 在庫と残っている日付・品目の情報を押す・入れる／減らす・カレンダーと日の明細・取り消す／元に戻す・前後の品目
import { describe, it, expect, afterEach, vi } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'

vi.mock('../utils/api.js', () => ({ HTTP_BASE: '', WS_BASE: '', apiFetch: vi.fn(async () => ({})), setAuthInvalidatedHandler: vi.fn() }))
vi.mock('./ChangeLog.vue', () => ({ default: { render: () => null } }))

let app = null, host = null
const tick = async () => { for (let i = 0; i < 3; i++) await nextTick() }
const EVENTS = ['reorder', 'adjust', 'void', 'restore', 'edit', 'field', 'close', 'prev', 'next']
async function mount(over = {}) {
  const { default: Sheet } = await import('./ItemStockSheet.vue')
  host = document.createElement('div'); document.body.appendChild(host)
  const ev = []
  const on = {}
  for (const k of EVENTS) on[`on${k[0].toUpperCase()}${k.slice(1)}`] = (...a) => ev.push([k, ...a])
  const props = reactive({ item: 'トマト', unit: '個', ...over })
  app = createApp({ render: () => h(Sheet, { ...props, ...on }) })
  app.mount(host); await tick()
  return { ev, props }
}
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null; document.body.innerHTML = ''; vi.useRealTimers() })
const $ = s => document.querySelector(s)
const $$ = s => [...document.querySelectorAll(s)]
const iso = (d, t) => new Date(`${d}T${t}:00`).toISOString()
const now = () => { vi.useFakeTimers({ toFake: ['Date'] }); vi.setSystemTime(new Date('2026-12-22T10:00:00')) }

describe('品目シート', () => {
  it('在庫・内訳・残っている日付（期限の近いものに印）を出す', async () => {
    now()
    await mount({ counted: 12.5, basis: '12/20 棚卸 10 + 入庫 2.5', dates: [
      { date: null, kind: null, qty: 2, movementId: null },
      { date: '2026-12-23', kind: 'exp', qty: 4, movementId: 'm1' },
      { date: '2026-12-01', kind: 'buy', qty: 6.5, movementId: 'm2' },
    ] })
    expect($('.is-val').textContent).toBe('12.5個')
    expect($('.is-basis').textContent).toBe('12/20 棚卸 10 + 入庫 2.5')
    expect($$('.is-date').map(e => [e.className.replace('is-date', '').trim(), e.querySelector('span').textContent, e.querySelector('b').textContent])).toEqual([
      ['', '日付なし（以前からの分）', '2個'],
      ['soon', '12/23 期限期限 あと1日', '4個'],
      ['', '12/1 購入', '6.5個'],
    ])
  })

  it('在庫が無ければ「—」・日付が全部無ければ日付の欄を出さない', async () => {
    await mount({ counted: null, dates: [{ date: null, kind: null, qty: 1, movementId: null }] })
    expect($('.is-val').textContent.trim()).toBe('—')
    expect($('.is-dates')).toBeNull()
  })

  it('品目の情報を押すと、名前・項目はその場で、発注点と写真は別の操作へ。直せないときは押せない', async () => {
    const { ev, props } = await mount({ lot: 6, price: 1200, category: '野菜', code: '49', imageRef: 'r2:x', reorder: 3, canReorder: true })
    expect($$('.is-info [data-field]').map(e => [e.dataset.field, e.querySelector('b').textContent])).toEqual([
      ['unit', '個'], ['lot', '6'], ['reorder', '3'], ['category', '野菜'], ['price', '¥1,200'], ['code', '49'], ['image', 'あり'],
    ])
    for (const k of ['unit', 'reorder', 'image', 'price']) $(`[data-field="${k}"]`).click()
    $('.is-name.is-tap').click()
    $('.is-more').click()
    expect(ev).toEqual([['field', 'unit'], ['reorder'], ['edit'], ['field', 'price'], ['field', 'name'], ['edit']])
    props.editable = false; props.canReorder = false; await tick()
    expect($('[data-field="reorder"]')).toBeNull()
    expect($('.is-name.is-tap')).toBeNull()
    expect($('.is-more')).toBeNull()
    $('[data-field="unit"]').click()
    expect(ev.length).toBe(6)
  })

  it('入れる・減らすを渡す。棚卸の最中と権限の無いときは出さない', async () => {
    const { ev, props } = await mount()
    $('.is-adj .in').click(); $('.is-adj .out').click()
    expect(ev).toEqual([['adjust', 'in'], ['adjust', 'out']])
    props.canMove = false; await tick()
    expect($('.is-adj')).toBeNull()
    props.canMove = true; props.stocktakeOpen = true; await tick()
    expect($('.is-adj')).toBeNull()
    expect($('.is-locked')).not.toBeNull()
  })

  it('カレンダーに入庫・出庫・棚卸の数を出し、日を押すと明細。取り消す・元に戻すを渡す', async () => {
    now()
    const movements = [
      { id: 'a', date: '2026-12-22', type: 'in', savedAt: iso('2026-12-22', '09:00'), by: '佐藤', lines: [{ item: 'トマト', qty: 6, unit: '個' }] },
      { id: 'b', date: '2026-12-22', type: 'out', savedAt: iso('2026-12-22', '09:30'), by: '鈴木', lines: [{ item: 'トマト', qty: 2, unit: '個' }], deletedAt: new Date().toISOString() },
      { id: 'c', date: '2026-12-21', type: 'in', savedAt: iso('2026-12-21', '08:00'), note: '納品', lines: [{ item: 'トマト', qty: 1 }, { item: '牛乳', qty: 3 }] },
    ]
    const snapshots = [{ date: '2026-12-21', savedAt: iso('2026-12-21', '20:00'), sessionId: 's1', items: [{ item: 'トマト', qty: 9, unit: '個' }] }]
    const { ev } = await mount({ movements, snapshots })
    expect($('.is-calbar b').textContent).toBe('2026年12月')
    const cell = d => $$(`[data-day="${d}"] .n`).map(e => e.textContent)
    expect(cell('2026-12-22')).toEqual(['+6'])
    expect(cell('2026-12-21')).toEqual(['棚9', '+1'])
    const ents = () => $$('.is-ent').map(e => [e.querySelector('.is-k').textContent, e.querySelector('.is-who')?.textContent ?? '', e.querySelector('.is-act')?.textContent ?? ''])
    expect($('.is-dh').textContent).toBe('12月22日')
    expect(ents()).toEqual([['入庫 +6個', '佐藤', '取り消す'], ['出庫 −2個', '鈴木・取り消し済み', '元に戻す']])
    $$('.is-act')[0].click(); await tick()
    expect($('.is-done').textContent).toBe('入庫 6個 を取り消しました（24時間以内なら元に戻せます）')
    $$('.is-act')[1].click(); await tick()
    expect($('.is-done').textContent).toBe('出庫 2個 を元に戻しました')
    expect(ev).toEqual([['void', 'a'], ['restore', 'b']])
    $('[data-day="2026-12-21"]').click(); await tick()
    expect(ents()).toEqual([['入庫 +1個', '', ''], ['棚卸 9個', '', '']])
    $('[aria-label="次の月"]').click(); await tick()
    expect($('.is-calbar b').textContent).toBe('2027年1月')
    expect($$('.is-cal .blank').length).toBe(5)
    $('[aria-label="前の月"]').click(); await tick()
    $('[aria-label="前の月"]').click(); await tick()
    expect($('.is-calbar b').textContent).toBe('2026年11月')
  })

  it('前後の品目へ。行けない向きは渡さない。品目が変わると明細の日と知らせを戻す', async () => {
    now()
    const { ev, props } = await mount({ canNext: true, position: '3 / 24', movements: [
      { id: 'a', date: '2026-12-22', type: 'in', savedAt: iso('2026-12-22', '09:00'), lines: [{ item: 'トマト', qty: 6 }] },
    ] })
    expect($('.is-pager span').textContent).toBe('3 / 24')
    $('[aria-label="次の品目"]').click(); $('[aria-label="前の品目"]').click()
    expect(ev).toEqual([['next']])
    $('.is-act').click(); await tick()
    expect($('.is-done')).not.toBeNull()
    $('[data-day="2026-12-01"]').click(); await tick()
    expect($('.is-dh').textContent).toBe('12月1日')
    props.item = '牛乳'; await tick()
    expect($('.is-done')).toBeNull()
    expect($('.is-dh').textContent).toBe('12月22日')
    $('.is-x').click()
    expect(ev.at(-1)).toEqual(['close'])
  })
})
