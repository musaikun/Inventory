/**
 * 取り込んだ後の棚卸カードが「組み上がる」全画面プレビュー。
 *
 * 初回は最後まで組み上げて自分で閉じ、2回目以降はいま決めた項目だけを短く見せる。
 * 触ったら止めて居座る。「プレビュー」から開いたときは居座って並べ替えを触れる。
 */
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { createApp, h, nextTick, reactive } from 'vue'
import Preview from './ImportBuildPreview.vue'

const FIELDS = [
  { key: 'name', label: '品目名' }, { key: 'code', label: '商品コード' }, { key: 'unit', label: '単位' },
  { key: 'price', label: '単価' }, { key: 'category', label: '分類' }, { key: 'axisA', label: '置き場' },
  { key: 'axisB', label: '仕入先' }, { key: 'lotSize', label: '入数' },
]
const ROWS = [
  { name: 'りんご', code: 'A1', unit: '個', price: 120, category: '果物', axisA: '冷蔵', axisB: '', lotSize: 6 },
  { name: 'いちご', code: 'A2', unit: 'パック', price: 400, category: '野菜', axisA: '', axisB: '', lotSize: '' },
]

let app = null
let host = null
let props = null
let events = null

function mount(over = {}) {
  host = document.createElement('div')
  document.body.appendChild(host)
  events = { close: 0, stay: 0 }
  props = reactive({ rows: ROWS, fields: FIELDS, ...over })
  app = createApp({
    render: () => h(Preview, { ...props, onClose: () => { events.close++ }, onStay: () => { events.stay++ } }),
  })
  app.mount(host)
}

const all = (sel) => [...host.querySelectorAll(sel)]
const text = (sel) => host.querySelector(sel)?.textContent.replace(/\s+/g, ' ').trim()
const heads = () => all('thead th').map(t => t.textContent)
const names = () => all('.nm').map(e => e.textContent)
const tab = (label) => all('.bpv-seg').find(b => b.textContent === label)

let reduce = false
beforeEach(() => {
  vi.useFakeTimers()
  reduce = false
  window.matchMedia = vi.fn(() => ({ matches: reduce }))
})
afterEach(() => {
  app?.unmount(); host?.remove()
  app = null; host = null
  vi.useRealTimers()
})

describe('居座る（プレビューから開いた）', () => {
  beforeEach(() => mount({ mode: 'stay' }))

  it('全部の列を出し、閉じるボタンで閉じる。自分では閉じない', async () => {
    expect(text('.bpv-t')).toBe('取り込んだ後の棚卸カード')
    expect(heads()).toEqual(['コード', '品目', '分け先', '単価'])
    expect(host.querySelector('.bpv-tap')).toBeNull()
    vi.advanceTimersByTime(10000)
    expect(events.close).toBe(0)
    host.querySelector('.bpv-x').click()
    expect(events.close).toBe(1)
  })

  it('並べ替えの札は取込順・分類・置き場・五十音（値の無い軸は出さない）', () => {
    expect(all('.bpv-seg').map(b => b.textContent)).toEqual(['取込順', '分類', '置き場', '五十音'])
    expect(host.querySelector('.bpv-sorts').classList.contains('locked')).toBe(false)
    expect(tab('取込順').classList.contains('on')).toBe(true)
  })

  it('札を押すと並べ替える', async () => {
    expect(names()).toEqual(['りんご', 'いちご'])
    tab('五十音').click(); await nextTick()
    expect(names()).toEqual(['いちご', 'りんご'])
    tab('分類').click(); await nextTick()
    expect(names()).toEqual(['りんご', 'いちご'])          // 果物 < 野菜
    tab('置き場').click(); await nextTick()
    expect(names()).toEqual(['いちご', 'りんご'])          // '' < 冷蔵
    expect(tab('置き場').classList.contains('on')).toBe(true)
  })

  it('品目の下に分類・単位・入数を、分け先に軸の値か「まだ」を出す', () => {
    const tr = all('tbody tr')
    expect([...tr[0].querySelectorAll('.hint')].map(e => e.textContent)).toEqual(['果物', '単位: 個', '入数: 6'])
    expect([...tr[1].querySelectorAll('.hint')].map(e => e.textContent)).toEqual(['野菜', '単位: パック'])
    expect([...tr[0].querySelectorAll('.pgchip')].map(e => e.textContent)).toEqual(['冷蔵'])
    expect(tr[1].querySelector('.pgnone').textContent).toBe('まだ')
    expect(tr[0].querySelector('.c-code').textContent).toBe('A1')
    expect(tr[0].querySelector('.c-amt').textContent).toBe('120')
  })

  it('項目に無い値は札にしない・空の分類は出さない', () => {
    app.unmount(); host.remove()
    mount({ mode: 'stay', fields: FIELDS.filter(f => f.key !== 'category'), rows: [{ ...ROWS[0], category: '' }, ROWS[1]] })
    expect(all('.bpv-seg').map(b => b.textContent)).toEqual(['取込順', '置き場', '五十音'])
    app.unmount(); host.remove()
    mount({ mode: 'stay', rows: [{ ...ROWS[0], category: '' }] })
    expect(all('.hint').map(e => e.textContent)).toEqual(['単位: 個', '入数: 6'])
  })

  it('Escape で閉じる', () => {
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(events.close).toBe(1)
  })

  it('並べていた札が消えたら取込順に戻す', async () => {
    tab('分類').click(); await nextTick()
    props.rows = ROWS.map(r => ({ ...r, category: '' }))
    await nextTick(); await nextTick()
    expect(all('.bpv-seg').map(b => b.textContent)).toEqual(['取込順', '置き場', '五十音'])
    expect(tab('取込順').classList.contains('on')).toBe(true)
  })
})

describe('件数', () => {
  it('全件数と、先頭だけを見せていることを出す', () => {
    mount({ mode: 'stay', total: 1234 })
    expect(text('.bpv-foot')).toBe('1,234件が入ります （先頭2件を表示）')
  })

  it('全件を見せているときは件数だけ', () => {
    mount({ mode: 'stay' })
    expect(text('.bpv-foot')).toBe('2件が入ります')
  })
})

describe('組み上がる（初めての取込）', () => {
  it('品目名だけから始めて、項目を順に嵌め、組み上がったら少し置いて閉じる', async () => {
    mount()
    await nextTick()
    expect(text('.bpv-t')).toBe('取り込んだ後の棚卸カード')
    expect(heads()).toEqual(['品目'])
    expect(text('.bpv-tap')).toBe('触ると止まります')
    expect(host.querySelector('.bpv-sorts').classList.contains('locked')).toBe(true)

    tab('五十音').click(); await nextTick()          // 組み上がり中は並べ替えない
    expect(names()).toEqual(['りんご', 'いちご'])

    vi.advanceTimersByTime(360); await nextTick()       // 1つ目（コード）
    expect(heads()).toEqual(['コード', '品目'])
    expect(host.querySelector('.c-code span').className).toBe('asm')
    vi.advanceTimersByTime(300); await nextTick()       // 単位
    vi.advanceTimersByTime(300); await nextTick()       // 単価
    expect(heads()).toEqual(['コード', '品目', '単価'])
    // 列は6つまで（code unit price category axisA lotSize）。最後が嵌まって 620ms で全部出す
    vi.advanceTimersByTime(300 * 3 + 620 - 1); await nextTick()
    expect(heads()).toEqual(['コード', '品目', '分け先', '単価'])
    expect(all('tbody tr')[0].querySelector('.hint.asm:last-child').textContent).toBe('入数: 6')   // 6つ目は入数（値の無い軸は飛ばす）
    expect(host.querySelector('.c-code span').className).toBe('asm')
    vi.advanceTimersByTime(1); await nextTick()
    expect(host.querySelector('.c-code span').className).toBe('')
    vi.advanceTimersByTime(1499)
    expect(events.close).toBe(0)
    vi.advanceTimersByTime(1)
    expect(events.close).toBe(1)
  })

  it('触ると止めて居座り、もう閉じない', async () => {
    mount()
    vi.advanceTimersByTime(400); await nextTick()
    host.querySelector('.bpv').dispatchEvent(new Event('pointerdown'))
    await nextTick()
    expect(events.stay).toBe(1)
    expect(heads()).toEqual(['コード', '品目', '分け先', '単価'])
    expect(host.querySelector('.bpv-x')).not.toBeNull()
    host.querySelector('.bpv').dispatchEvent(new Event('pointerdown'))
    expect(events.stay).toBe(1)
    vi.advanceTimersByTime(10000)
    expect(events.close).toBe(0)
  })

  it('閉じる前に画面が消えたら、時計を残さない', () => {
    mount()
    expect(vi.getTimerCount()).toBeGreaterThan(0)
    app.unmount(); app = null
    expect(vi.getTimerCount()).toBe(0)
  })

  it('嵌める項目は6つまで（7つ目は最後にまとめて出す）', () => {
    mount({ rows: ROWS.map(r => ({ ...r, axisB: '業者' })) })
    vi.advanceTimersByTime(360 + 5 * 300 + 620 + 1500 - 1)
    expect(events.close).toBe(0)
    vi.advanceTimersByTime(1)
    expect(events.close).toBe(1)
  })
})

describe('2回目以降（いま決めた項目だけ）', () => {
  it('決めた項目の名前を題にし、その項目だけ嵌めて早く閉じる', async () => {
    mount({ filled: 'price' })
    await nextTick()
    expect(text('.bpv-t')).toBe('単価が入りました')
    expect(heads()).toEqual(['品目'])
    vi.advanceTimersByTime(360); await nextTick()
    expect(heads()).toEqual(['品目', '単価'])
    vi.advanceTimersByTime(620); await nextTick()
    expect(heads()).toEqual(['コード', '品目', '分け先', '単価'])
    vi.advanceTimersByTime(1500)
    expect(events.close).toBe(1)
  })

  it('品目名を決めたときは嵌めるものが無いので、すぐ全部出して閉じる', async () => {
    mount({ filled: 'name' })
    vi.advanceTimersByTime(620); await nextTick()
    expect(heads()).toEqual(['コード', '品目', '分け先', '単価'])
    vi.advanceTimersByTime(1499)
    expect(events.close).toBe(0)
    vi.advanceTimersByTime(1)
    expect(events.close).toBe(1)
  })

  it('題を渡されたらそれを出す', () => {
    mount({ filled: 'price', title: 'レシピ「A」で読みました' })
    expect(text('.bpv-t')).toBe('レシピ「A」で読みました')
  })

  it('知らない項目なら名前は空', () => {
    mount({ filled: 'zzz' })
    expect(text('.bpv-t')).toBe('が入りました')
  })
})

describe('動きを減らす設定', () => {
  it('組み上げずに全部出し、読める間だけ置いて閉じる', async () => {
    reduce = true
    mount()
    await nextTick()
    expect(heads()).toEqual(['コード', '品目', '分け先', '単価'])
    expect(host.querySelector('.c-code span').className).toBe('')
    vi.advanceTimersByTime(1399)
    expect(events.close).toBe(0)
    vi.advanceTimersByTime(1)
    expect(events.close).toBe(1)
  })
})

describe('「プレビュー」に切り替わったとき', () => {
  it('組み上がりを止めて全部出し、居座る', async () => {
    mount()
    vi.advanceTimersByTime(400); await nextTick()
    props.mode = 'stay'
    await nextTick(); await nextTick()
    expect(heads()).toEqual(['コード', '品目', '分け先', '単価'])
    expect(host.querySelector('.bpv-x')).not.toBeNull()
    vi.advanceTimersByTime(10000)
    expect(events.close).toBe(0)
  })
})
