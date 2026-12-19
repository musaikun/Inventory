// 金額の列・小計・合計、発注の枠（発注した人・単位・発注なし・前回の在庫）の出し方
// （REF-001 で TS と子の部品へ移す前に今の動きを留めた）。
import { describe, it, expect, afterEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const money = vi.hoisted(() => ({ v: null }))
vi.mock('../composables/useAuth.js', async () => {
  const { ref: r } = await import('vue')
  money.v = r(true)
  return { canSeeMoney: money.v }
})

let app = null, host = null
const tick = async () => { for (let i = 0; i < 3; i++) await nextTick() }
async function mount(props) {
  const { default: Table } = await import('./InventoryTable.vue')
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(Table, { inventory: {}, filledCount: 0, ...props }) })
  app.mount(host)
  await tick()
}
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null; money.v.value = true; localStorage.clear() })

const cfg = (extra = {}) => ({
  order: ['トマト', '塩', 'ラップ'],
  categories: { トマト: '野菜', 塩: '調味料', ラップ: '資材' },
  prices: { トマト: 120.4, ラップ: 1000 },
  axisNames: ['', ''],
  ...extra,
})
const openAll = async () => {
  const t = host.querySelector('.th-toggle')
  if (t && t.getAttribute('aria-expanded') !== 'true') { host.querySelector('thead tr').dispatchEvent(new MouseEvent('click', { bubbles: true })); await tick() }
}
const row = n => host.querySelector(`.item-row[data-item="${n}"]`)
const amount = n => row(n).querySelector('.td-amount').textContent.trim()
const total = () => host.querySelector('tfoot .td-total-value')?.textContent.trim()

describe('金額の列', () => {
  it('単価があれば列を出し、行ごとの小計を丸めて ¥ と桁区切りで出す。単価・数の無い行は —', async () => {
    await mount({ configSource: cfg(), inventory: { トマト: { qty: 3 }, 塩: { qty: 2 }, ラップ: { qty: 12 } } })
    await openAll()
    expect(host.querySelector('.th-amount')).not.toBeNull()
    expect(amount('トマト')).toBe('¥361')
    expect(amount('ラップ')).toBe('¥12,000')
    expect(amount('塩')).toBe('—')
    app.unmount(); host.remove()
    await mount({ configSource: cfg(), inventory: {} })
    await openAll()
    expect(amount('トマト')).toBe('—')
  })

  it('単価が1つも無い・プレビュー・金額を出さない画面・金額を見られない人では列を出さない', async () => {
    for (const props of [{ configSource: cfg({ prices: {} }) }, { configSource: cfg(), preview: true }, { configSource: cfg(), hideAmount: true }]) {
      await mount(props)
      expect(host.querySelector('.th-amount')).toBeNull()
      app.unmount(); host.remove()
    }
    money.v.value = false
    await mount({ configSource: cfg() })
    expect(host.querySelector('.th-amount')).toBeNull()
  })
})

describe('在庫合計', () => {
  it('単価のある品目だけ足して丸める。食材・資材の範囲で数える。見出しは列を1つ残して広げる', async () => {
    const inventory = { トマト: { qty: 3 }, 塩: { qty: 2 }, ラップ: { qty: 1 } }
    await mount({ configSource: cfg(), inventory })
    expect(total()).toBe('¥1,361')
    expect(host.querySelector('tfoot .td-total-label').getAttribute('colspan')).toBe(String(host.querySelectorAll('thead th').length - 1))
    app.unmount(); host.remove()
    await mount({ configSource: cfg(), inventory, categoryScope: 'food' })
    expect(total()).toBe('¥361')
    app.unmount(); host.remove()
    await mount({ configSource: cfg(), inventory, categoryScope: 'supply' })
    expect(total()).toBe('¥1,000')
  })

  it('単価のある品目が1つも入っていなければ合計を出さない', async () => {
    await mount({ configSource: cfg(), inventory: { 塩: { qty: 2 } } })
    expect(host.querySelector('tfoot')).toBeNull()
  })
})

describe('発注の枠', () => {
  const orderCfg = { order: ['トマト', '塩', 'ラップ'], categories: {}, axisNames: ['', ''] }
  const box = n => row(n).querySelector('.oq-box')
  const val = (n, cls) => box(n).querySelector(`.${cls} .oq-val`).textContent.replace(/\s/g, '')

  it('2人以上が発注しているときだけ、発注した人を出す（数の無い発注は数えない）。枠の説明にはいつも出す', async () => {
    const orderMap = { トマト: { orderQty: 2, by: 'A', unit: '個' }, 塩: { orderQty: 0, by: 'B' } }
    await mount({ configSource: orderCfg, orderMode: true, orderMap })
    await openAll()
    expect(host.querySelector('.order-qty-by')).toBeNull()
    expect(box('トマト').getAttribute('title')).toBe('A が発注')
    expect(box('ラップ').getAttribute('title')).toBeNull()
    app.unmount(); host.remove()
    await mount({ configSource: orderCfg, orderMode: true, orderMap: { ...orderMap, ラップ: { orderQty: 1, by: 'B' } } })
    await openAll()
    // 名前は数の無い発注の行にも出る（今の動き。塩は B が 0 にした）
    expect([...host.querySelectorAll('.order-qty-by')].map(e => e.textContent)).toEqual(['A', 'B', 'B'])
  })

  it('単位は入数が2以上なら「口」、無ければ発注の単位、それも無ければ棚卸の単位', async () => {
    await mount({
      configSource: orderCfg, orderMode: true,
      inventory: { ラップ: { qty: 5, unit: '本' } },
      orderMap: { トマト: { orderQty: 2, unit: '個', lot: 6 }, 塩: { orderQty: 1, unit: '袋' }, ラップ: { orderQty: 3 } },
    })
    await openAll()
    expect(val('トマト', 'oq-order')).toBe('2口')
    expect(val('塩', 'oq-order')).toBe('1袋')
    expect(val('ラップ', 'oq-order')).toBe('3本')
    expect(val('ラップ', 'oq-stock')).toBe('5本')
    expect(box('ラップ').querySelector('.oq-stock').classList.contains('on')).toBe(true)
    expect(box('トマト').querySelector('.oq-stock').classList.contains('on')).toBe(false)
  })

  it('発注なしで確定した品目は 0 と出し、灰色にする', async () => {
    await mount({ configSource: orderCfg, orderMode: true, orderMap: {}, orderNone: ['塩'], inventory: { 塩: { qty: 1, unit: '袋' } } })
    await openAll()
    expect(val('塩', 'oq-order')).toBe('0袋')
    expect(box('塩').classList.contains('zero')).toBe(true)
    expect(box('塩').querySelector('.oq-order').classList.contains('zero')).toBe(true)
    expect(box('塩').classList.contains('filled')).toBe(false)
  })

  it('まだ数えていない品目は、持ち込んだ前回の在庫を単位つきで出す', async () => {
    await mount({ configSource: orderCfg, orderMode: true, orderMap: {}, carriedStock: { トマト: { qty: 4, unit: '個' }, 塩: { qty: 2 } } })
    await openAll()
    expect(box('トマト').querySelector('.oq-carried').textContent.replace(/\s/g, '')).toBe('前回4個')
    expect(box('塩').querySelector('.oq-carried .qty-unit')).toBeNull()
    expect(val('ラップ', 'oq-stock')).toBe('—')
  })
})

describe('長押しでまとめて の画面', () => {
  const ctx = async n => { row(n).dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true })); await tick() }
  const base = { configSource: { order: ['トマト', '塩'], categories: {}, axisNames: ['', ''] }, swipeActions: true, recountFlags: {} }

  it('シートは押した品目の名前を出し、外側を押すとやめる', async () => {
    await mount(base)
    await ctx('トマト')
    expect(document.querySelector('.bk-h small').textContent).toBe('「トマト」と、このあと選ぶ品目に')
    document.querySelector('.bk-sheet').click(); await tick()                  // シートの中は閉じない
    expect(document.querySelector('.bk-sheet')).not.toBeNull()
    document.querySelector('.modal-overlay').click(); await tick()
    expect(document.querySelector('.bk-sheet')).toBeNull()
  })

  it('選んでいる間は下に帯を出し、やめるで消す', async () => {
    await mount(base)
    await ctx('トマト')
    ;[...document.querySelectorAll('.bk-b')].find(b => b.textContent === 'あとで数える').click(); await tick()
    expect(document.querySelector('.bk-tip').textContent).toBe('品目を押して選ぶ')
    expect(document.querySelector('.bk-go').textContent).toBe('1品目をあとで数える')
    document.querySelector('.bk-x').click(); await tick()
    expect(document.querySelector('.bk-bar')).toBeNull()
  })
})

