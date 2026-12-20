// 品目・在庫の細部（分ける前に固定する）: 品目の情報の1項目を直す・前後の品目・重複の候補とまとめた後の「元に戻す」・
// 入出庫の下書きを端末に残す・ケースずつを覚える・発注点をまとめて・品目を削除したときの知らせ・親から使う関数。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

vi.mock('../utils/api.js', () => ({ HTTP_BASE: 'https://worker.test', apiFetch: vi.fn(async () => ({})), setAuthInvalidatedHandler: vi.fn() }))

let app = null, host = null, cfg, page
async function mount(props = {}) {
  const { default: Page } = await import('./StockPage.vue')
  host = document.createElement('div'); document.body.appendChild(host)
  app = createApp({ render: () => h(Page, { ...props, ref: r => { page = r } }) }); app.mount(host)
  await tick()
}
const tick = async () => { for (let i = 0; i < 4; i++) await nextTick() }
async function click(el) { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); await tick() }
const $ = s => document.body.querySelector(s)
const $$ = s => [...document.body.querySelectorAll(s)]
const btn = (label, root = document.body) => [...root.querySelectorAll('button')].find(b => b.textContent.trim().startsWith(label))
const tab = name => $$('.sp-modes button').find(b => b.textContent === name)
const openItem = async name => {
  const row = $$('tr').find(tr => tr.textContent.includes(name) && tr.querySelector('.sp-cell'))
  await click(row.querySelector('td'))
}
async function answer(value, ok = true) {
  const ask = await import('../composables/askConfirm.js')
  if (value != null) ask.confirmState.value.value = value
  ask.answerConfirm(ok); await tick(); await tick()
  return ask.confirmState.value
}
async function selectFilter(v) {
  const sel = $('.sp-filter'); sel.value = v; sel.dispatchEvent(new Event('change')); await tick()
}

beforeEach(async () => {
  localStorage.clear(); vi.resetModules()
  const { useConfig } = await import('../composables/useConfig.js')
  cfg = useConfig(); cfg.setEmptyList()
  cfg.addItem('トマト', 100, '野菜', '個'); cfg.addItem('牛乳', 200, '乳製品', '本'); cfg.addItem('塩', 50, '調味料', '袋')
})
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null; page = null; document.body.innerHTML = ''; vi.useRealTimers() })

describe('品目の情報の1項目を直す', () => {
  it('単価は数字でなければ止め、空にすると消える', async () => {
    await mount()
    await openItem('トマト')
    await click($('[data-field="price"]'))
    const ask = await import('../composables/askConfirm.js')
    expect(ask.confirmState.value.title).toBe('単価（円）')
    expect(ask.confirmState.value.value).toBe('100')
    const left = await answer('abc')
    expect(left.error).toBe('数字で入れてください')
    await answer('120')
    expect(cfg.config.prices['トマト']).toBe(120)
    await click($('[data-field="category"]'))
    await answer('')
    expect(cfg.config.categories['トマト'] ?? '').toBe('')
  })

  it('キャンセルなら変えない', async () => {
    await mount()
    await openItem('トマト')
    await click($('[data-field="unit"]'))
    await answer('箱', false)
    expect(cfg.config.units['トマト']).toBe('個')
  })

  it('名前は同じ名前の品目があれば止め、直すとその品目のまま開いて知らせる', async () => {
    await mount()
    await openItem('トマト')
    await click($('.is-name.is-tap'))
    const ask = await import('../composables/askConfirm.js')
    expect(ask.confirmState.value.title).toBe('名前を直す')
    expect((await answer('牛乳')).error).toBe('同じ名前の品目があります')
    await answer('ミニトマト')
    expect(cfg.config.order).toContain('ミニトマト')
    expect($('.is-name').textContent).toBe('ミニトマト')
    expect($('.toast').textContent).toBe('名前を「ミニトマト」にしました')
  })

  it('登録の由来: 手で足した日（棚卸・発注中なら添える）、手入力、取り込み', async () => {
    cfg.config.itemAdded = { トマト: { at: new Date(2026, 9, 27, 10).toISOString(), session: true }, 牛乳: { at: new Date(2026, 10, 3, 10).toISOString() } }
    cfg.config.manualItems = ['塩']
    await mount()
    await openItem('トマト')
    expect($('.is-origin b').textContent).toBe('手入力 10/27（棚卸・発注中）')
  })

  it('登録の由来: 日付が無ければ手入力か取り込み', async () => {
    cfg.config.itemAdded = {}
    cfg.config.manualItems = ['塩']
    await mount()
    await openItem('塩')
    expect($('.is-origin b').textContent).toBe('手入力')
    app.unmount(); host.remove(); document.body.innerHTML = ''
    await mount()
    await openItem('牛乳')
    expect($('.is-origin b').textContent).toBe('取り込み')
  })
})

describe('前後の品目', () => {
  it('一覧の並びで前後へ行け、位置を出す。端では押せない', async () => {
    await mount()
    const names = $$('.item-row').map(r => r.dataset.item)
    await openItem(names[1])
    expect($('.is-pager span').textContent).toBe(`2 / ${names.length}`)
    await click($('[aria-label="次の品目"]'))
    await new Promise(r => setTimeout(r, 400)); await tick()
    expect($('.is-pager span').textContent).toBe(`3 / ${names.length}`)
    expect($('[aria-label="次の品目"]').disabled).toBe(true)
    expect($('[aria-label="前の品目"]').disabled).toBe(false)
  })

  it('検索で絞ると、見えている品目の中で数える', async () => {
    await mount()
    const s = $('.sp-search'); s.value = '塩'; s.dispatchEvent(new Event('input')); await tick()
    await openItem('塩')
    expect($('.is-pager')).toBeNull()
  })
})

describe('重複の候補', () => {
  it('同じ商品コードの組があれば「重複かも」を出し、選ぶと候補の一覧を開く（絞り込みにはしない）', async () => {
    cfg.config.codes = { トマト: '490', 牛乳: '490' }
    await mount()
    const opt = $$('.sp-filter option').find(o => o.value === 'dup')
    expect(opt.textContent).toBe('重複かも（1組）を見る')
    await selectFilter('dup')
    expect($('.sp-filter').value).toBe('')
    expect(btn('まとめる')).toBeTruthy()
  })

  it('まとめると知らせ、「元に戻す」で戻す', async () => {
    cfg.config.codes = { トマト: '490', 牛乳: '490' }
    cfg.config.units = { ...cfg.config.units, 牛乳: '個' }
    await mount()
    await selectFilter('dup')
    await click(btn('まとめる'))
    const go = $$('.dup-btn.pri').find(b => b.textContent === 'まとめる' && !b.disabled)
    await click(go)
    const toast = $('.sp-merge-toast')
    expect(toast.textContent).toMatch(/^「(トマト|牛乳)」を「(トマト|牛乳)」にまとめました元に戻す$/)
    expect(cfg.config.order.length).toBe(2)
    await click(btn('元に戻す', toast))
    expect(cfg.config.order).toEqual(expect.arrayContaining(['トマト', '牛乳', '塩']))
    const left = $('.sp-merge-toast')
    expect(left == null || left.className.includes('toast-leave')).toBe(true)
  })
})

describe('入出庫の下書きを端末に残す', () => {
  it('日付・メモと一緒に残り、開き直すと入出庫のモードで戻る', async () => {
    await mount()
    await click(tab('入出庫'))
    await click($('[aria-label="トマトを1入れる"]'))
    const note = $('.sp-bar-in:not(.date)'); note.value = '火曜分'; note.dispatchEvent(new Event('input')); await tick()
    const saved = JSON.parse(localStorage.getItem('_stock_adjust') ?? localStorage.getItem(Object.keys(localStorage).find(k => k.includes('adjust'))))
    expect(saved.note).toBe('火曜分')
    expect(saved.lines['トマト'].qty).toBe(1)
    app.unmount(); host.remove()
    await mount()
    expect(tab('入出庫').classList.contains('on') || tab('入出庫').getAttribute('aria-selected') === 'true').toBe(true)
    expect($('.sp-bar-in:not(.date)').value).toBe('火曜分')
    expect(page.draftSize()).toBe(1)
  })

  it('別の店の下書きは読まない', async () => {
    await mount()
    await click(tab('入出庫'))
    await click($('[aria-label="トマトを1入れる"]'))
    const key = Object.keys(localStorage).find(k => { try { return JSON.parse(localStorage.getItem(k))?.lines } catch (_) { return false } })
    const d = JSON.parse(localStorage.getItem(key)); d.shop = 'OTHER'; localStorage.setItem(key, JSON.stringify(d))
    app.unmount(); host.remove()
    await mount()
    expect(page.draftSize()).toBe(0)
    expect($('.sp-bar')).toBeNull()
  })

  it('「やめる」で下書きを捨て、端末からも消す', async () => {
    await mount()
    await click(tab('入出庫'))
    await click($('[aria-label="トマトを1入れる"]'))
    expect(page.hasDraft()).toBe(true)
    await click(btn('やめる', $('.sp-bar')))
    expect(page.hasDraft()).toBe(false)
    expect(Object.values(localStorage).some(v => v.includes('"lines"'))).toBe(false)
  })

  it('「ケースずつ」は端末に覚え、ケースで割り切れる数は「+1ケース（12本）」と出す', async () => {
    cfg.config.lotSizes = { 牛乳: '12' }
    await mount()
    await click(tab('入出庫'))
    await click(btn('ケースずつ'))
    await click($('[aria-label="牛乳を12入れる"]'))
    expect($('[aria-label="牛乳の数を入れる"] .sp-cell-basis').textContent).toBe('+1ケース（12本）')
    await click(btn('1つずつ'))
    expect($('[aria-label="牛乳の数を入れる"] .sp-cell-basis').textContent).toBe('+12本')
    await click(btn('ケースずつ'))
    app.unmount(); host.remove()
    await mount()
    expect(btn('ケースずつ').classList.contains('on')).toBe(true)
  })
})

describe('発注点をまとめて', () => {
  it('見えている品目を分類ごとと「すべて」に分け、入れると知らせる', async () => {
    await mount()
    await click(tab('発注点'))
    await click(btn('まとめて'))
    expect($$('.rb select option').map(o => o.textContent)).toEqual([
      '野菜（1品目）', '乳製品（1品目）', '調味料（1品目）', '見えている品目すべて（3品目）',
    ])
    const sel = $('.rb select'); sel.value = '*'; sel.dispatchEvent(new Event('change')); await tick()
    const v = $('[aria-label="発注点"]'); v.value = '5'; v.dispatchEvent(new Event('input')); await tick()
    const go = $$('.rb button').filter(b => !b.disabled).pop()
    await click(go)
    expect(cfg.config.reorderPoints).toMatchObject({ トマト: 5, 牛乳: 5, 塩: 5 })
    expect($('.sp-rec').textContent).toBe('3品目の発注点を入れました')
    expect($('.rb')).toBeNull()
  })

  it('検索で絞っていれば、その品目だけ。分類が1つなら「すべて」は出さない', async () => {
    await mount()
    await click(tab('発注点'))
    const s = $('.sp-search'); s.value = 'トマ'; s.dispatchEvent(new Event('input')); await tick()
    await click(btn('まとめて'))
    expect($$('.rb select option').map(o => o.textContent)).toEqual(['野菜（1品目）'])
  })
})

describe('親から使う関数', () => {
  it('上に何か開いているか・情報不足の絞り込み・追加を開く', async () => {
    await mount({ embedded: true })
    expect(page.hasOverlay()).toBe(false)
    await openItem('トマト')
    expect(page.hasOverlay()).toBe(true)
    page.showCheck(); await tick()
    expect($('.sp-filter').value).toBe('check')
    page.openAdd(); await tick()
    expect(page.hasOverlay()).toBe(true)
  })

  it('品目を削除すると情報を閉じて知らせる', async () => {
    await mount()
    await openItem('塩')
    await click($('.is-more'))
    await click($('.if-del-open'))
    await click($('.if-btn.danger'))
    expect(cfg.config.order).not.toContain('塩')
    expect($('.is-sheet')).toBeNull()
    expect($('.toast').textContent).toBe('「塩」を削除しました')
    expect(page.hasOverlay()).toBe(false)
  })
})

describe('入出庫の細部', () => {
  const draftSaved = () => {
    const k = Object.keys(localStorage).find(x => { try { return JSON.parse(localStorage.getItem(x))?.lines } catch (_) { return false } })
    return k ? JSON.parse(localStorage.getItem(k)) : null
  }

  it('棚卸の最中は入出庫のモードを出さない', async () => {
    await mount({ stocktakeOpen: true })
    expect($$('.sp-modes button').map(b => b.textContent)).toEqual(['在庫', '発注点'])
  })

  it('入出庫のモードでも「情報不足」の絞り込み中は＋−を出さない', async () => {
    await mount()
    await click(tab('入出庫'))
    expect($('[aria-label="トマトを1入れる"]')).not.toBeNull()
    await selectFilter('check')
    expect($('[aria-label="トマトを1入れる"]')).toBeNull()
  })

  it('仕入れ日で入れている品目は、＋で記録の日付を仕入れ日として付ける（期限で入れている品目には付けない）', async () => {
    const M = (await import('../composables/useMovements.js')).useMovements()
    M.saveMovement({ type: 'in', date: '2026-12-01', lines: [{ item: 'トマト', qty: 1, unit: '個', lotDate: '2026-12-01', lotKind: 'buy' }] })
    M.saveMovement({ type: 'in', date: '2026-12-01', lines: [{ item: '牛乳', qty: 1, unit: '本', lotDate: '2026-12-20', lotKind: 'exp' }] })
    await mount()
    await click(tab('入出庫'))
    await click($('[aria-label="トマトを1入れる"]'))
    await click($('[aria-label="牛乳を1入れる"]'))
    const d = draftSaved()
    expect(d.lines['トマト']).toMatchObject({ qty: 1, lotKind: 'buy', lotDate: d.date })
    expect(d.lines['牛乳'].lotKind).toBeUndefined()
  })

  it('発注から入れるとメモに「M/D発注分の納品」。下書きがある間は発注の案内を出さない', async () => {
    const O = (await import('../composables/useOrders.js')).useOrders()
    const { localDateKey } = await import('../utils/localDate.js')
    const today = localDateKey()
    O.saveOrder({ supplier: '八百屋', date: today, lines: [{ item: 'トマト', qty: 2, lot: 1, unit: '個' }] })
    await mount()
    await click($('.sp-ord'))
    expect($('.sp-bar-in:not(.date)').value).toBe(`${Number(today.slice(5, 7))}/${Number(today.slice(8, 10))}発注分の納品`)
    expect($('.sp-ord')).toBeNull()
  })

  it('記録したあとの知らせは6秒で消える', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] })
    await mount()
    await click(tab('入出庫'))
    await click($('[aria-label="トマトを1入れる"]'))
    await click($('.sp-bar-go'))
    expect($('.sp-rec')).not.toBeNull()
    vi.advanceTimersByTime(5999); await tick()
    expect($('.sp-rec')).not.toBeNull()
    vi.advanceTimersByTime(1); await tick()
    expect($('.sp-rec')).toBeNull()
  })
})

describe('要補充の絞り込み', () => {
  it('発注点を入れていれば、足りない品目が0でも「要補充（0）」を出す', async () => {
    cfg.config.reorderPoints = { トマト: 0 }
    await mount()
    expect($$('.sp-filter option').map(o => o.textContent)).toContain('要補充（0）')
  })
})
