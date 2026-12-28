/**
 * 棚卸記入表（PDF・Excel）から品目を読む画面の、読み方の選び方と知らせ方。
 *
 * 順番は「表の作り方まで覚えたレシピ → 列の位置を覚えたレシピ → 自動の読み取り → 列指定へ」。
 * どこで当たったかを文言で知らせる（何で読んだか分からないと、ずれたときに直す場所が分からない）。
 */
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest'
import { createApp, h, nextTick } from 'vue'
import { seen } from '../test-stubs/seen.js'

const m = vi.hoisted(() => ({
  excelItems: [],
  pdf: { items: [], debugLines: [], pages: [] },
  pdfError: null,
  pdfGate: null,         // 値があれば parsePdfFile はこの Promise を待つ
  assertError: null,
  csvError: null,
  profile: null,
  gridRecipe: null,
  extractRows: vi.fn(() => []),
  fingerprint: vi.fn(() => ({ kind: 'pdf', x: [1] })),
  parsePdfCalls: [],
}))

vi.mock('../composables/usePdfImporter.js', () => ({
  assertSpreadsheetFile: vi.fn(() => { if (m.assertError) throw m.assertError }),
  parseExcelFile: vi.fn(async () => m.excelItems),
  parsePdfFile: vi.fn(async (buf, opts) => {
    m.parsePdfCalls.push(opts)
    if (m.pdfGate) await m.pdfGate(opts)
    if (m.pdfError) throw m.pdfError
    return m.pdf
  }),
  itemsToConfigCSV: vi.fn((items) => {
    if (m.csvError) throw m.csvError
    return 'CSV:' + items.map(i => i.name).join('|')
  }),
}))
vi.mock('../utils/pdfTableParser.js', async (orig) => ({ ...(await orig()), extractRows: m.extractRows }))
vi.mock('../composables/importRecipes.js', () => ({
  matchRecipe: vi.fn(() => m.profile),
  matchPdfGridRecipe: vi.fn(() => m.gridRecipe),
  fingerprintPdf: m.fingerprint,
}))
// 表に均す画面はここでは開いたかどうかだけ見る
vi.mock('./PdfGridSetup.vue', async () => {
  const { h: hh } = await import('vue')
  return {
    default: {
      props: ['file', 'pages', 'initial'],
      emits: ['ready', 'close'],
      setup: (p, { emit }) => () => hh('div', { class: 'grid-stub', 'data-initial': JSON.stringify(p.initial) }, [
        hh('button', { class: 'stub-ready', onClick: () => emit('ready', { csvText: 'a,b', grid: { edges: [9] } }) }, 'stub-ready'),
      ]),
    },
  }
})

let app = null, host = null, events = null

const button = (t) => [...host.querySelectorAll('button')].find(b => b.textContent.includes(t))
const msg = () => seen(host.querySelector('.msg'))
const settle = async () => { for (let i = 0; i < 10; i++) { await new Promise(r => setTimeout(r, 0)); await nextTick() } }

function fileOf(name) {
  const f = new File(['x'], name)
  f.arrayBuffer = async () => new ArrayBuffer(8)
  return f
}

async function mount(initialFile = null) {
  const { default: PdfImporterModal } = await import('./PdfImporterModal.vue')
  host = document.createElement('div')
  document.body.appendChild(host)
  events = { close: 0, imported: [], mapColumns: [] }
  app = createApp({
    render: () => h(PdfImporterModal, {
      initialFile,
      onClose: () => { events.close++ },
      onImported: (p) => events.imported.push(p),
      onMapColumns: (p) => events.mapColumns.push(p),
    }),
  })
  app.mount(host)
  await settle()
}

/** ファイル選択の input から渡す */
async function choose(file) {
  const input = host.querySelector('input[type=file]')
  Object.defineProperty(input, 'files', { value: [file], configurable: true })
  input.dispatchEvent(new Event('change'))
  await settle()
}

beforeEach(() => {
  m.excelItems = []
  m.pdf = { items: [], debugLines: [], pages: [] }
  m.pdfError = null
  m.pdfGate = null
  m.assertError = null
  m.csvError = null
  m.profile = null
  m.gridRecipe = null
  m.parsePdfCalls = []
  m.extractRows.mockReset().mockImplementation(() => [])
  m.fingerprint.mockClear()
})
afterEach(() => { app?.unmount(); host?.remove(); app = null; host = null; vi.resetModules() })

const ITEMS = [
  { name: '豚バラ', unit: 'kg', category: '肉', code: '101', packQty: 1, prevMonth: 3 },
  { name: '鶏もも', unit: 'kg', category: '肉', code: '102', packQty: 2, prevMonth: 4 },
  { name: '塩', unit: '袋', category: '', code: '', packQty: '', prevMonth: '' },
]

describe('PdfImporterModal — ファイルの受け付け', () => {
  it('PDF・Excel 以外は受け付けない', async () => {
    await mount(fileOf('items.csv'))
    expect(msg()).toBe('[alert] PDFまたはExcelファイル（.pdf / .xlsx）を選択してください')
    expect(m.parsePdfCalls).toHaveLength(0)
  })

  it('ファイルを選び直せる（input から）', async () => {
    m.excelItems = ITEMS
    await mount()
    expect(host.querySelector('.msg')).toBe(null)
    await choose(fileOf('a.xlsx'))
    expect(msg()).toBe('[check] 3件の品目を検出（2分類）')
  })

  it('ドロップしたファイルも読む', async () => {
    m.excelItems = ITEMS
    await mount()
    const zone = host.querySelector('.drop-zone')
    zone.dispatchEvent(new Event('dragover', { cancelable: true }))
    await nextTick()
    expect(zone.className).toContain('over')
    const e = new Event('drop', { cancelable: true })
    e.dataTransfer = { files: [fileOf('a.XLSX')] }
    zone.dispatchEvent(e)
    await settle()
    expect(zone.className).not.toContain('over')
    expect(msg()).toBe('[check] 3件の品目を検出（2分類）')
  })

  it('ファイルを選ばずに閉じたときは何もしない', async () => {
    await mount()
    const input = host.querySelector('input[type=file]')
    Object.defineProperty(input, 'files', { value: [], configurable: true })
    input.dispatchEvent(new Event('change'))
    await settle()
    expect(host.querySelector('.msg')).toBe(null)
  })

  it('Escape で閉じる', async () => {
    await mount()
    document.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true }))
    expect(events.close).toBe(1)
  })
})

describe('PdfImporterModal — Excel', () => {
  it('読めた品目を分類ごとに数える（分類の無い品目は「分類なし」）', async () => {
    m.excelItems = ITEMS
    await mount(fileOf('a.xlsx'))
    const li = [...host.querySelectorAll('.preview-list li')].map(x => x.textContent.replace(/\s+/g, ''))
    expect(li).toEqual(['肉2件', '（分類なし）1件'])
  })

  it('詳細一覧に切り替えると、品目ごとの値が出る', async () => {
    m.excelItems = ITEMS
    await mount(fileOf('a.xlsx'))
    button('詳細一覧').click(); await nextTick()
    const row = [...host.querySelectorAll('.detail-table tbody tr')][0]
    expect([...row.children].map(td => td.textContent.trim())).toEqual(['豚バラ', 'kg', '101', '1', '3', '肉'])
    button('分類ごとの集計').click(); await nextTick()
    expect(host.querySelector('.detail-table')).toBe(null)
  })

  it('次のファイルを読むときは、集計の表示に戻す', async () => {
    m.excelItems = ITEMS
    await mount(fileOf('a.xlsx'))
    button('詳細一覧').click(); await nextTick()
    await choose(fileOf('b.xlsx'))
    expect(host.querySelector('.detail-table')).toBe(null)
    expect(host.querySelector('.preview-list')).toBeTruthy()
  })

  it('読めなかったら列指定を勧める（PDFの表に均す画面は開かない）', async () => {
    await mount(fileOf('a.xls'))
    expect(msg()).toBe('[alert] 自動では読み取れませんでした。「列を指定して取り込む」でお試しください')
    expect(host.querySelector('.grid-stub')).toBe(null)
    expect(button('取込内容を確認する').disabled).toBe(true)
  })

  it('開けない Excel は理由を出す', async () => {
    m.assertError = new Error('大きすぎます')
    await mount(fileOf('a.xlsx'))
    expect(msg()).toBe('[alert] 読み込みエラー: 大きすぎます')
  })
})

describe('PdfImporterModal — PDF', () => {
  const PAGES = [{ tokens: [{ text: 'A', x: 1, y: 2 }], rotate: 0 }, { tokens: [{ text: 'B', x: 3, y: 4 }], rotate: 0 }]
  const COLS = [{ field: 'name', x: 30 }, { field: 'unit', x: 150 }]

  it('自動で読めた品目を出し、列指定にも切り替えられる', async () => {
    m.pdf = { items: ITEMS, debugLines: [], pages: PAGES }
    await mount(fileOf('a.PDF'))
    expect(msg()).toBe('[check] 3件の品目を検出（2分類）')
    expect(button('列を指定して取り込む')).toBeTruthy()
    expect(host.querySelector('.grid-stub')).toBe(null)
    // 紙の指紋は1ページ目のトークンから取る
    expect(m.fingerprint).toHaveBeenCalledWith(PAGES[0].tokens)
    button('列を指定して取り込む').click(); await nextTick()
    expect(host.querySelector('.grid-stub')).toBeTruthy()
  })

  it('列の位置を覚えたレシピが当たれば、全ページをそれで読む', async () => {
    m.pdf = { items: ITEMS, debugLines: [], pages: PAGES }
    m.profile = { name: '業者A', columns: COLS, fromY: 700 }
    m.extractRows.mockImplementation((tokens) => [{ name: tokens[0].text, category: '' }])
    await mount(fileOf('a.pdf'))
    expect(m.extractRows).toHaveBeenCalledTimes(2)
    expect(m.extractRows).toHaveBeenCalledWith(PAGES[1].tokens, COLS, { fromY: 700 })
    expect(msg()).toBe('[check] レシピ「業者A」で2件を検出')
  })

  it('レシピで1件も読めなければ、自動の読み取りを使う', async () => {
    m.pdf = { items: ITEMS, debugLines: [], pages: PAGES }
    m.profile = { name: '業者A', columns: COLS, fromY: 0 }
    await mount(fileOf('a.pdf'))
    expect(msg()).toBe('[check] 3件の品目を検出（2分類）')
  })

  it('読めず、トークンも無い紙は、解析の中身を見せる', async () => {
    m.pdf = { items: [], debugLines: ['行1', '行2'], pages: [] }
    await mount(fileOf('a.pdf'))
    expect(msg()).toBe('[alert] 品目が見つかりませんでした。下記の解析結果を確認してください')
    expect(host.querySelector('.debug-pre').textContent).toBe('行1\n行2')
    expect(button('列を指定して取り込む')).toBeUndefined()
    expect(m.fingerprint).not.toHaveBeenCalled()
  })

  it('読めないがトークンはある紙は、表に均す画面を開く', async () => {
    m.pdf = { items: [], debugLines: ['x'], pages: PAGES }
    await mount(fileOf('a.pdf'))
    expect(msg()).toBe('[alert] 自動では読み取れませんでした。「列を指定して取り込む」でお試しください')
    expect(host.querySelector('.grid-stub')).toBeTruthy()
  })

  it('表の作り方を覚えたレシピが当たったら、その作り方で表にして列指定へ渡す', async () => {
    const tokens = [
      { text: '品名', x: 30, y: 750, w: 18 }, { text: '単位', x: 150, y: 750, w: 18 }, { text: '単価', x: 220, y: 750, w: 18 },
      { text: '豚バラ', x: 30, y: 720, w: 27 }, { text: 'kg', x: 150, y: 720, w: 12 }, { text: '1200', x: 220, y: 720, w: 24 },
    ]
    m.pdf = { items: [], debugLines: [], pages: [{ tokens, rotate: 0 }] }
    m.gridRecipe = { grid: { layout: { cols: 1, rows: 1 }, rowFactor: 0.5, edges: [100] } }
    await mount(fileOf('a.pdf'))
    expect(events.mapColumns).toHaveLength(1)
    expect(events.mapColumns[0].csvText).toBe('品名,単位 単価\r\n豚バラ,kg 1200')
    expect(events.mapColumns[0].pdf.grid).toBe(m.gridRecipe.grid)
  })

  it('表の作り方を覚えていても組めなかったら、その作り方を初期値にして訊く', async () => {
    m.pdf = { items: [], debugLines: [], pages: PAGES }
    m.gridRecipe = { grid: { layout: { cols: 1, rows: 1 }, rowFactor: 0.5, edges: [] } }
    await mount(fileOf('a.pdf'))
    expect(events.mapColumns).toHaveLength(0)
    expect(JSON.parse(host.querySelector('.grid-stub').dataset.initial)).toEqual(m.gridRecipe.grid)
  })

  it('読んでいる間は進み具合を出し、キャンセルできる', async () => {
    let release
    m.pdfGate = (opts) => new Promise((resolve) => {
      opts.onProgress({ current: 1, total: 4 })
      release = resolve
    })
    await mount(fileOf('a.pdf'))
    expect(host.querySelector('.drop-label').textContent).toBe('解析中... 1 / 4 ページ')
    expect(host.querySelector('.pdf-progress-fill').style.width).toBe('25%')
    button('キャンセル').click()
    expect(m.parsePdfCalls[0].signal.aborted).toBe(true)
    m.pdfError = new DOMException('キャンセルされました', 'AbortError')
    release(); await settle()
    expect(msg()).toBe('[alert] キャンセルしました')
    expect(host.querySelector('.pdf-progress-bar')).toBe(null)
    expect(host.querySelector('.drop-label').textContent).toBe('PDFまたはExcelをドラッグ or タップして選択')
  })

  it('表にしたら、表の作り方・紙の指紋・トークン・元のPDFを列指定へ渡し、表の画面を閉じる', async () => {
    m.pdf = { items: [], debugLines: [], pages: PAGES }
    const file = fileOf('tana.pdf')
    await mount(file)
    host.querySelector('.stub-ready').click(); await nextTick()
    expect(events.mapColumns).toEqual([{
      csvText: 'a,b', filename: 'tana.pdf', pdfFile: file,
      pdf: { fp: { kind: 'pdf', x: [1] }, grid: { edges: [9] } },
      pdfPages: PAGES,
    }])
    expect(host.querySelector('.grid-stub')).toBe(null)
  })

  it('ページが返らなくても止まらない', async () => {
    m.pdf = { items: ITEMS, debugLines: [] }
    await mount(fileOf('a.pdf'))
    expect(msg()).toBe('[check] 3件の品目を検出（2分類）')
    expect(button('列を指定して取り込む')).toBeUndefined()
  })

  it('開けないPDFは理由を出す', async () => {
    m.pdfError = new Error('壊れています')
    await mount(fileOf('a.pdf'))
    expect(msg()).toBe('[alert] 読み込みエラー: 壊れています')
  })

  it('次のファイルを読むときは、前の結果を消す', async () => {
    m.pdf = { items: [], debugLines: ['行1'], pages: [] }
    await mount(fileOf('a.pdf'))
    expect(host.querySelector('.debug-pre')).toBeTruthy()
    m.excelItems = ITEMS
    await choose(fileOf('b.xlsx'))
    expect(host.querySelector('.debug-pre')).toBe(null)
    expect(msg()).toBe('[check] 3件の品目を検出（2分類）')
  })
})

describe('PdfImporterModal — 取り込みへ渡す', () => {
  it('読んだ品目を CSV にして確認画面へ渡し、閉じる', async () => {
    m.excelItems = ITEMS
    await mount(fileOf('a.xlsx'))
    button('取込内容を確認する').click()
    expect(events.imported).toEqual([{ csvText: 'CSV:豚バラ|鶏もも|塩', count: 3 }])
    expect(events.close).toBe(1)
  })

  it('CSV にできなければ理由を出し、閉じない', async () => {
    m.excelItems = ITEMS
    m.csvError = new Error('変換できません')
    await mount(fileOf('a.xlsx'))
    button('取込内容を確認する').click(); await nextTick()
    expect(msg()).toBe('[alert] 変換できません')
    expect(events.close).toBe(0)
  })
})
