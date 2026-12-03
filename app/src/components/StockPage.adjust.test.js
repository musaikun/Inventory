// 在庫の画面でそのまま入出庫（User決定 2026-12-03）: 行の＋−・数を押してテンキー・下の帯で記録・元に戻す
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

vi.mock('../utils/api.js', () => ({ HTTP_BASE: 'https://worker.test', apiFetch: vi.fn(async () => ({})), setAuthInvalidatedHandler: vi.fn() }))

let app = null, host = null, cfg
async function mount(props = {}, { mode = '入出庫' } = {}) {
  const { default: Page } = await import('./StockPage.vue')
  host = document.createElement('div'); document.body.appendChild(host)
  app = createApp({ render: () => h(Page, props) }); app.mount(host)
  await tick()
  // 入出庫のモードへ（品目・在庫は開くと「在庫」・2026-12-03）
  const tab = mode && [...host.querySelectorAll('.sp-modes button')].find(b => b.textContent === mode)
  if (tab) await click(tab)
}
const tick = async () => { for (let i = 0; i < 4; i++) await nextTick() }
async function click(el) { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); await tick() }
const $ = s => document.body.querySelector(s)
const pm = (item, d) => host.querySelector(`[aria-label^="${item}を"][aria-label$="${d}"]`)
const cell = item => host.querySelector(`[aria-label="${item}の数を入れる"]`)
const unitBtn = t => [...host.querySelectorAll('.sp-unit button')].find(b => b.textContent === t)
const moves = async () => (await import('../composables/useMovements.js')).useMovements().getMovements()

beforeEach(async () => {
  localStorage.clear(); vi.resetModules()
  const { useConfig } = await import('../composables/useConfig.js')
  cfg = useConfig(); cfg.setEmptyList()
  cfg.addItem('トマト', 100, '野菜', '個'); cfg.addItem('牛乳', 200, '乳製品', '本')
  cfg.config.lotSizes = { 牛乳: '12' }
})
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null; document.body.innerHTML = '' })

describe('在庫の画面でそのまま入出庫', () => {
  it('＋−は押しただけでは保存せず、下の帯の「記録」で入庫・出庫に分けて残す。「ケースで」なら牛乳の＋は1ケース（12）', async () => {
    await mount()
    await click(unitBtn('ケースずつ'))   // ＋−をケースずつ（ケースの無いトマトは1のまま）
    await click(pm('トマト', '1入れる')); await click(pm('トマト', '1入れる'))
    await click(pm('牛乳', '12入れる'))
    await click(pm('トマト', '1減らす')); await click(pm('トマト', '1減らす')); await click(pm('トマト', '1減らす'))
    expect(await moves()).toEqual([])
    expect(cell('トマト').textContent).toContain('−1')
    expect(cell('牛乳').textContent).toContain('+12')
    const go = $('.sp-bar-go')
    expect(go.textContent).toBe('記録（入庫1・出庫1）')
    // 帯にいる間は＋（品目の追加）を出さない
    expect(host.querySelector('.sp-fab')).toBeNull()
    await click(go)
    const ms = await moves()
    expect(ms.map(m => [m.type, m.lines.map(l => [l.item, l.qty])]).sort()).toEqual([['in', [['牛乳', 12]]], ['out', [['トマト', 1]]]])
    expect($('.sp-bar')).toBeNull()
    expect($('.sp-rec').textContent).toContain('入庫1・出庫1を記録しました')
    await click([...$('.sp-rec').querySelectorAll('button')].find(b => b.textContent === '元に戻す'))
    expect(await moves()).toEqual([])   // 取り消した記録は有効な一覧から消える
  })

  it('数を押すとテンキー。ケースで入れると在庫の単位に直し、期限を付けられる。下書きは端末に残る', async () => {
    await mount()
    await click(cell('牛乳'))
    expect($('.sq')).not.toBeNull()
    await click([...$('.sq-unit').querySelectorAll('button')].find(b => b.textContent.startsWith('ケース')))
    for (const d of '10') await click([...$('.sq').querySelectorAll('.numpad-btn')].find(b => b.textContent === d))
    expect($('.sq-after').textContent).toContain('＝ 120本')
    await click([...$('.sq-lot').querySelectorAll('button')].find(b => b.textContent === '期限'))
    const date = $('.sq-lot input'); date.value = '2026-12-09'; date.dispatchEvent(new Event('input')); await tick()
    await click($('.sq-btn.pri'))
    expect(cell('牛乳').textContent).toContain('+120')
    expect(cell('牛乳').textContent).toContain('期限 12/09')
    const saved = JSON.parse(localStorage.getItem('_stock_adjust_v1'))
    expect(saved.lines.牛乳).toMatchObject({ qty: 120, lotDate: '2026-12-09', lotKind: 'exp' })
    // 開き直しても下書きが残っている
    app.unmount(); host.remove(); await mount()
    expect(cell('牛乳').textContent).toContain('+120')
    await click($('.sp-bar-x'))   // やめる
    expect($('.sp-bar')).toBeNull()
    expect(localStorage.getItem('_stock_adjust_v1')).toBeNull()
  })

  it('棚卸の最中は＋−を出さない（数を押すと品目の情報）', async () => {
    await mount({ stocktakeOpen: true })
    expect(pm('トマト', '1入れる')).toBeNull()
    expect(cell('トマト')).toBeNull()
  })

  it('包装: 1ケース＝10袋＝500個。「ケースで」なら＋−は1ケース、「個で」なら1。テンキーで袋を選べる（D-050）', async () => {
    cfg.addItem('紙カップ', 5, '資材', '個')
    cfg.config.lotSizes.紙カップ = '500'
    cfg.config.packs = { 紙カップ: { inner: { name: '袋', size: 50 } } }
    await mount()
    await click(unitBtn('ケースずつ'))
    await click(pm('紙カップ', '500入れる'))
    expect(cell('紙カップ').textContent).toContain('+500')
    expect(cell('紙カップ').textContent).toContain('+1ケース（500個）')
    await click(unitBtn('1つずつ'))
    await click(pm('紙カップ', '1減らす'))
    expect(cell('紙カップ').textContent).toContain('+499')
    await click(cell('紙カップ'))
    await click([...$('.sq-unit').querySelectorAll('button')].find(b => b.textContent.startsWith('袋')))
    await click([...$('.sq').querySelectorAll('.numpad-btn')].find(b => b.textContent === 'C'))
    await click([...$('.sq').querySelectorAll('.numpad-btn')].find(b => b.textContent === '2'))
    expect($('.sq-after').textContent).toContain('＝ 100個')
    expect($('.sq-pk').textContent).toBe('1ケース ＝ 10袋 ＝ 500個')
    await click($('.sq-btn.pri'))
    expect(cell('紙カップ').textContent).toContain('+100')
  })

  it('ケース入数が決まっていない品目は、その場で一度だけ決めて次から使う', async () => {
    await mount()
    await click(cell('トマト'))
    await click([...$('.sq-unit').querySelectorAll('button')].find(b => b.textContent.includes('入数を決める')))
    const inp = $('.sq-ask input[aria-label="ケース入数"]'); inp.value = '24'; inp.dispatchEvent(new Event('input')); await tick()
    await click([...$('.sq-ask').querySelectorAll('button')].find(b => b.textContent === '次からこれを使う'))
    expect(cfg.config.lotSizes.トマト).toBe('24')
    expect($('.sq-ask')).toBeNull()
    expect([...$('.sq-unit').querySelectorAll('button')].find(b => b.classList.contains('on')).textContent).toContain('ケース')
  })

  it('まだ入庫していない発注を、下書きに入れて入庫にする（記録すると入庫済み・D-050）', async () => {
    const O = (await import('../composables/useOrders.js')).useOrders()
    const { localDateKey } = await import('../utils/localDate.js')
    const o = O.saveOrder({ supplier: '八百屋', date: localDateKey(), lines: [{ item: 'トマト', qty: 2, lot: 1, unit: '個' }, { item: '牛乳', qty: 1, lot: 12, unit: '本' }] })
    await mount()
    const ord = $('.sp-ord')
    expect(ord.textContent).toContain('八百屋')
    await click(ord)
    expect(cell('トマト').textContent).toContain('+2')
    expect(cell('牛乳').textContent).toContain('+12')
    expect($('.sp-ordon').textContent).toContain('八百屋')
    await click($('.sp-bar-go'))
    const ms = await moves()
    expect(ms).toHaveLength(1)
    expect(ms[0]).toMatchObject({ type: 'in', orderId: o.id })
    expect($('.sp-ord'), '入庫済みになったので出さない').toBeNull()
  })

  it('3つのモード: 開くと「在庫」（＋−は出さない）。発注点のモードで連続入力・まとめて入れる', async () => {
    cfg.addItem('レタス', 80, '野菜', '玉')
    await mount({}, { mode: '' })
    expect([...host.querySelectorAll('.sp-modes button')].map(b => b.textContent)).toEqual(['在庫', '入出庫', '発注点'])
    expect(host.querySelector('.sp-modes button.on').textContent).toBe('在庫')
    expect(pm('トマト', '1入れる')).toBeNull()
    await click([...host.querySelectorAll('.sp-modes button')].find(b => b.textContent === '発注点'))
    // 未設定だけ（3品目）
    expect([...host.querySelectorAll('.sp-filter option')].find(c => c.textContent.startsWith('未設定だけ')).textContent).toContain('3')
    // 連続入力: トマトに 5 → 確定して次へ（同じ分類のレタス）
    await click(host.querySelector('[aria-label="トマトの発注点"]'))
    expect($('.rs')).not.toBeNull()
    await click([...$('.rs').querySelectorAll('.numpad-btn')].find(b => b.textContent === '5'))
    const go = $('.rs-btn.pri')
    expect(go.textContent).toContain('確定して次へ')
    await click(go)
    expect(cfg.config.reorderPoints.トマト).toBe(5)
    expect($('.rs-h b').textContent).toBe('レタス の発注点')
    await click([...$('.rs-act').querySelectorAll('button')].find(b => b.textContent === '閉じる'))
    expect(host.querySelector('[aria-label="トマトの発注点"]').textContent).toContain('5')
    // まとめて: 野菜（2品目）のうち、まだ決めていないレタスだけ 10 に
    await click(host.querySelector('.sp-bulk'))
    const sel = $('.rb select'); sel.value = 'c:野菜'; sel.dispatchEvent(new Event('change')); await tick()
    const num = $('.rb input[aria-label="発注点"]'); num.value = '10'; num.dispatchEvent(new Event('input')); await tick()
    expect($('.rb-pv').textContent).toContain('トマト5 のまま')
    await click($('.rb-btn.pri'))
    expect(cfg.config.reorderPoints).toMatchObject({ トマト: 5, レタス: 10 })
    expect($('.sp-rec').textContent).toContain('1品目の発注点を入れました')
  })
})
