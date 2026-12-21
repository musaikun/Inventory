/**
 * PDFを表にする画面の、覚えた読み方・直しの取り消し・閉じ方。
 *
 * 覚えたレシピ（割り方・行の高さ・列の境界）は、こちらの自動判定で上書きしない。
 * 上書きすると、翌月同じ紙を開いたときに先月直した読み方が消えている。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const t = (text, x, y, w) => ({ text, x, y, w: w ?? text.length * 6, h: 10 })

// 縦に2枚積まれた紙（自動判定は 2枚・横1×縦2）
const STACKED = [
  t('品名', 30, 750), t('単位', 150, 750), t('単価', 230, 750),
  t('豚バラ', 30, 730), t('kg', 150, 730), t('1200', 230, 730),
  t('キャベツ', 30, 710), t('玉', 150, 710), t('280', 230, 710),
  t('品名', 30, 640), t('単位', 150, 640), t('単価', 230, 640),
  t('人参', 30, 620), t('本', 150, 620), t('90', 230, 620),
  t('白菜', 30, 600), t('玉', 150, 600), t('200', 230, 600),
]
// 「牛乳 1L」が1つのセルに入り、単価が欠けた紙（1列目は 57 で分けられる）
const SHIFT = [
  t('○○店', 30, 790), t('4月', 120, 790), t('2026', 200, 790),
  t('品名', 30, 750), t('単位', 150, 750), t('単価', 230, 750),
  t('豚バラ', 30, 730), t('kg', 150, 730), t('1200', 230, 730),
  t('キャベツ', 30, 710), t('玉', 150, 710), t('280', 230, 710),
  t('牛乳', 30, 690), t('1L', 60, 690), t('本', 150, 690),
  t('人参', 30, 670), t('本', 150, 670), t('90', 230, 670),
  t('白菜', 30, 650), t('玉', 150, 650), t('200', 230, 650),
]

const paper = vi.hoisted(() => ({ tokens: [] }))

vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({
  GlobalWorkerOptions: {},
  getDocument: () => ({
    promise: Promise.resolve({
      numPages: 1,
      getPage: async () => ({
        rotate: 0,
        getViewport: () => ({ width: 600, height: 800, transform: [1, 0, 0, -1, 0, 800] }),
        render: () => ({ promise: Promise.resolve() }),
        getTextContent: async () => ({
          items: paper.tokens.map(k => ({ str: k.text, width: k.w, height: 10, transform: [1, 0, 0, 1, k.x, k.y] })),
        }),
      }),
    }),
    destroy: async () => {},
  }),
  Util: { transform: (a, b) => [b[0], b[1], b[2], b[3], b[4], 800 - b[5]] },
}))

let app = null, host = null, ready = [], closed = 0

const button = (txt) => [...host.querySelectorAll('button')].find(b => b.textContent.includes(txt))
const nums   = () => [...host.querySelectorAll('.gs-num')]
const fig    = () => host.querySelector('.gs-fig')
const bar    = () => host.querySelector('.gs-bar-t')?.textContent.trim()
const trs    = () => [...host.querySelectorAll('.gs-table tbody tr')]
const bodyRows = () => trs().map(tr => [...tr.children].slice(1).map(td => td.textContent.trim()))
const tapCell = (row, col) => trs()[row].children[col + 1].click()
const chip   = (txt) => [...host.querySelectorAll('.gs-head')].find(b => b.textContent.trim() === txt)
const esc    = () => document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
const tick   = async () => { for (let i = 0; i < 8; i++) { await new Promise(r => setTimeout(r, 0)); await nextTick() } }

async function mount({ initial = null, tokens = STACKED } = {}) {
  paper.tokens = tokens
  const { default: PdfGridSetup } = await import('./PdfGridSetup.vue')
  const file = new File(['x'], 'a.pdf', { type: 'application/pdf' })
  file.arrayBuffer = async () => new ArrayBuffer(8)
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({
    render: () => h(PdfGridSetup, {
      file, pages: [{ tokens, rotate: 0 }], initial,
      onReady: (p) => ready.push(p),
      onClose: () => { closed++ },
    }),
  })
  app.mount(host)
  await tick()
}
async function go() { button('この表で進む').click(); await nextTick(); return ready.at(-1) }

beforeEach(() => { ready = []; closed = 0 })
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null; vi.resetModules() })

describe('PdfGridSetup — 覚えた読み方', () => {
  it('割り方は縦の数まで覚えたとおりに使う', async () => {
    await mount({ initial: { layout: { cols: 1, rows: 2 }, rowFactor: 0.5, edges: [] } })
    expect(bar()).toBe('横1 × 縦2（1ページに2個）で読んだ表')
    expect((await go()).grid.layout).toEqual({ cols: 1, rows: 2 })
  })

  it('古いレシピ（横の段の数だけ）も読める', async () => {
    await mount({ initial: { sections: 2, rowFactor: 0.5, edges: [] } })
    expect(bar()).toBe('横2 × 縦1（1ページに2個）で読んだ表')
    const r = await go()
    expect(r.grid.layout).toEqual({ cols: 2, rows: 1 })
    expect(r.grid.sections).toBe(2)
  })

  it('レシピの割り方は、候補の順番より先に使う', async () => {
    // この紙の4枚の候補は 横1×縦4 → 横2×縦2 → 横4×縦1 の順。覚えているのは 横4×縦1
    await mount({ initial: { layout: { cols: 4, rows: 1 }, rowFactor: 0.5, edges: [] } })
    expect(bar()).toBe('横4 × 縦1（1ページに4個）で読んだ表')
    // 戻って図を押せば、候補を順に選べる（覚えた割り方に貼り付かない）
    button('戻る').click(); await nextTick()
    expect(fig().textContent).toContain('横4 × 縦1')
    fig().click(); await nextTick()
    expect(fig().textContent).toContain('横2 × 縦2')
  })

  it('紙を開いても、覚えた枚数を自動判定で上書きしない', async () => {
    await mount({ initial: { layout: { cols: 1, rows: 1 }, rowFactor: 0.5, edges: [] } })
    button('戻る').click(); await tick()
    expect(nums()[0].className).toContain('on')
    expect(host.textContent).not.toContain('自動判定')
  })

  it('行の高さと列の境界も覚えたとおりに使う', async () => {
    await mount({ tokens: SHIFT, initial: { layout: { cols: 1, rows: 1 }, rowFactor: 1.0, edges: [100] } })
    expect(bodyRows()[1]).toEqual(['豚バラ', 'kg 1200'])
    const r = await go()
    expect(r.grid.rowFactor).toBe(1.0)
    expect(r.grid.edges).toEqual([100])
  })

  it('覚えた読み方で開いたときは、Escape で閉じる（枚数へは戻らない）', async () => {
    await mount({ initial: { layout: { cols: 1, rows: 2 }, rowFactor: 0.5, edges: [] } })
    esc(); await nextTick()
    expect(closed).toBe(1)
  })
})

describe('PdfGridSetup — 枚数を選び直す', () => {
  it('自動判定の印は、見当てた枚数のときだけ出す', async () => {
    await mount()
    expect(host.textContent).toContain('自動判定')
    nums()[2].click(); await nextTick()
    expect(host.textContent).not.toContain('自動判定')
  })

  it('同じ枚数を押し直しても、列の直しは消えない', async () => {
    await mount({ tokens: SHIFT })
    button('次へ').click(); await nextTick()
    tapCell(1, 1); await nextTick()
    button('この値は左の列のもの').click(); await nextTick()
    button('戻る').click(); await nextTick()
    nums()[0].click(); await nextTick()
    button('次へ').click(); await nextTick()
    expect(button('列の直しを取り消す')).toBeTruthy()
  })

  it('違う枚数や割り方にしたら、列の直しは捨てる（別の表なので）', async () => {
    await mount()
    nums()[0].click(); await nextTick()
    button('次へ').click(); await nextTick()
    tapCell(1, 1); await nextTick()
    button('この値は左の列のもの').click(); await nextTick()
    button('戻る').click(); await nextTick()
    nums()[1].click(); await nextTick()
    button('次へ').click(); await nextTick()
    expect(button('列の直しを取り消す')).toBeUndefined()
    // 割り方を切り替えたときも同じ
    tapCell(1, 1); await nextTick()
    button('この値は左の列のもの').click(); await nextTick()
    button('戻る').click(); await nextTick()
    fig().click(); await nextTick()
    button('次へ').click(); await nextTick()
    expect(button('列の直しを取り消す')).toBeUndefined()
  })

  it('戻ると、選んでいたセルは閉じる', async () => {
    await mount()
    button('次へ').click(); await nextTick()
    tapCell(1, 1); await nextTick()
    expect(host.querySelector('.gs-fix')).toBeTruthy()
    button('戻る').click(); await nextTick()
    button('次へ').click(); await nextTick()
    expect(host.querySelector('.gs-fix')).toBe(null)
  })

  it('Escape は一段ずつ戻る（表 → 枚数 → 閉じる）', async () => {
    await mount()
    button('次へ').click(); await nextTick()
    esc(); await nextTick()
    expect(host.textContent).toContain('1ページの中に、同じ形の表がいくつありますか？')
    expect(closed).toBe(0)
    esc(); await nextTick()
    expect(closed).toBe(1)
  })

  it('元のPDFを開いているときの Escape は、それだけを閉じる', async () => {
    await mount()
    button('次へ').click(); await nextTick()
    button('元のPDF').click(); await nextTick()
    expect(host.querySelector('.gs-pdfview')).toBeTruthy()
    esc(); await nextTick()
    expect(host.querySelector('.gs-pdfview')).toBe(null)
    expect(host.querySelector('.gs-table')).toBeTruthy()
  })
})

describe('PdfGridSetup — 列を直す', () => {
  async function onTable() {
    await mount({ tokens: SHIFT })
    button('次へ').click(); await nextTick()
  }

  it('分けた境界は左から順に並べて渡す', async () => {
    await onTable()
    expect(bodyRows()[3]).toEqual(['牛乳 1L', '本', ''])
    tapCell(3, 0); await nextTick()
    button('この列に2つ入っている').click(); await nextTick()
    expect(bodyRows()[3]).toEqual(['牛乳', '1L', '本', ''])
    expect((await go()).grid.edges).toEqual([57, 96, 193])
  })

  it('分けられない列では「2つ入っている」を押せない', async () => {
    await onTable()
    tapCell(1, 1); await nextTick()
    expect(button('この列に2つ入っている').disabled).toBe(true)
  })

  it('直さずに進むと、自動で決まった境界を渡す', async () => {
    await onTable()
    expect((await go()).grid.edges).toEqual([96, 193])
  })

  it('「列の直しを取り消す」で自動の境界に戻る', async () => {
    await onTable()
    tapCell(1, 2); await nextTick()
    button('この値は左の列のもの').click(); await nextTick()
    expect(bodyRows()[1]).toEqual(['豚バラ', 'kg 1200'])
    button('列の直しを取り消す').click(); await nextTick()
    expect(bodyRows()[1]).toEqual(['豚バラ', 'kg', '1200'])
    expect(button('列の直しを取り消す')).toBeUndefined()
  })

  it('直したら「そろっていない行だけ」をやめて全部の行に戻す', async () => {
    await onTable()
    button('そろっていない行').click(); await nextTick()
    expect(trs()).toHaveLength(1)
    tapCell(0, 2); await nextTick()
    button('この値は左の列のもの').click(); await nextTick()
    expect(trs()).toHaveLength(6)
  })

  it('見出しから足した列は「そろっていない」の判定に入れない', async () => {
    await onTable()
    expect(host.querySelector('.gs-odd').textContent).toContain('1件')
    // 数字の見出しを足しても、表の見出しの行（品名・単位・単価）があやしい行にならない
    chip('2026').click(); await nextTick()
    expect(host.querySelector('.gs-odd').textContent).toContain('1件')
  })

  it('見出しから足した列では、合わせる・分けるを押せない', async () => {
    await onTable()
    chip('4月').click(); await nextTick()
    tapCell(1, 3); await nextTick()
    expect(button('この値は左の列のもの').disabled).toBe(true)
    expect(button('この列に2つ入っている').disabled).toBe(true)
  })
})

describe('PdfGridSetup — 進めない紙', () => {
  it('文字が無い紙は「組み立てられない」と言う', async () => {
    await mount({ tokens: [] })
    button('次へ').click(); await nextTick()
    expect(host.querySelector('.gs-foot-why').textContent).toBe('この紙からは表を組み立てられませんでした')
  })

  it('1行しかない紙では進めない（見出しだけでは品目にならない）', async () => {
    await mount({ tokens: [t('品名', 30, 750), t('単位', 150, 750), t('単価', 230, 750)] })
    button('次へ').click(); await nextTick()
    expect(button('この表で進む').disabled).toBe(true)
  })
})
