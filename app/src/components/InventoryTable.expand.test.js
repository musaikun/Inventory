// 全開閉の操作を、表ヘッダーの ▶/▼ に集約したことの回帰。
// 「全て開く」「すべて閉じる」の文字ボタンを2つ出す代わりに、グループ行と同じ記号で
// 状態も兼ねて示す。記号が状態と食い違うと、押した結果が予測できなくなる。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { seen } from '../test-stubs/seen.js'

let app = null
let host = null
let cfg

async function mount(props = {}) {
  const { default: Table } = await import('./InventoryTable.vue')
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({
    render: () => h(Table, { inventory: {}, filledCount: 0, ...props }),
  })
  app.mount(host)
  await nextTick()
  return host
}

const headRow = () => host.querySelector('thead tr')
const arrow = () => seen(host.querySelector('.th-arrow'))
const groupArrows = () => [...host.querySelectorAll('.cat-arrow')].map(seen)
async function clickHead() {
  headRow().dispatchEvent(new MouseEvent('click', { bubbles: true }))
  await nextTick()
}

beforeEach(async () => {
  localStorage.clear()
  vi.resetModules()
  const { useConfig } = await import('../composables/useConfig.js')
  cfg = useConfig()
  cfg.setEmptyList()
  cfg.addItem('トマト', 120, '野菜', '個')
  cfg.addItem('豚バラ', 800, '肉', 'kg')
  // グループが3つまでなら最初から開く（下の describe）。ここは「畳んだ状態から」の
  // 回帰なので、4グループにして従来どおり閉じた状態から始める
  cfg.addItem('コーラ', 90, 'ドリンク', '本')
  cfg.addItem('洗剤', 300, '消耗品', '本')
})
afterEach(() => {
  app?.unmount(); host?.remove()
  app = null; host = null
})

describe('InventoryTable — 全開閉', () => {
  it('文字ボタンを持たない', async () => {
    await mount()
    const labels = [...host.querySelectorAll('button')].map(b => b.textContent.trim())
    expect(labels).not.toContain('全て開く')
    expect(labels).not.toContain('すべて閉じる')
  })

  it('ヘッダーの記号がグループの開閉状態を示す', async () => {
    await mount()
    expect(arrow()).toBe('[right]')             // 既定は閉じている
    expect(groupArrows().every(a => a === '[right]')).toBe(true)

    await clickHead()
    expect(arrow()).toBe('[down]')
    expect(groupArrows().every(a => a === '[down]')).toBe(true)   // 全グループが開く

    await clickHead()
    expect(arrow()).toBe('[right]')
    expect(groupArrows().every(a => a === '[right]')).toBe(true)   // 全グループが閉じる
  })

  // 行そのものは button にしない（中の拡大ボタンと入れ子になる・名前が見える文字と食い違う → axe）。「品目」の button が受ける
  const toggle = () => host.querySelector('thead button.th-toggle')
  it('支援技術にも開閉状態を伝える', async () => {
    await mount()
    expect(headRow().getAttribute('role')).toBeNull()
    expect(toggle().getAttribute('aria-expanded')).toBe('false')
    expect(toggle().getAttribute('aria-label')).toBe('品目をすべて開く')
    await clickHead()
    expect(toggle().getAttribute('aria-expanded')).toBe('true')
    expect(toggle().getAttribute('aria-label')).toBe('品目をすべて閉じる')
  })

  it('キーボードでも操作できる（button の click が行へ届いて1回だけ開閉する）', async () => {
    await mount()
    toggle().click()
    await nextTick()
    expect(arrow()).toBe('[down]')
    toggle().click()
    await nextTick()
    expect(arrow()).toBe('[right]')
  })

  it('数量・金額の見出しは元の位置に残る', async () => {
    await mount()
    expect(host.querySelector('.th-qty').textContent).toContain('数量')
    // 単価があるので金額列も出る
    expect(host.querySelector('.th-amount')).not.toBeNull()
  })

  it('並べ替えを切り替えても、記号と実際の開閉が食い違わない', async () => {
    // 軸を用意して「ジャンル」以外の並べ替えを出す
    cfg.setAxisName(0, '保管場所')
    cfg.setItemTag('トマト', 0, '冷蔵')
    cfg.setItemTag('豚バラ', 0, '冷凍')
    cfg.setItemTag('コーラ', 0, '常温')
    cfg.setItemTag('洗剤', 0, '倉庫')
    await mount()
    await clickHead()
    expect(arrow()).toBe('[down]')

    const axisBtn = [...host.querySelectorAll('.seg-btn')].find(b => b.textContent.includes('保管場所'))
    axisBtn.dispatchEvent(new MouseEvent('click', { bubbles: true }))
    await nextTick()

    // 並べ替えごとに開閉を持つので、切り替えた直後は閉じた状態＝記号も ▶
    expect(arrow()).toBe('[right]')
    expect(groupArrows().every(a => a === '[right]')).toBe(true)
  })
})

// グループが少ない店・入れた直後の行が、畳まれたまま見えない状態を作らない（User 2026-11-13）
describe('InventoryTable — 最初から開く・入れた行を見せる', () => {
  async function mountWithRef(props = {}) {
    const { default: Table } = await import('./InventoryTable.vue')
    host = document.createElement('div')
    document.body.appendChild(host)
    let table = null
    app = createApp({ render: () => h(Table, { inventory: {}, filledCount: 0, ...props, ref: r => { table = r } }) })
    app.mount(host)
    await nextTick()
    return () => table
  }
  const visibleItems = () => [...host.querySelectorAll('tr.item-row')].filter(tr => tr.style.display !== 'none').map(tr => tr.dataset.item)

  it('グループが3つまでなら最初から開いている', async () => {
    cfg.setEmptyList()
    cfg.addItem('トマト', 120, '野菜', '個')
    cfg.addItem('豚バラ', 800, '肉', 'kg')
    await mount()
    expect(groupArrows().every(a => a === '[down]')).toBe(true)
    expect(visibleItems()).toEqual(expect.arrayContaining(['トマト', '豚バラ']))
  })

  it('人が畳んだあとは、勝手に開き直さない', async () => {
    cfg.setEmptyList()
    cfg.addItem('トマト', 120, '野菜', '個')
    await mount()
    await clickHead()                       // 全部閉じる
    expect(groupArrows().every(a => a === '[right]')).toBe(true)
    cfg.addItem('豚バラ', 800, '肉', 'kg')  // グループが増えても（まだ3つ以下）開かない
    await nextTick()
    expect(groupArrows().every(a => a === '[right]')).toBe(true)
  })

  it('4グループ以上は畳んで始まり、revealItem でその品目のグループだけ開く', async () => {
    const table = await mountWithRef()
    expect(visibleItems()).toEqual([])
    table().revealItem('コーラ')
    await nextTick()
    expect(visibleItems()).toEqual(['コーラ'])
  })

  it('hideProgress では帯に件数だけを出す（0/1 と出さない）', async () => {
    await mount({ hideProgress: true })
    const badges = [...host.querySelectorAll('.cat-badge')].map(seen)
    expect(badges.length).toBeGreaterThan(0)
    expect(badges.every(b => /^\d+$/.test(b))).toBe(true)
    expect(host.querySelector('.cat-progress-track')).toBeNull()
  })

  it('openStateKey があれば、開閉を再読み込みのあとも戻す。別のセッションには持ち越さない', async () => {
    sessionStorage.clear()
    const table = await mountWithRef({ openStateKey: 'sess-1' })
    table().revealItem('コーラ')
    await nextTick()
    expect(visibleItems()).toEqual(['コーラ'])
    app.unmount(); host.remove()

    await mount({ openStateKey: 'sess-1' })      // 読み込み直し
    expect(visibleItems()).toEqual(['コーラ'])
    app.unmount(); host.remove()

    await mount({ openStateKey: 'sess-2' })      // 別の棚卸
    expect(visibleItems()).toEqual([])
  })

  it('少ないグループを人が畳んだことも覚える（読み込み直しで勝手に開かない）', async () => {
    sessionStorage.clear()
    cfg.setEmptyList()
    cfg.addItem('トマト', 120, '野菜', '個')
    await mount({ openStateKey: 'sess-1' })
    await clickHead()                            // 全部閉じる
    app.unmount(); host.remove()
    await mount({ openStateKey: 'sess-1' })
    expect(groupArrows().every(a => a === '[right]')).toBe(true)
  })
})
