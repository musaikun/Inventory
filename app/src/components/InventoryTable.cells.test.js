// 表の中身の出し方: 品目の行（入力中・競合・備考・手で足した品目・あとで・ヒント・写真・数）、
// グループの帯、並べ替えと絞り込みのボタン、件数、0件のとき（REF-001 で子の部品へ分ける前に今の動きを留めた）。
import { describe, it, expect, afterEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { seen } from '../test-stubs/seen.js'

vi.mock('../services/itemImages.js', () => ({ itemImageUrl: (r, v = 't') => (typeof r === 'string' ? `/img/${r}/${v}` : null) }))

let app = null, host = null, events = []
const tick = async () => { for (let i = 0; i < 3; i++) await nextTick() }
async function mount(props = {}, slots = undefined) {
  const { default: Table } = await import('./InventoryTable.vue')
  host = document.createElement('div')
  document.body.appendChild(host)
  events = []
  const on = Object.fromEntries(['tap', 'edit-item', 'delete-item', 'progress-tap'].map(e => [
    'on' + e.split('-').map(w => w[0].toUpperCase() + w.slice(1)).join(''), p => events.push([e, p]),
  ]))
  app = createApp({ render: () => h(Table, { inventory: {}, filledCount: 0, configSource: cfg(), ...on, ...props }, slots) })
  app.mount(host)
  await tick()
}
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null; localStorage.clear(); sessionStorage.clear() })

// 1グループ（最初から開いている）
const cfg = (extra = {}) => ({ order: ['トマト', '塩', 'ラップ'], categories: {}, axisNames: ['', ''], ...extra })
const row = n => host.querySelector(`.item-row[data-item="${n}"]`)
const text = el => el?.textContent.replace(/\s+/g, ' ').trim()
const click = async el => { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); await tick() }
const button = label => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === label)

describe('品目の行', () => {
  it('数があれば数と単位、無ければ —。入った行・読み取り専用・目立たせる行に印を付ける', async () => {
    await mount({ inventory: { トマト: { qty: 3, unit: '個' }, 塩: { qty: 2 } }, highlightItems: { 塩: true } })
    expect(text(row('トマト').querySelector('.qty-display'))).toBe('3個')
    expect(row('トマト').querySelector('.qty-display').classList.contains('filled')).toBe(true)
    expect(row('塩').querySelector('.qty-unit')).toBeNull()
    expect(text(row('ラップ').querySelector('.qty-display'))).toBe('—')
    expect(row('トマト').classList.contains('filled')).toBe(true)
    expect(row('ラップ').classList.contains('filled')).toBe(false)
    expect(row('塩').classList.contains('highlight')).toBe(true)
    expect(row('トマト').classList.contains('read-only')).toBe(false)
    expect(row('トマト').getAttribute('tabindex')).toBe('0')
    app.unmount(); host.remove()
    await mount({ readOnly: true })
    expect(row('トマト').classList.contains('read-only')).toBe(true)
  })

  it('品目リストに無い品目に「追加」、あとで数える品目に印', async () => {
    await mount({ inventory: { 持ち込み: { qty: 1 } }, recountFlags: { 塩: true } })
    expect(text(row('持ち込み').querySelector('.badge'))).toBe('追加')
    expect(row('トマト').querySelector('.badge')).toBeNull()
    expect(row('塩').querySelector('.recount-flag-badge')).not.toBeNull()
    expect(row('トマト').querySelector('.recount-flag-badge')).toBeNull()
  })

  it('入力中・競合中を出す。競合中は入力中より先、押しても開かない', async () => {
    const conflictLocked = new Set(['塩'])
    await mount({ typingMap: { トマト: { name: 'A' }, 塩: { name: 'B' } }, conflictLocked })
    expect(text(row('トマト').querySelector('.typing-indicator'))).toBe('Aが入力中…')
    expect(row('トマト').classList.contains('typing')).toBe(true)
    expect(text(row('塩').querySelector('.conflict-indicator'))).toBe('競合中 — まとめ役が解決中')
    expect(row('塩').querySelector('.typing-indicator')).toBeNull()
    expect(row('塩').classList.contains('conflict')).toBe(true)
    await click(row('塩'))
    await click(row('ラップ'))
    expect(events).toEqual([['tap', 'ラップ']])
  })

  it('備考を名前の下に1行出す（全文は title）', async () => {
    await mount({ itemNotes: { トマト: { text: '冷凍庫の奥' }, 塩: { text: '' } } })
    const note = row('トマト').querySelector('.item-note')
    expect(text(note)).toBe('冷凍庫の奥')
    expect(note.getAttribute('title')).toBe('冷凍庫の奥')
    expect(row('塩').querySelector('.item-note')).toBeNull()
  })

  it('ヒントは補足・ケース入数・前月の順', async () => {
    await mount({ configSource: cfg({ lotSizes: { トマト: 6 }, prevMonths: { トマト: 3 } }), noteMap: { トマト: '理論 4' } })
    expect([...row('トマト').querySelectorAll('.hints-row .prev-hint')].map(text)).toEqual(['理論 4', 'ケース入数: 6', '前月: 3'])
    expect(row('塩').querySelector('.hints-row')).toBeNull()
  })

  it('手で足した品目は編集・削除できる。削除は確かめてから。行は開かない', async () => {
    await mount({ manualItems: ['トマト'] })
    expect(row('塩').querySelector('.manual-actions')).toBeNull()
    await click(row('トマト').querySelector('.manual-btn-edit'))
    await click(row('トマト').querySelector('.manual-btn-delete'))
    expect(text(row('トマト').querySelector('.delete-confirm-msg'))).toBe('「トマト」を削除しますか？')
    await click(row('トマト').querySelector('.delete-confirm-no'))
    expect(row('トマト').querySelector('.delete-confirm')).toBeNull()
    await click(row('トマト').querySelector('.manual-btn-delete'))
    await click(row('トマト').querySelector('.delete-confirm-yes'))
    expect(row('トマト').querySelector('.delete-confirm')).toBeNull()
    expect(events).toEqual([['edit-item', 'トマト'], ['delete-item', 'トマト']])
    app.unmount(); host.remove()
    await mount({ manualItems: ['トマト'], readOnly: true })
    expect(row('トマト').querySelector('.manual-actions')).toBeNull()
  })

  it('削除を確かめている間は、競合中・入力中より先にそれを出す', async () => {
    await mount({ manualItems: ['トマト'], conflictLocked: new Set(['トマト']) })
    await click(row('トマト').querySelector('.manual-btn-delete'))
    expect(row('トマト').querySelector('.delete-confirm')).not.toBeNull()
    expect(row('トマト').querySelector('.conflict-indicator')).toBeNull()
  })

  it('写真の割り当てがあれば丸を出す。写真の無い品目は no image。押すと大きく見る', async () => {
    await mount({ configSource: cfg({ images: { トマト: 'abc' } }) })
    expect(host.querySelector('.th-avatar')).not.toBeNull()
    const av = row('トマト').querySelector('button.row-avatar')
    expect(av.querySelector('img').getAttribute('src')).toBe('/img/abc/t')
    expect(av.getAttribute('aria-label')).toBe('トマトの写真を見る')
    expect(row('塩').querySelector('.row-noimg')).not.toBeNull()
    await click(av)
    expect(events).toEqual([])                                  // 行は開かない
    expect(document.querySelector('.img-view img').getAttribute('src')).toBe('/img/abc/f')
    await click(document.querySelector('.img-view'))
    expect(document.querySelector('.img-view')).toBeNull()
    app.unmount(); host.remove()
    await mount({ configSource: cfg({ images: { トマト: 'abc' } }), preview: true })
    expect(host.querySelector('.td-avatar')).toBeNull()
    app.unmount(); host.remove()
    await mount()
    expect(host.querySelector('.td-avatar')).toBeNull()
    app.unmount(); host.remove()
    await mount({ configSource: cfg({ images: ['abc'] }) })            // 形の違う割り当ては無いのと同じ
    expect(host.querySelector('.td-avatar')).toBeNull()
  })

  it('写真の列があれば、帯と0件の行はその列まで広げる', async () => {
    await mount({ configSource: cfg({ images: {}, categories: { トマト: '野菜' } }) })
    expect(host.querySelectorAll('thead th').length).toBe(3)
    expect(host.querySelector('tr.group-header-row td').getAttribute('colspan')).toBe('3')
  })

  it('数の欄は親が差し替えられる（行を渡す）', async () => {
    await mount({ inventory: { トマト: { qty: 3 } } }, { qty: ({ row: r }) => h('b', { class: 'mine' }, `${r.item}:${r.entry?.qty ?? '-'}`) })
    expect(text(row('トマト').querySelector('.td-qty'))).toBe('トマト:3')
    expect(row('トマト').querySelector('.qty-display')).toBeNull()
  })
})

describe('プレビュー（品目の確認）', () => {
  const pcfg = cfg({ categories: { トマト: '野菜' } })
  it('数の欄に分け先を出し、無ければ「まだ」。非表示の品目に印', async () => {
    await mount({ configSource: pcfg, preview: true, readOnly: true, hiddenItems: ['塩'] })   // 非表示の品目は読み取り専用のときだけ並ぶ
    expect(text(host.querySelector('.th-qty'))).toBe('分け先')
    expect([...row('トマト').querySelectorAll('.preview-group-chip')].map(text)).toEqual(['野菜'])
    expect(text(row('ラップ').querySelector('.preview-group-none'))).toBe('まだ')
    expect(text(row('塩').querySelector('.badge-hidden'))).toBe('非表示')
    expect(row('トマト').querySelector('.badge-hidden')).toBeNull()
  })

  it('分け先は今の並べ方のグループ（導線・並び替え）', async () => {
    await mount({ configSource: cfg({ axisNames: ['場所', ''], tagsA: { 塩: ['棚', '冷蔵'] }, axisGroupsA: ['冷蔵', '棚'], axisGroupsR: ['入口'], tagsR: { トマト: ['入口'] } }), preview: true })
    expect([...row('トマト').querySelectorAll('.preview-group-chip')].map(text)).toEqual(['入口'])
    await click([...host.querySelectorAll('.seg-btn')].find(b => b.textContent.includes('場所')))
    const t = host.querySelector('.th-toggle'); if (t.getAttribute('aria-expanded') !== 'true') await click(host.querySelector('thead tr'))
    expect([...row('塩').querySelectorAll('.preview-group-chip')].map(text)).toEqual(['棚', '冷蔵'])
  })

  it('数の欄を親が差し替えたら、分け先は名前の下に出す', async () => {
    await mount({ configSource: pcfg, preview: true }, { qty: () => h('i', 'x') })
    expect(text(host.querySelector('.th-qty'))).toBe('設定')
    expect([...row('トマト').querySelectorAll('.group-hint')].map(text)).toEqual(['野菜'])
    expect(text(row('ラップ').querySelector('.hints-row'))).toBe('まだ')
  })

  it('プレビューでなければ、分け先も非表示の印も出さない', async () => {
    await mount({ configSource: { ...pcfg, lotSizes: { トマト: 6 } }, readOnly: true, hiddenItems: ['塩'] }, { qty: () => h('i', 'x') })
    expect(row('塩').querySelector('.badge-hidden')).toBeNull()
    expect([...row('トマト').querySelectorAll('.prev-hint')].map(text)).toEqual(['ケース入数: 6'])   // 分け先は出さない
    expect(row('ラップ').querySelector('.hints-row')).toBeNull()
  })
})

describe('グループの帯', () => {
  const gcfg = cfg({ categories: { トマト: '野菜', 塩: '野菜', ラップ: '資材' } })
  const band = l => host.querySelector(`tr.group-header-row[data-glabel="${l}"]`)
  it('入った数／件数と進み具合。全部入ったら色を変える', async () => {
    await mount({ configSource: gcfg, inventory: { トマト: { qty: 1 }, ラップ: { qty: 1 } } })
    expect(text(band('野菜').querySelector('.cat-badge'))).toBe('1/2')
    expect(band('野菜').querySelector('.cat-progress-fill').style.width).toBe('50%')
    expect(band('野菜').querySelector('.cat-progress-fill').classList.contains('complete')).toBe(false)
    expect(band('資材').querySelector('.cat-progress-fill').classList.contains('complete')).toBe(true)
    expect(band('野菜').querySelector('td').getAttribute('colspan')).toBe(String(host.querySelectorAll('thead th').length))
  })
  it('プレビューでは件数だけで、進み具合を出さない', async () => {
    await mount({ configSource: gcfg, preview: true })
    expect(text(band('野菜').querySelector('.cat-badge'))).toBe('2')
    expect(band('野菜').querySelector('.cat-progress-track')).toBeNull()
  })
})

describe('並べ替えと絞り込みのボタン', () => {
  it('導線・分類・名前のある並び替えを出す。今の並び替えにだけ ✎、押すと振り分けへ', async () => {
    const { showAxisAssign, axisAssignInitial } = await import('../composables/appMenuState.js')
    showAxisAssign.value = false
    await mount({ configSource: cfg({ axisNames: ['場所', ''], axisGroupsR: ['入口'] }) })
    expect([...host.querySelectorAll('.toolbar .seg-group')[0].querySelectorAll('.seg-btn')].map(b => seen(b).replace('[pencil]', '').trim()))
      .toEqual(['導線', '分類', '場所', '[plus]'])
    const active = () => host.querySelector('.seg-btn.active')
    expect(active().textContent).toContain('導線')
    expect(host.querySelectorAll('.seg-edit').length).toBe(1)
    await click(host.querySelector('.seg-edit'))
    expect(showAxisAssign.value).toBe(true)
    expect(axisAssignInitial.value).toBe(2)
    showAxisAssign.value = false
    await click(button('分類'))
    expect(host.querySelector('.seg-edit')).toBeNull()
    await click([...host.querySelectorAll('.seg-btn')].find(b => b.textContent.includes('場所')))
    await click(host.querySelector('.seg-edit'))
    expect(axisAssignInitial.value).toBe(0)
    showAxisAssign.value = false
  })

  it('並び替えを足すボタンと ✎ は、並び替えを直せる人だけ。空きが無ければ足せない', async () => {
    await mount({ configSource: cfg({ axisNames: ['場所', ''] }), canManageList: false })
    await click([...host.querySelectorAll('.seg-btn')].find(b => b.textContent.includes('場所')))
    expect(host.querySelector('.seg-add')).toBeNull()
    expect(host.querySelector('.seg-edit')).toBeNull()
    app.unmount(); host.remove()
    await mount({ configSource: cfg({ axisNames: ['場所', ''] }), readOnly: true })
    expect(host.querySelector('.seg-add')).toBeNull()
    await click([...host.querySelectorAll('.seg-btn')].find(b => b.textContent.includes('場所')))
    expect(host.querySelector('.seg-edit')).toBeNull()                 // 読み取り専用では直せない
    app.unmount(); host.remove()
    await mount({ configSource: cfg({ axisNames: ['場所', '仕入先'] }) })
    expect(host.querySelector('.seg-add')).toBeNull()
  })

  it('絞り込みの言葉は発注では確認済み／未確認。プレビューでは出さない。親が差し替えられる', async () => {
    await mount({ orderMode: true, orderMap: {} })
    expect([...host.querySelectorAll('.toolbar .seg-group')[1].querySelectorAll('.seg-btn')].map(text)).toEqual(['すべて', '確認済み', '未確認'])
    app.unmount(); host.remove()
    await mount({ preview: true })
    expect(host.querySelectorAll('.toolbar .seg-group').length).toBe(1)
    app.unmount(); host.remove()
    await mount({}, { filters: () => h('div', { class: 'my-filters' }) })
    expect(host.querySelector('.toolbar .my-filters')).not.toBeNull()
    expect(button('入力済み')).toBeUndefined()
  })
})

describe('件数と0件のとき', () => {
  it('入った件数／全体。発注は「確認済み」。押せるときは押すと知らせる。プレビュー・見出しなしでは出さない', async () => {
    await mount({ inventory: { トマト: { qty: 1 } } })
    expect(text(host.querySelector('.progress'))).toBe('1 / 3 件入力済み')
    expect(host.querySelector('button.progress')).toBeNull()
    app.unmount(); host.remove()
    await mount({ orderMode: true, orderMap: { トマト: { orderQty: 1 } }, progressTappable: true })
    expect(seen(host.querySelector('button.progress-tap'))).toBe('1 / 3 件確認済み[right]')
    await click(host.querySelector('button.progress-tap'))
    expect(events).toEqual([['progress-tap', undefined]])
    app.unmount(); host.remove()
    await mount({ preview: true })
    expect(host.querySelector('.progress')).toBeNull()
    app.unmount(); host.remove()
    await mount({ hideHeader: true })
    expect(host.querySelector('.section-header')).toBeNull()
    app.unmount(); host.remove()
    await mount({ inventory: { トマト: { qty: 1 } } }, { progress: ({ filled, total }) => h('i', { class: 'p' }, `${filled}-${total}`) })
    expect(text(host.querySelector('.section-header .p'))).toBe('1-3')
  })

  it('0件のときの言葉（品目なし・入力済みなし・全部入った）', async () => {
    await mount({ configSource: cfg({ order: [] }) })
    expect(text(host.querySelector('.empty-cell'))).toBe('上のフォームから品目を追加してください')
    expect(host.querySelector('.empty-cell').getAttribute('colspan')).toBe(String(host.querySelectorAll('thead th').length))
    app.unmount(); host.remove()
    await mount()
    await click(button('入力済み'))
    expect(text(host.querySelector('.empty-cell'))).toBe('入力済みの品目がありません')
    app.unmount(); host.remove()
    await mount({ inventory: { トマト: { qty: 1 }, 塩: { qty: 1 }, ラップ: { qty: 1 } } })
    await click(button('未入力'))
    expect(text(host.querySelector('.empty-cell'))).toBe('すべての品目が入力済みです')
    app.unmount(); host.remove()
    await mount({ orderMode: true, orderMap: {} })
    await click(button('確認済み'))
    expect(text(host.querySelector('.empty-cell'))).toBe('確認済みの品目がありません')
    app.unmount(); host.remove()
    await mount({ itemFilter: () => false })
    expect(text(host.querySelector('.empty-cell'))).toBe('品目がありません')
  })
})
