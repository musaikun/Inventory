/**
 * 列指定の画面（品目リスト）の細部。型を付けて分ける前に、見出しの見当・問いの答え方・
 * 列の付け替え・プレビューへ渡す品目・取込で渡す読み方・レシピの当て方を留める。
 */
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { saveRecipe, fingerprintTable } from '../composables/importRecipes.js'
import { tokenizeCSV } from '../utils/csvParse.js'
import { seen } from '../test-stubs/seen.js'

let app = null, host = null, events = null

async function mount(csvText, props = {}) {
  const { default: Mapper } = await import('./ImportMapper.vue')
  host = document.createElement('div')
  document.body.appendChild(host)
  events = { imported: [], close: 0, back: 0 }
  app = createApp({
    render: () => h(Mapper, {
      csvText, filename: 'shiire.csv', axisNames: ['', ''],
      ...props,
      onImported: (p) => events.imported.push(p),
      onClose: () => { events.close++ },
      onBack: () => { events.back++ },
    }),
  })
  app.mount(host)
  await settle()
}
const settle = async (n = 6) => { for (let i = 0; i < n; i++) await nextTick() }
// Vue は「描いたのと同じミリ秒の click」を、泡立った先の handler（セル → 行）で無視する。
// 描き直した直後に押すと、速い機械でだけ行のタップが届かない。押す前に時計を進める
const fresh = () => new Promise(r => setTimeout(r, 2))
const all = (sel) => [...host.querySelectorAll(sel)]
const text = (sel) => seen(host.querySelector(sel))
const btn = (t) => all('button').find(b => b.textContent.includes(t))
const qRows = () => all('.peek.headerRow .peek-row, .peek.firstItem .peek-row, .peek.field .peek-row')
const tapRow = async (ri) => { await fresh(); qRows()[ri].querySelector('.peek-c').click(); await settle(2) }
const go = async () => { host.querySelector('.imp-next').click(); await settle() }
const headCells = () => all('.peek.mapped .peek-head .peek-c')
const labels = () => headCells().map(e => e.querySelector('.mc-f').textContent.trim())
const srcNames = () => headCells().map(e => e.querySelector('.mc-src').textContent.trim())
const tapCol = async (i) => { await fresh(); headCells()[i].click(); await settle(2) }
const chip = (label) => all('.fbar .fchip').find(b => b.textContent.trim().replaceAll('*', '') === label)
const closePreview = async () => { host.querySelector('.bpv')?.dispatchEvent(new Event('pointerdown')); await settle(); host.querySelector('.bpv-x')?.click(); await settle() }

beforeEach(() => localStorage.clear())
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null })

const HEADED = '商品コード,品名,単位,単価\n1,トマト,個,1800\n2,合計,,\n3,レタス,玉,x'
const BARE = 'タイトル\nトマト,箱,120\nレタス,玉,80'

describe('見出しの行', () => {
  it('見出しらしい行（見出しの語が2つ以上）に見当を付け、選んだ状態で始める', async () => {
    await mount('メモ,単価,x\n品名,単位,単価\nトマト,個,100')
    expect(text('.imp-sub')).toBe('3行')
    expect(qRows().map(r => r.classList.contains('picked'))).toEqual([false, true, false])
    expect(text('.peek-flag.on')).toBe('見出しの行')
    expect(text('.imp-next')).toBe('進む')
  })

  it('選んだ行をもう一度押すと外れ、見当の印だけ残る。外したら「見出しの行なしで進む」', async () => {
    await mount('品名,単位\nトマト,個')
    await tapRow(0)
    expect(qRows()[0].classList.contains('picked')).toBe(false)
    expect(qRows()[0].classList.contains('guess')).toBe(true)
    expect(text('.peek-flag')).toBe('これ？')
    expect(text('.imp-next')).toBe('見出しの行なしで進む')
    await tapRow(1)
    expect(qRows()[1].classList.contains('picked')).toBe(true)
  })

  it('見出しの名前は前後の空白を落とし、名前の無い列は「列N」。同じ項目に当たる列が2つなら先の列', async () => {
    await mount(' 品名 ,商品名,\nトマト,とまと,1')
    await go()
    expect(srcNames()).toEqual(['品名', '商品名', '列3'])
    expect(labels()).toEqual(['品目名', '使わない', '使わない'])
  })

  it('見出しを選んで品目名が当たれば、組み上がりを見せる。当たらなければ見せない', async () => {
    await mount(HEADED)
    await go()
    expect(text('.bpv-t')).toBe('取り込んだ後の棚卸カード')
    app.unmount(); host.remove()
    await mount('いろ,かず\nあか,1')
    await tapRow(0)                    // 見当が無いので、自分で選ぶ
    await go()
    expect(host.querySelector('.bpv')).toBeNull()
    expect(text('.imp-q')).toBe('どの列が「品目名」ですか？')
  })

  it('最初は14行まで見せる', async () => {
    await mount(Array.from({ length: 20 }, (_, i) => `品${i},${i}`).join('\n'))
    expect(qRows()).toHaveLength(14)
  })
})

describe('見出しの無いファイル', () => {
  it('品目名を押した行からデータ。列の名前は付けず、何行目からかを書く', async () => {
    await mount(BARE)
    await go()
    expect(text('.imp-q')).toBe('最初の品目名を選んでください')
    await tapRow(1)
    expect(srcNames()).toEqual(['列1', '列2', '列3'])
    expect(text('.imp-back')).toBe('2行目からデータとして読んでいます ・ 変える')
    expect(text('.imp-count')).toBe('2件が入ります')
  })

  it('「変える」で戻ると、読んでいた行を選んだ状態にする', async () => {
    await mount(HEADED)
    await go()
    btn('変える').click(); await settle()
    expect(qRows().map(r => r.classList.contains('picked'))).toEqual([true, false, false, false])
    await go()
    expect(labels()).toEqual(['商品コード', '品目名', '単位', '単価'])
  })

  it('「変える」で戻ると決めた対応を全部外す', async () => {
    await mount('a,b\nトマト,個')
    await tapRow(0); await go()
    expect(text('.imp-q')).toBe('どの列が「品目名」ですか？')
    await tapRow(1)                     // 品目名＝a 列
    expect(host.querySelector('.imp-q')).toBeNull()
    btn('変える').click(); await settle()
    await go()                          // 同じ行を見出しにして進む
    expect(text('.imp-q')).toBe('どの列が「品目名」ですか？')
  })
})

describe('マッピング面', () => {
  beforeEach(async () => {
    await mount(HEADED)
    await go()
    await closePreview()
  })

  it('使わない列の数と、決まっていない項目を出す', () => {
    expect(text('.imp-unused')).toBe('全部の列を使用中')
    expect(all('.todo .tchip').map(b => b.textContent.trim())).toEqual(['分類', '入数', '規格', '前月実績', '並び替え①（場所など）', '並び替え②（仕入先など）'])
    expect(text('.imp-cap span')).toBe('どの列が何かを決めます')
  })

  it('列を押すと項目を選ばせ、もう一度押すと閉じる', async () => {
    await tapCol(2)
    expect(text('.imp-cap span')).toBe('項目を選んでください')
    expect(headCells()[2].classList.contains('picking')).toBe(true)
    await tapCol(2)
    expect(host.querySelector('.fbar')).toBeNull()
  })

  it('別の項目へ付け替えると、その列にいた項目は外れ、組み上がりで「Xが入りました」', async () => {
    await tapCol(2)
    chip('分類').click(); await settle()
    expect(labels()).toEqual(['商品コード', '品目名', '分類', '単価'])
    expect(text('.imp-unused')).toBe('全部の列を使用中')
    expect(all('.todo .tchip').map(b => b.textContent.trim())).toContain('単位')
    expect(host.querySelector('.fbar')).toBeNull()
    expect(text('.bpv-t')).toBe('分類が入りました')
  })

  it('「使わない」で外すと、使わない列が増える。決まっていない列で押せば閉じるだけ', async () => {
    await tapCol(2)
    chip('使わない').click(); await settle()
    expect(labels()[2]).toBe('使わない')
    expect(text('.imp-unused')).toBe('使わない列 1')
    await tapCol(2)
    chip('使わない').click(); await settle()
    expect(host.querySelector('.fbar')).toBeNull()
  })

  it('決まっていない項目を押してから列を押すと、そこへ入れる。もう一度押せば待つのをやめる', async () => {
    const tchip = (l) => all('.todo .tchip').find(b => b.textContent.trim() === l)
    tchip('入数').click(); await settle(2)
    expect(text('.imp-cap span')).toBe('「入数」に入れる列をタップ')
    expect(tchip('入数').classList.contains('waiting')).toBe(true)
    tchip('入数').click(); await settle(2)
    expect(text('.imp-cap span')).toBe('どの列が何かを決めます')
    tchip('入数').click(); await settle(2)
    await tapCol(0)
    expect(labels()[0]).toBe('入数')
    expect(host.querySelector('.fbar')).toBeNull()
  })

  it('プレビューには品目に見えない行を入れず、単価は円で、読めない単価は空', async () => {
    btn('プレビュー').click(); await settle()
    expect(text('.bpv-t')).toBe('取り込んだ後の棚卸カード')
    expect(all('.bpv .nm').map(e => e.textContent)).toEqual(['トマト', 'レタス'])
    expect(all('.bpv .c-amt span').map(e => e.textContent)).toEqual(['¥1,800', ''])
    expect(text('.imp-count')).toBe('2件が入ります')
  })

  it('取り込むと、見出しの名前つきの読み方と、当たったレシピ（無し）を渡す', async () => {
    host.querySelector('.imp-go').click(); await settle()
    const p = events.imported[0]
    expect(p.csvText).toBe(HEADED)
    expect(p.matchedRecipe).toBeNull()
    expect(p.recipeShape).toEqual({
      kind: 'table', fp: fingerprintTable(tokenizeCSV(HEADED).rows, 0), headerRow: 0, headerNamed: true,
      columns: [
        { field: 'name', col: 1, head: '品名' }, { field: 'unit', col: 2, head: '単位' },
        { field: 'price', col: 3, head: '単価' }, { field: 'code', col: 0, head: '商品コード' },
      ],
    })
  })
})

describe('全部の項目が決まったとき', () => {
  it('決まっていない項目の代わりに、ぜんぶ決まったと書く', async () => {
    await mount('品名,単位,単価,分類,コード,入数,規格,前月,場所,仕入先\nトマト,個,1,野菜,9,1,1,1,上,八百屋')
    await go(); await closePreview()
    expect(all('.todo .fchip').length).toBe(0)
    expect(text('.todo-ok')).toBe('[check] 10項目ぜんぶ決まりました')
  })
})

describe('見出しなしで取り込む読み方', () => {
  it('列の形の指紋で、名前は空で渡す', async () => {
    await mount(BARE)
    await go()
    await tapRow(1)
    host.querySelector('.imp-go').click(); await settle()
    const p = events.imported[0]
    expect(p.headerRow).toBe(0)
    expect(p.headerNamed).toBe(false)
    expect(p.recipeShape.fp).toEqual(fingerprintTable(tokenizeCSV(BARE).rows, -1))
    expect(p.recipeShape.columns).toEqual([{ field: 'name', col: 0, head: '' }])
  })

  it('品目名が決まるまで取り込めない', async () => {
    await mount('いろ,かず\nあか,1')
    await tapRow(0); await go()
    expect(host.querySelector('.imp-go')).toBeNull()
  })
})

describe('件数とプレビューの上限', () => {
  it('件数は全部数え、マッピング面は40行・プレビューは60件まで', async () => {
    await mount('品名\n' + Array.from({ length: 70 }, (_, i) => `品${i}`).join('\n'))
    await tapRow(0); await go()
    await closePreview()
    expect(all('.peek.mapped .peek-row.rest')).toHaveLength(40)
    expect(text('.imp-count')).toBe('70件が入ります')
    btn('プレビュー').click(); await settle()
    expect(all('.bpv .nm')).toHaveLength(60)
    expect(text('.bpv-foot')).toContain('70件が入ります')
  })
})

describe('並び替えの軸', () => {
  it('軸の名前を項目名にし、その名前の見出しに当てる', async () => {
    await mount('品名,冷蔵庫,業者\nトマト,上段,八百屋', { axisNames: ['冷蔵庫', '取引'] })
    await tapRow(0); await go()
    expect(labels()).toEqual(['品目名', '冷蔵庫', '取引'])
  })
})

describe('レシピ', () => {
  const rows = (csv) => tokenizeCSV(csv).rows

  it('先頭の数行が飾りでも、見出しの行を探して当てる', async () => {
    const csv = '仕入先A\n2026/06\n商品名,単位,仕入単価\nトマト,個,20'
    saveRecipe({ name: 'A', kind: 'table', fp: fingerprintTable(rows(csv), 2), headerRow: 2, headerNamed: true,
      columns: [{ field: 'name', col: 0, head: '商品名' }] })
    await mount(csv)
    expect(text('.imp-recipe-t')).toBe('レシピ「A」で読みました')
    expect(text('.bpv-t')).toBe('レシピ「A」で読みました')
    expect(text('.imp-back')).toBe('3行目を見出しとして読んでいます ・ 変える')
  })

  it('見出しの無い読み方も当てる（どの行からデータかも覚えている）', async () => {
    await mount(BARE)
    await go(); await tapRow(1)
    host.querySelector('.imp-go').click(); await settle()
    const shape = events.imported[0].recipeShape
    app.unmount(); host.remove()
    saveRecipe({ ...shape, name: '紙' })
    await mount(BARE)
    expect(text('.imp-recipe-t')).toBe('レシピ「紙」で読みました')
    expect(text('.imp-count')).toBe('2件が入ります')
  })

  it('レシピの列は、見出しから当て直さない', async () => {
    const csv = '商品名,品名\nトマト,とまと'
    saveRecipe({ name: 'B', kind: 'table', fp: fingerprintTable(rows(csv), 0), headerRow: 0, headerNamed: true,
      columns: [{ field: 'name', col: 1, head: '品名' }] })
    await mount(csv)
    await closePreview()
    expect(labels()).toEqual(['使わない', '品目名'])
  })

  it('レシピに無い項目は、見出しの名前から当てる', async () => {
    saveRecipe({ name: 'E', kind: 'table', fp: fingerprintTable(rows(HEADED), 0), headerRow: 0, headerNamed: true,
      columns: [{ field: 'name', col: 1, head: '品名' }] })
    await mount(HEADED)
    await closePreview()
    expect(labels()).toEqual(['商品コード', '品目名', '単位', '単価'])
  })

  it('「使わない」で外すと見当を選び直し、組み上がりを閉じる', async () => {
    saveRecipe({ name: 'C', kind: 'table', fp: fingerprintTable(rows(HEADED), 0), headerRow: 0, headerNamed: true,
      columns: [{ field: 'name', col: 1, head: '品名' }] })
    await mount(HEADED)
    btn('使わない').click(); await settle()
    expect(host.querySelector('.bpv')).toBeNull()
    expect(qRows()[0].classList.contains('picked')).toBe(true)
  })

  it('納品・過去の棚卸のために保存したレシピは、品目リストには当てない', async () => {
    for (const kind of ['delivery', 'stocktake']) {
      localStorage.clear()
      saveRecipe({ name: kind, for: kind, kind: 'table', fp: fingerprintTable(rows(HEADED), 0), headerRow: 0,
        headerNamed: true, columns: [{ field: 'name', col: 0, head: '商品コード' }] })
      await mount(HEADED)
      expect(host.querySelector('.imp-recipe-t')).toBeNull()
      expect(qRows().length).toBe(4)          // いつもの問い（見出しの行）から
      app.unmount(); host.remove()
    }
    saveRecipe({ name: '品目', for: 'items', kind: 'table', fp: fingerprintTable(rows(HEADED), 0), headerRow: 0,
      headerNamed: true, columns: [{ field: 'name', col: 1, head: '品名' }] })
    await mount(HEADED)
    expect(text('.imp-recipe-t')).toBe('レシピ「品目」で読みました')
  })

  it('レシピの入口から来て当たらなければ、覚えていないと言う', async () => {
    await mount(HEADED, { expectRecipe: true })
    expect(text('.imp-unknown')).toBe('この形はまだ覚えていません。読み方を決めると、取り込んだ後に保存できます。')
  })

  it('取り込むと、当たったレシピを渡す', async () => {
    saveRecipe({ name: 'D', kind: 'table', fp: fingerprintTable(rows(HEADED), 0), headerRow: 0, headerNamed: true,
      columns: [{ field: 'name', col: 1, head: '品名' }] })
    await mount(HEADED)
    await closePreview()
    host.querySelector('.imp-go').click(); await settle()
    expect(events.imported[0].matchedRecipe?.name).toBe('D')
  })
})

describe('閉じる', () => {
  it('✕・外側・Escape で閉じる。中を押しても閉じない', async () => {
    await mount(HEADED)
    host.querySelector('.imp-sheet').click()
    host.querySelector('.imp-x').click()
    host.querySelector('.modal-overlay').click()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    expect(events.close).toBe(3)
  })
})
