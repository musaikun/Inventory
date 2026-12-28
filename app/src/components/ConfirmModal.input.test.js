// 数量シート（ConfirmModal）の入力と送信。
// テンキー・キーボード・足し算のボタン・単位・単位の注意・確定の中身・前後送り・
// 横のスワイプ・編集の保存・未入力に戻す・非表示の候補・備考を、画面から確かめる。
// 1枚に収める構造は ConfirmModal.layout.test.js が見る。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { seen } from '../test-stubs/seen.js'

let app = null
let host = null
let ev

async function mount(props = {}) {
  const { default: Modal } = await import('./ConfirmModal.vue')
  host = document.createElement('div')
  document.body.appendChild(host)
  ev = { confirm: [], cancel: 0, revert: [], flag: [], edit: [], nav: [], note: [] }
  app = createApp({
    render: () => h(Modal, {
      ingredient: 'トマト',
      initialUnit: '本',
      ...props,
      onConfirm: p => ev.confirm.push(p),
      onCancel: () => { ev.cancel++ },
      onRevert: v => ev.revert.push(v),
      'onToggle-flag': v => ev.flag.push(v),
      'onEdit-save': p => ev.edit.push(p),
      onNavigate: p => ev.nav.push(p),
      onNote: t => ev.note.push(t),
    }),
  })
  app.mount(host)
  await nextTick()
}

const $ = sel => host.querySelector(sel)
const display = () => $('.qty-display').textContent.trim()
const button = label => [...host.querySelectorAll('button')].find(b => b.textContent.trim() === label || b.getAttribute('aria-label') === label)
async function tap(...labels) {
  for (const l of labels) {
    const b = button(l)
    if (!b) throw new Error(`button not found: ${l}`)
    b.click()
    await nextTick()
  }
}
async function key(k, target = document.body) {
  const e = new KeyboardEvent('keydown', { key: k, bubbles: true, cancelable: true })
  target.dispatchEvent(e)
  await nextTick()
  return e
}
async function touch(type, x, y) {
  const e = new Event(type, { bubbles: true })
  Object.defineProperty(e, 'changedTouches', { value: [{ clientX: x, clientY: y }] })
  $('.modal-sheet').dispatchEvent(e)
  await nextTick()
}

beforeEach(() => { localStorage.clear() })
afterEach(() => {
  app?.unmount(); host?.remove()
  app = null; host = null
  vi.resetModules()
})

describe('テンキー', () => {
  it('数字を続けて打つ。0 の後は置き換える。小数点は1つだけ', async () => {
    await mount()
    expect(display()).toBe('—')
    await tap('0', '7')
    expect(display()).toBe('7')
    await tap('.', '5', '.')
    expect(display()).toBe('7.5')
  })

  it('空で小数点を打つと 0. から始める', async () => {
    await mount()
    await tap('.')
    expect(display()).toBe('0.')
  })

  it('⌫ は1文字ずつ消し、C は全部消す', async () => {
    await mount()
    await tap('1', '2', '3', '1文字消す')
    expect(display()).toBe('12')
    await tap('1文字消す', '1文字消す')
    expect(display()).toBe('—')
    await tap('4', '5', 'C')
    expect(display()).toBe('—')
  })

  it('前の数が入っていれば、そこから打ち足す', async () => {
    await mount({ initialQty: 3 })
    expect(display()).toBe('3')
    await tap('2')
    expect(display()).toBe('32')
  })
})

describe('足し算のボタン', () => {
  it('+0.1・+0.5・+1・+5・+10 を並べ、今の数に足す（小数の誤差を残さない）', async () => {
    await mount()
    const labels = [...host.querySelectorAll('.preset-btn')].map(b => b.textContent.trim())
    expect(labels).toEqual(['+0.1', '+0.5', '+1', '+5', '+10'])
    await tap('+0.1', '+0.1', '+0.1')
    expect(display()).toBe('0.3')
    await tap('+10')
    expect(display()).toBe('10.3')
  })
})

describe('キーボード', () => {
  it('数字・小数点・Backspace・Delete', async () => {
    await mount()
    await key('1'); await key('2'); await key('.'); await key('5')
    expect(display()).toBe('12.5')
    const e = await key('Backspace')
    expect(e.defaultPrevented).toBe(true)
    expect(display()).toBe('12.')
    await key('Delete')
    expect(display()).toBe('—')
    await key('a')
    expect(display()).toBe('—')
  })

  it('Enter で確定、Escape で閉じる', async () => {
    await mount()
    await key('4')
    await key('Enter')
    expect(ev.confirm).toHaveLength(1)
    expect(ev.confirm[0].qty).toBe(4)
    await key('Escape')
    expect(ev.cancel).toBe(1)
  })

  it('文字の欄では数字を奪わず、Enter と Escape だけ受ける', async () => {
    await mount({ isEdit: true, initialQty: 2 })
    const name = $('.edit-name-input')
    await key('7', name)
    expect(display()).toBe('2')
    // 編集の Enter は保存。数の確定（confirm）を出すと、編集のつもりで棚卸の数が入る（User 2026-12-20）
    await key('Enter', name)
    expect(ev.edit).toHaveLength(1)
    expect(ev.edit[0]).toMatchObject({ originalName: 'トマト', name: 'トマト', qty: 2 })
    expect(ev.confirm).toEqual([])
    await key('Escape', name)
    expect(ev.cancel).toBe(1)
  })

  it('編集では欄の外で押した Enter も保存', async () => {
    await mount({ isEdit: true })
    await key('Enter')
    expect(ev.edit).toHaveLength(1)
    expect(ev.confirm).toEqual([])
  })

  it('閉じたらキーの受け口を外す', async () => {
    await mount()
    const spy = vi.spyOn(document, 'removeEventListener')
    app.unmount()
    app = null
    expect(spy.mock.calls.some(c => c[0] === 'keydown')).toBe(true)
    spy.mockRestore()
  })
})

describe('確定', () => {
  it('打った数・単位・ジャンルを返す', async () => {
    await mount({ initialCategory: '野菜', initialUnit: '本' })
    await tap('8', '確定')
    expect(ev.confirm).toEqual([{ ingredient: 'トマト', qty: 8, unit: '本', category: '野菜', isAdd: false, isNew: false }])
  })

  it('何も打たずに確定すると、変えずに閉じる', async () => {
    await mount()
    await tap('確定')
    expect(ev.confirm).toEqual([])
    expect(ev.cancel).toBe(1)
  })

  it('新規登録は数が空でも名前だけ登録できる', async () => {
    await mount({ isNew: true })
    expect($('.new-item-notice')).toBeTruthy()
    await tap('新規登録')
    expect(ev.confirm).toEqual([{ ingredient: 'トマト', qty: null, unit: '本', category: '', isAdd: false, isNew: true }])
  })

  it('負の数で開いていたら確定せず、欄を赤くする', async () => {
    await mount({ initialQty: -1, canNext: true })
    await tap('確定')
    expect(ev.confirm).toEqual([])
    expect(ev.cancel).toBe(0)
    expect($('.qty-display').classList.contains('error')).toBe(true)
    $('.name-nav.next').click()
    expect(ev.nav).toEqual([])
    await tap('1')
    expect($('.qty-display').classList.contains('error')).toBe(false)
  })

  it('ジャンルの前後の空白は落とす', async () => {
    await mount({ initialCategory: ' 野菜 ' })
    await tap('1', '確定')
    expect(ev.confirm[0].category).toBe('野菜')
  })

  it('新規登録で数が空のまま「後で」なら、登録せずに閉じる', async () => {
    await mount({ isNew: true })
    await tap('後で')
    expect(ev.flag).toEqual([true])
    expect(ev.confirm).toEqual([])
    expect(ev.cancel).toBe(1)
  })

  it('「0.」のような途中の数でも数として読む', async () => {
    await mount()
    await tap('.', '確定')
    expect(ev.confirm[0].qty).toBe(0)
  })

  it('入力済みで数を打つと、上書きと足すを選べる', async () => {
    await mount({ existing: { qty: 2, unit: '本', enteredBy: '佐藤' } })
    expect($('.dup-warn').textContent).toContain('いまの数：2本')
    expect($('.dup-entered-by').textContent).toContain('佐藤')
    await tap('5')
    $('.choose-add').click()
    $('.choose-over').click()
    await nextTick()
    expect(ev.confirm.map(p => [p.qty, p.isAdd])).toEqual([[5, true], [5, false]])
    expect([...host.querySelectorAll('.actions .btn')].map(b => b.textContent.trim())).toEqual(['キャンセル', '後で'])
  })

  it('入力済みなら「未入力に戻す」を出す', async () => {
    await mount({ existing: { qty: 2, unit: '本' } })
    await tap('未入力に戻す')
    expect(ev.revert).toEqual([null])
  })

  it('入力済みでなければ「未入力に戻す」は出さない', async () => {
    await mount()
    expect($('.btn-undo-entry')).toBeNull()
  })

  it('キャンセルと外側のタップで閉じる', async () => {
    await mount()
    await tap('キャンセル')
    $('.modal-overlay').dispatchEvent(new MouseEvent('click', { bubbles: true }))
    expect(ev.cancel).toBe(2)
  })
})

describe('単位', () => {
  it('ロックされた単位は選べない（バッジ）', async () => {
    await mount({ unitLocked: true })
    expect($('.unit-locked-badge').textContent).toContain('本')
    expect($('select.field-select')).toBeNull()
  })

  it('編集ならロックされていても選べる', async () => {
    await mount({ unitLocked: true, isEdit: true })
    expect($('.unit-locked-badge')).toBeNull()
    expect($('select.field-select').value).toBe('本')
  })

  it('選んだ単位で確定し、最近使った単位として先頭に回す', async () => {
    await mount()
    const sel = $('select.field-select')
    sel.value = 'kg'
    sel.dispatchEvent(new Event('change'))
    await nextTick()
    await tap('3', '確定')
    expect(ev.confirm[0].unit).toBe('kg')
    app.unmount(); host.remove(); vi.resetModules()
    await mount({ initialUnit: '' })
    const opts = [...$('select.field-select').options].map(o => o.value)
    expect(opts[0]).toBe('')
    expect(opts[1]).toBe('kg')
  })

  it('一覧に無い単位は「その他」で手入力。前後の空白は落とす', async () => {
    await mount({ initialUnit: '' })
    const sel = $('select.field-select')
    sel.value = '__custom__'
    sel.dispatchEvent(new Event('change'))
    await nextTick()
    await nextTick()
    const input = $('.custom-input')
    expect(document.activeElement).toBe(input)
    input.value = ' 箱 '
    input.dispatchEvent(new Event('input'))
    await nextTick()
    expect($('select.field-select').value).toBe('__custom__')
    await tap('1', '確定')
    expect(ev.confirm[0].unit).toBe('箱')
  })

  it('一覧に無い単位で開くと、手入力の欄を出す', async () => {
    await mount({ initialUnit: '箱' })
    expect($('.custom-input').value).toBe('箱')
    expect($('select.field-select').value).toBe('__custom__')
  })

  it('一覧の単位を選び直すと手入力の欄を閉じる', async () => {
    await mount({ initialUnit: '箱' })
    const sel = $('select.field-select')
    sel.value = '個'
    sel.dispatchEvent(new Event('change'))
    await nextTick()
    expect($('.custom-input')).toBeNull()
  })
})

describe('単位の注意', () => {
  const cases = [
    ['ml', '5', '5ml は少なすぎませんか？'], ['ml', '10', null],
    ['g', '9', '9g は少なすぎませんか？'], ['g', '10', null],
    ['L', '51', '51L は多すぎませんか？'], ['L', '50', null],
    ['kg', '301', '301kg は多すぎませんか？'], ['kg', '300', null],
    ['本', '9999', null], ['ml', '0', null],
  ]
  for (const [u, q, want] of cases) {
    it(`${q}${u} → ${want ?? '注意なし'}`, async () => {
      await mount({ initialUnit: u })
      await tap(...q.split(''))
      expect($('.unit-warning')?.textContent.trim() ?? null).toBe(want)
    })
  }
})

describe('前後の品目へ送る', () => {
  it('▶ は今の数を添えて次へ、◀ は前へ', async () => {
    await mount({ canNext: true, canPrev: true, initialCategory: 'X' })
    await tap('6')
    $('.name-nav.next').click()
    $('.name-nav.prev').click()
    expect(ev.nav).toEqual([
      { dir: 'next', ingredient: 'トマト', qty: 6, unit: '本', category: 'X', isAdd: false, isNew: false },
      { dir: 'prev', ingredient: 'トマト', qty: 6, unit: '本', category: 'X', isAdd: false, isNew: false },
    ])
  })

  it('空欄なら数は変えずに送る', async () => {
    await mount({ canNext: true })
    $('.name-nav.next').click()
    expect(ev.nav[0].qty).toBeNull()
  })

  it('端では送れない', async () => {
    await mount()
    expect($('.name-nav.next').disabled).toBe(true)
    expect($('.name-nav.prev').disabled).toBe(true)
  })

  it('左へ払うと次、右へ払うと前。払う間は名前を少しずらす', async () => {
    await mount({ canNext: true, canPrev: true })
    await touch('touchstart', 200, 100)
    await touch('touchmove', 100, 100)
    expect($('.name-row').style.transform).toMatch(/^translateX\(-28(\.0+\d*)?px\)$/)
    await touch('touchend', 100, 100)
    expect($('.name-row').style.transform).toBe('')
    await touch('touchstart', 100, 100)
    await touch('touchmove', 300, 100)
    expect($('.name-row').style.transform).toBe('translateX(32px)')
    await touch('touchend', 300, 100)
    expect(ev.nav.map(n => n.dir)).toEqual(['next', 'prev'])
  })

  it('端の品目では払っても送らない', async () => {
    await mount()
    await touch('touchstart', 200, 100)
    await touch('touchend', 50, 100)
    await touch('touchstart', 50, 100)
    await touch('touchend', 200, 100)
    expect(ev.nav).toEqual([])
  })

  it('払いを取り消されたら名前を戻す', async () => {
    await mount({ canNext: true })
    await touch('touchstart', 200, 100)
    await touch('touchmove', 150, 100)
    expect($('.name-row').style.transform).not.toBe('')
    await touch('touchcancel', 150, 100)
    expect($('.name-row').style.transform).toBe('')
    expect(ev.nav).toEqual([])
  })

  it('編集では払っても送らず、ずらさない', async () => {
    await mount({ isEdit: true, canNext: true, canPrev: true })
    await touch('touchstart', 200, 100)
    await touch('touchmove', 100, 100)
    await touch('touchend', 100, 100)
    expect(ev.nav).toEqual([])
  })
})

describe('編集', () => {
  it('名前・数・単位・単価・並び替えの値をまとめて返す（前後の空白は落とす）', async () => {
    await mount({
      isEdit: true, initialQty: 4, initialPrice: 120, initialCategory: '野菜',
      axisNames: ['棚', '仕入先'], initialTagA: '冷蔵', initialTagB: '', existingTagsA: ['冷蔵', '常温'],
    })
    expect($('.sheet-title').textContent).toBe('品目を編集')
    expect($('.name-box')).toBeNull()
    expect(host.querySelectorAll('.genre-row')).toHaveLength(2)
    expect([...host.querySelectorAll('#axisA-list option')].map(o => o.value)).toEqual(['冷蔵', '常温'])
    const name = $('.edit-name-input')
    name.value = ' 完熟トマト '
    name.dispatchEvent(new Event('input'))
    const [price, tagA, tagB] = host.querySelectorAll('.price-input')
    expect(price.value).toBe('120')
    tagB.value = ' 東西 '
    tagB.dispatchEvent(new Event('input'))
    expect(tagA.value).toBe('冷蔵')
    await nextTick()
    await tap('保存')
    expect(ev.edit).toEqual([{
      originalName: 'トマト', name: '完熟トマト', qty: 4, unit: '本', category: '野菜',
      price: '120', tagA: '冷蔵', tagB: '東西',
    }])
  })

  it('名前の無い軸は欄を出さない。単価が無ければ空', async () => {
    await mount({ isEdit: true, axisNames: ['棚', ''] })
    expect(host.querySelectorAll('.genre-row')).toHaveLength(1)
    expect($('.price-row .price-input').value).toBe('')
  })

  it('名前が空なら保存しない', async () => {
    await mount({ isEdit: true })
    const name = $('.edit-name-input')
    name.value = '  '
    name.dispatchEvent(new Event('input'))
    await nextTick()
    await tap('保存')
    expect(ev.edit).toEqual([])
    expect($('.qty-display').classList.contains('error')).toBe(true)
  })

  it('数が空なら null で保存する', async () => {
    await mount({ isEdit: true })
    await tap('保存')
    expect(ev.edit[0].qty).toBeNull()
  })

  it('編集のキャンセルは閉じるだけ', async () => {
    await mount({ isEdit: true })
    await tap('キャンセル')
    expect(ev.cancel).toBe(1)
    expect(ev.edit).toEqual([])
  })
})

describe('名前の行のまわり', () => {
  it('他の人が同じ品目を入力中なら知らせる', async () => {
    await mount({ typingUser: '鈴木' })
    expect($('.typing-user-banner').textContent).toContain('鈴木が入力中…')
  })

  it('履歴は自分の品目の分だけを新しい順に、操作の名前で出す', async () => {
    const t = new Date(2026, 11, 20, 9, 5).getTime()
    await mount({
      auditLog: [
        { id: 1, ingredient: 'トマト', action: 'new', delta: 2, unit: '本', totalQty: 2, timestamp: t, enteredBy: 'A' },
        { id: 2, ingredient: 'なす', action: 'add', delta: 1, unit: '本', totalQty: 1, timestamp: t },
        { id: 3, ingredient: 'トマト', action: 'add', delta: 1, unit: '本', totalQty: 3, timestamp: t },
        { id: 4, ingredient: 'トマト', action: 'overwrite', delta: 5, unit: '本', totalQty: 5, timestamp: t },
        { id: 5, ingredient: 'トマト', action: 'remove', delta: 0, unit: '本', totalQty: 0, timestamp: t },
        { id: 6, ingredient: 'トマト', action: 'flag_recount', delta: 0, unit: '本', totalQty: 0, timestamp: t },
        { id: 7, ingredient: 'トマト', action: 'unflag_recount', delta: 0, unit: '本', totalQty: 0, timestamp: t },
        { id: 8, ingredient: 'トマト', action: 'other', delta: 0, unit: '本', totalQty: 0, timestamp: t },
      ],
    })
    await tap('履歴 7件')
    const rows = [...host.querySelectorAll('.history-row')]
    expect(rows.map(r => r.querySelector('.h-action').textContent)).toEqual(['other', '印 解', '印 付', '削除', '上書', '追加', '登録'])
    expect(rows[3].querySelector('.h-qty').textContent).toBe('—')
    expect(rows[6].querySelector('.h-qty').textContent).toBe('2本')
    expect(rows[6].querySelector('.h-name').textContent).toBe('A')
    expect(rows[5].querySelector('.h-name').textContent).toBe('—')
    expect(rows[6].querySelector('.h-time').textContent).toBe('09:05')
    expect(rows[6].querySelector('.h-total').textContent).toBe('計2本')
    expect(rows[6].querySelector('.h-action').classList.contains('action-new')).toBe(true)
  })

  it('並んでいる品目は非表示の候補にでき、もう一度押すと外す', async () => {
    const { useConfig } = await import('../composables/useConfig.js')
    const cfg = useConfig()
    cfg.setEmptyList()
    cfg.addItem?.('トマト')
    if (!cfg.config.order.includes('トマト')) cfg.config.order.push('トマト')
    await mount()
    const b = $('.hint-cand')
    expect(b.textContent.trim()).toBe('非表示の候補にする')
    expect(b.getAttribute('aria-pressed')).toBe('false')
    b.click(); await nextTick()
    expect(cfg.config.hideCandidates?.['トマト']).toBeTruthy()
    expect(seen($('.hint-cand'))).toBe('非表示の候補 [check]')
    expect($('.hint-cand').classList.contains('on')).toBe(true)
    $('.hint-cand').click(); await nextTick()
    expect(cfg.config.hideCandidates?.['トマト']).toBeFalsy()
  })

  it('一覧に無い品目には候補の印を出さない', async () => {
    await mount({ ingredient: '見知らぬ品目' })
    expect($('.hint-cand')).toBeNull()
  })

  it('備考を書くと品目の備考として返す。編集・新規では備考を出さない', async () => {
    await mount({ note: '前の備考' })
    expect(host.textContent).toContain('前の備考')
    app.unmount(); host.remove()
    await mount({ isNew: true })
    expect(host.textContent).not.toContain('備考')
  })
})
