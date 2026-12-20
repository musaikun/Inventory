/**
 * 過去データ取込（納品・棚卸）の流れを、周りを stub にして1つずつ見る。
 *
 * ほかの useDataImport.*.test.js は「行き止まりにしない」「読み方を覚える」を
 * 本物の品目リスト越しに見ている。ここは型を付ける前に、渡すもの・開く画面・
 * 出す文面・待ちの表示の細部を固定する。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { ref } from 'vue'

const h = vi.hoisted(() => ({
  notify: vi.fn(),
  busy: [],
  store: { saveMovementToD1: vi.fn(), importPastSessionToD1: vi.fn(), cancelPastImportOnD1: vi.fn() },
  pdf: { assertSpreadsheetFile: vi.fn(), excelToCsv: vi.fn(), parsePdfFile: vi.fn() },
  cfg: { config: {}, dictionary: null, masterDict: {} },
  addItem: vi.fn(), registerAlias: vi.fn(),
  saveMovement: vi.fn(), getMovements: vi.fn(),
  getSnapshots: vi.fn(), importPastSnapshot: vi.fn(), deleteImportBatchLocal: vi.fn(),
  pdfRecipe: null,
  built: { rows: [] },
}))

vi.mock('./askConfirm.js', () => ({ notify: h.notify }))
vi.mock('./useBusy.js', () => ({
  HEAVY_ROWS: 3,
  runBusy: async (label, fn, opts) => { h.busy.push({ label, paintFirst: opts?.paintFirst ?? false }); return fn() },
}))
vi.mock('./useStore.js', () => h.store)
vi.mock('./usePdfImporter.js', () => h.pdf)
vi.mock('./useConfig.js', async (orig) => ({
  ...(await orig()),
  useConfig: () => ({
    config: h.cfg.config, dictionary: h.cfg.dictionary, masterDict: h.cfg.masterDict,
    registerAlias: h.registerAlias, addItem: h.addItem,
  }),
}))
vi.mock('./useMovements.js', async (orig) => ({
  ...(await orig()),
  useMovements: () => ({ getMovements: h.getMovements, saveMovement: h.saveMovement }),
}))
vi.mock('./useHistory.js', async (orig) => ({
  ...(await orig()),
  useHistory: () => ({
    getSnapshots: h.getSnapshots, importPastSnapshot: h.importPastSnapshot, deleteImportBatchLocal: h.deleteImportBatchLocal,
  }),
}))
vi.mock('./importRecipes.js', async (orig) => ({ ...(await orig()), matchPdfGridRecipe: () => h.pdfRecipe }))
vi.mock('../utils/pdfGrid.js', async (orig) => ({ ...(await orig()), pdfPagesToTable: () => h.built }))

import { useDataImport } from './useDataImport.js'
import { saveRecipe, listRecipes, fingerprintTable, fingerprintPdf } from './importRecipes.js'
import { tokenizeCSV } from '../utils/csvParse.js'
import { STOCKTAKE_FIELDS, DELIVERY_FIELDS } from '../utils/rowMapping.js'

const GOOD_CSV = '日付,品目名,数量\n2026-06-01,トマト,3\n2026-06-02,レタス,2'
const SHORT_CSV = '日付,品目名,数量\n2026-06-01,トマト,3'
const SUPPLIER_CSV = '伝票日付,商品名称,在庫数\n2026/6/1,トマト,3\n2026/6/1,レタス,2'
const TOKENS = [{ text: '品名', x: 30, y: 750, w: 12, h: 10 }]

function file(text, name) {
  const f = new File([text], name)
  f.text = async () => text
  f.arrayBuffer = async () => new ArrayBuffer(4)
  return f
}
const recordsOf = (csv) => tokenizeCSV(csv).rows

let di
beforeEach(() => {
  localStorage.clear()
  vi.clearAllMocks()
  h.busy.length = 0
  h.cfg.config = { order: ['トマト'], categories: { 野菜: ['トマト'] } }
  h.cfg.dictionary = ref({ とまと: 'トマト' })
  h.cfg.masterDict = { tomato: 'トマト' }
  h.getMovements.mockReturnValue([{ id: 'm1' }])
  h.getSnapshots.mockReturnValue([])
  h.saveMovement.mockImplementation(mv => (mv.skip ? null : { ...mv, id: `r-${mv.name}` }))
  h.store.importPastSessionToD1.mockImplementation(async (_b, p) => ({ ok: true, sessionId: `s-${p.date}` }))
  h.pdf.parsePdfFile.mockResolvedValue({ pages: [{ tokens: TOKENS }] })
  h.pdfRecipe = null
  h.built = { rows: [] }
  di = useDataImport()
})

describe('ファイルの読み方', () => {
  it('名前に pdf を含むだけの CSV は PDF として開かない', async () => {
    await di.openDeliveryFromFile(file(GOOD_CSV, 'pdf_list.csv'))
    expect(h.pdf.parsePdfFile).not.toHaveBeenCalled()
    expect(di.showDeliveryModal.value).toBe(true)
    expect(di.deliveryCsv.value).toBe(GOOD_CSV)
    expect(di.deliveryFilename.value).toBe('pdf_list.csv')
  })

  it('Excel は確かめてから表に変える（拡張子の大小は問わない）', async () => {
    h.pdf.excelToCsv.mockResolvedValue(GOOD_CSV)
    const f = file('', '棚卸.XLSX')
    expect(await di.openStocktakeFromFile(f)).toBe(true)
    expect(h.pdf.assertSpreadsheetFile).toHaveBeenCalledWith(f)
    expect(h.pdf.excelToCsv).toHaveBeenCalledWith(expect.any(ArrayBuffer))
    expect(di.stocktakeFilename.value).toBe('棚卸.XLSX')
  })

  it('読めないファイルは知らせて止める', async () => {
    const bad = file('', 'x.csv')
    bad.text = async () => { throw new Error('io') }
    await di.openDeliveryFromFile(bad)
    expect(await di.openStocktakeFromFile(bad)).toBe(false)
    expect(h.notify.mock.calls).toEqual([['ファイルの読み込みに失敗しました'], ['ファイルの読み込みに失敗しました']])
    expect(di.showDeliveryModal.value).toBe(false)
  })

  it('棚卸は行が多いときだけ先に描く', async () => {
    await di.openStocktakeFromFile(file(GOOD_CSV, 'a.csv'))
    await di.openStocktakeFromFile(file(SHORT_CSV, 'b.csv'))
    expect(h.busy.filter(b => b.label === '読み込んだ内容を確認中…').map(b => b.paintFirst)).toEqual([true, false])
  })

  it('納品の確認画面へ渡す品目リスト・辞書・入出庫', () => {
    expect(di.importCtx.value).toEqual({
      order: ['トマト'], dictionary: { とまと: 'トマト' }, masterDict: { tomato: 'トマト' }, categories: { 野菜: ['トマト'] },
    })
    expect(di.existingMovements()).toEqual([{ id: 'm1' }])
  })
})

describe('保存した読み方を当てる', () => {
  const cols = [{ field: 'date', col: 0, head: '伝票日付' }, { field: 'name', col: 1, head: '商品名称' }, { field: 'qty', col: 2, head: '在庫数' }]

  it('見出しの無いファイルにも当て、1行目を品目として残す', async () => {
    const csv = '2026/6/1,トマト,3\n2026/6/2,レタス,2'
    saveRecipe({ name: '見出しなし', for: 'stocktake', kind: 'table', fp: fingerprintTable(recordsOf(csv), -1),
      headerRow: -1, headerNamed: false, columns: cols.map(({ field, col }) => ({ field, col })) })
    expect(await di.openStocktakeFromFile(file(csv, 'n.csv'))).toBe(true)
    expect(di.matchedRecipe.value?.name).toBe('見出しなし')
    expect(di.stocktakePlan.value.days.map(d => d.items.length)).toEqual([1, 1])
  })

  it('列の順が入れ替わっても見出しの名前で当てる', async () => {
    saveRecipe({ name: '仕入先', for: 'stocktake', kind: 'table', fp: fingerprintTable(recordsOf(SUPPLIER_CSV), 0),
      headerRow: 0, headerNamed: true, columns: cols })
    const swapped = '商品名称,伝票日付,在庫数\nトマト,2026/6/1,3'
    expect(await di.openStocktakeFromFile(file(swapped, 's.csv'))).toBe(true)
    expect(di.stocktakePlan.value.days[0]).toMatchObject({ date: '2026-06-01', itemCount: 1 })
  })

  it('必須の列が欠けた読み方は使わず、列指定へ回す', async () => {
    saveRecipe({ name: '半端', for: 'stocktake', kind: 'table', fp: fingerprintTable(recordsOf(SUPPLIER_CSV), 0),
      headerRow: 0, headerNamed: true, columns: cols.slice(0, 2) })
    expect(await di.openStocktakeFromFile(file(SUPPLIER_CSV, 's.csv'))).toBe(false)
    expect(di.matchedRecipe.value).toBeNull()
    expect(di.rowMapper.value?.kind).toBe('stocktake')
  })

  it('納品の読み方は納品のファイルに当て、組み直した表とファイル名を渡す', async () => {
    saveRecipe({ name: '納品', for: 'delivery', kind: 'table', fp: fingerprintTable(recordsOf(SUPPLIER_CSV), 0),
      headerRow: 0, headerNamed: true, columns: cols })
    await di.openDeliveryFromFile(file(SUPPLIER_CSV, 'd.csv'))
    expect(di.matchedRecipe.value?.name).toBe('納品')
    expect(di.deliveryCsv.value.split(/\r?\n/)[0]).toBe('日付,品目名,数量')
    expect(di.deliveryFilename.value).toBe('d.csv')
  })
})

describe('取り込めたら読み方の保存を訊く', () => {
  const mv = (name, extra = {}) => ({ name, qty: 1, ...extra })

  it('列指定の形に既定を足して訊き、名前の見当を出す', async () => {
    di.mapDeliveryColumns()
    await di.applyRowMapping({ csvText: GOOD_CSV, filename: 'shiire_202606.csv', recipeShape: { fp: { k: 1 } } })
    expect(di.deliveryFilename.value).toBe('shiire_202606.csv')
    expect(await di.onDeliveryImported({ movements: [mv('a')] })).toBe(1)
    expect(di.askRecipe.value).toEqual({
      shape: { kind: 'table', columns: [], headerRow: 0, headerNamed: true, fp: { k: 1 }, for: 'delivery' },
      filename: 'shiire_202606.csv',
    })
    expect(di.recipeName.value).toBe('shiire')
  })

  it('1件も入らなければ訊かない', async () => {
    di.mapDeliveryColumns()
    await di.applyRowMapping({ csvText: GOOD_CSV, filename: 'x.csv', recipeShape: { fp: {} } })
    expect(await di.onDeliveryImported({ movements: [mv('a', { skip: true })] })).toBe(0)
    expect(di.askRecipe.value).toBeNull()
  })

  it('名前が空なら「無題のレシピ」、前後の空白は落とす。保存したら一覧を読み直す', async () => {
    di.mapDeliveryColumns()
    await di.applyRowMapping({ csvText: GOOD_CSV, filename: 'x.csv', recipeShape: { fp: { kind: 'table', cols: 3, head: ['a'] } } })
    await di.onDeliveryImported({ movements: [mv('a')] })
    di.recipeName.value = '   '
    di.confirmSaveRecipe()
    expect(di.savedRecipe.value).toBe('無題のレシピ')
    expect(di.askRecipe.value).toBeNull()
    expect(di.recipes.value.map(r => r.name)).toEqual(['無題のレシピ'])

    di.confirmSaveRecipe()                          // 訊いていなければ何もしない
    expect(listRecipes()).toHaveLength(1)
  })

  it('紙を表にした作り方も一緒に覚える（列指定を通らなくても訊く）', async () => {
    await di.openStocktakeFromFile(file('x', 'tana.pdf'))
    await di.applyPdfSetup({ csvText: GOOD_CSV, grid: { edges: [1] } })
    const res = await di.confirmStocktakeImport()
    expect(res.ok).toBe(true)
    expect(di.askRecipe.value.shape).toMatchObject({ for: 'stocktake', pdfFp: fingerprintPdf(TOKENS), grid: { edges: [1] } })
  })

  it('表の作り方が無ければ覚えるものが無いので訊かない', async () => {
    await di.openStocktakeFromFile(file('x', 'tana.pdf'))
    await di.applyPdfSetup({ csvText: GOOD_CSV })
    await di.confirmStocktakeImport()
    expect(di.askRecipe.value).toBeNull()
  })

  it('サーバーが1日も受け取らなければ訊かない', async () => {
    h.store.importPastSessionToD1.mockResolvedValue({ ok: false, error: 'ng' })
    await di.openStocktakeFromFile(file('x', 'tana.pdf'))
    await di.applyPdfSetup({ csvText: GOOD_CSV, grid: { edges: [1] } })
    await di.confirmStocktakeImport()
    expect(di.askRecipe.value).toBeNull()
  })
})

describe('PDF', () => {
  it('読めない PDF はその理由を1回だけ知らせる', async () => {
    h.pdf.parsePdfFile.mockRejectedValueOnce(new Error('壊れています'))
    expect(await di.openStocktakeFromFile(file('x', 'a.pdf'))).toBe(false)
    h.pdf.parsePdfFile.mockRejectedValueOnce({})
    expect(await di.openStocktakeFromFile(file('x', 'a.pdf'))).toBe(false)
    expect(h.notify.mock.calls).toEqual([['壊れています'], ['PDFの読み込みに失敗しました']])
    expect(di.pdfSetup.value).toBeNull()
  })

  it('表の作り方を覚えていなければ、表にする画面を白紙で出す', async () => {
    const f = file('x', 'a.pdf')
    await di.openStocktakeFromFile(f)
    expect(di.pdfSetup.value).toEqual({ kind: 'stocktake', file: f, pages: [{ tokens: TOKENS }], fp: fingerprintPdf(TOKENS), initial: null })
  })

  it('覚えた作り方で2行以上の表になれば、問わずに取込確認へ', async () => {
    h.pdfRecipe = { for: 'stocktake', grid: { edges: [9] } }
    h.built = { rows: [['日付', '品目名', '数量'], ['2026-06-01', 'トマト', '3']] }
    expect(await di.openStocktakeFromFile(file('x', 'a.pdf'))).toBe(true)
    expect(di.pdfSetup.value).toBeNull()
    expect(di.showStocktakeModal.value).toBe(true)
  })

  it('1行しか取れない・別の取込の作り方なら、画面を出して作り方を初めの値にする', async () => {
    h.pdfRecipe = { for: 'stocktake', grid: { edges: [9] } }
    h.built = { rows: [['日付', '品目名', '数量']] }
    await di.openStocktakeFromFile(file('x', 'a.pdf'))
    expect(di.pdfSetup.value?.initial).toEqual({ edges: [9] })

    h.pdfRecipe = { for: 'delivery', grid: { edges: [8] } }
    h.built = { rows: [['日付', '品目名', '数量'], ['2026-06-01', 'トマト', '3']] }
    await di.openStocktakeFromFile(file('x', 'a.pdf'))
    expect(di.pdfSetup.value?.initial).toEqual({ edges: [8] })
    expect(di.showStocktakeModal.value).toBe(false)
  })

  it('表が空なら画面を閉じない・画面が無ければ何もしない', async () => {
    expect(await di.applyPdfSetup({ csvText: GOOD_CSV })).toBe(false)
    await di.openDeliveryFromFile(file('x', 'a.pdf'))
    expect(await di.applyPdfSetup({ csvText: '' })).toBe(false)
    expect(di.pdfSetup.value?.kind).toBe('delivery')
  })
})

describe('列指定', () => {
  it('納品の列指定は納品の問いと題で開く', async () => {
    await di.openDeliveryFromFile(file(GOOD_CSV, 'd.csv'))
    di.mapDeliveryColumns()
    expect(di.showDeliveryModal.value).toBe(false)
    expect(di.rowMapper.value).toEqual({
      kind: 'delivery', csvText: GOOD_CSV, filename: 'd.csv',
      message: '自動では列を判別できませんでした。列を指定してください。',
      title: '過去の納品を列指定で取り込む', fields: DELIVERY_FIELDS,
    })
  })

  it('棚卸の列指定は棚卸の題で開く', async () => {
    await di.openStocktakeFromFile(file(SUPPLIER_CSV, 's.csv'))
    expect(di.rowMapper.value).toMatchObject({ title: '過去の棚卸を列指定で取り込む', fields: STOCKTAKE_FIELDS })
  })

  it('表が空なら閉じない。ファイル名が無ければ空にする', async () => {
    di.mapDeliveryColumns()
    expect(await di.applyRowMapping({ csvText: '' })).toBe(false)
    expect(di.rowMapper.value?.kind).toBe('delivery')
    expect(await di.applyRowMapping({ csvText: GOOD_CSV })).toBe(true)
    expect(di.deliveryFilename.value).toBe('')
  })
})

describe('納品を確定する', () => {
  it('新しい品目・別名・入出庫を保存し、保存できた件数を返して閉じる', async () => {
    await di.openDeliveryFromFile(file(GOOD_CSV, 'd.csv'))
    const n = await di.onDeliveryImported({
      movements: [{ name: 'a' }, { name: 'b', skip: true }, { name: 'c' }],
      aliasPairs: [{ term: 'とまと', canonical: 'トマト' }],
      newItems: [{ name: 'ナス', price: 50, category: '野菜', unit: '本' }],
    })
    expect(n).toBe(2)
    expect(h.addItem).toHaveBeenCalledWith('ナス', 50, '野菜', '本')
    expect(h.registerAlias).toHaveBeenCalledWith('とまと', 'トマト')
    expect(h.store.saveMovementToD1.mock.calls.map(c => c[0].id)).toEqual(['r-a', 'r-c'])
    expect(di.showDeliveryModal.value).toBe(false)
    expect(di.deliveryCsv.value).toBe('')
    expect(h.busy.at(-1)).toEqual({ label: '取り込み中…', paintFirst: true })
    await di.onDeliveryImported({ movements: [{ name: 'a' }] })
    expect(h.busy.at(-1)).toEqual({ label: '取り込み中…', paintFirst: false })
  })

  it('ひな形の CSV を名前つきで落とす', () => {
    const clicks = []
    const spy = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function () { clicks.push(this.download) })
    URL.createObjectURL = vi.fn(() => 'blob:x')
    URL.revokeObjectURL = vi.fn()
    di.downloadDeliveryTemplate()
    expect(clicks).toEqual(['納品取込テンプレート.csv'])
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:x')
    spy.mockRestore()
  })
})

describe('過去の棚卸を確定・取消する', () => {
  it('読めなかった行を計画に載せる（無ければ空）', async () => {
    await di.openStocktakeFromFile(file(GOOD_CSV, 'a.csv'))
    expect(di.stocktakePlan.value.rowErrors).toEqual([])
    await di.openStocktakeFromFile(file(GOOD_CSV + '\n2026-06-03,ナス,x', 'a.csv'))
    expect(di.stocktakePlan.value.rowErrors.length).toBeGreaterThan(0)
  })

  it('日ごとの選択を計画へ反映し、閉じると計画を捨てる', async () => {
    di.setStocktakeResolution('2026-06-01', 'replace')       // 計画が無ければ何もしない
    expect(di.stocktakePlan.value).toBeNull()
    await di.openStocktakeFromFile(file(GOOD_CSV, 'a.csv'))
    di.setStocktakeResolution('2026-06-01', 'replace')
    expect(di.stocktakePlan.value.days.map(d => d.resolution)).toEqual(['replace', 'add'])
    di.closeStocktake()
    expect([di.showStocktakeModal.value, di.stocktakePlan.value, di.stocktakeFilename.value]).toEqual([false, null, ''])
  })

  it('計画が無ければ何も送らない', async () => {
    expect(await di.confirmStocktakeImport()).toEqual({ saved: [], failed: [], ok: false })
    expect(h.store.importPastSessionToD1).not.toHaveBeenCalled()
  })

  it('指定した日だけを送り、受け取られた日を端末へ入れる', async () => {
    await di.openStocktakeFromFile(file(GOOD_CSV, 'a.csv'))
    const res = await di.confirmStocktakeImport(['2026-06-02'])
    expect(h.store.importPastSessionToD1.mock.calls.map(c => c[1].date)).toEqual(['2026-06-02'])
    expect(h.importPastSnapshot).toHaveBeenCalledWith(expect.objectContaining({ date: '2026-06-02', sessionId: 's-2026-06-02' }))
    expect(res.saved.map(s => s.date)).toEqual(['2026-06-02'])
  })

  it('取消はサーバーの後に端末の取込ぶんを消す', async () => {
    h.store.cancelPastImportOnD1.mockResolvedValue({ ok: true, removed: 2 })
    h.deleteImportBatchLocal.mockReturnValue(3)
    expect(await di.undoStocktakeImport('imp_1')).toEqual({ ok: true, removedOnServer: 2, removedLocally: 3 })
    expect(h.deleteImportBatchLocal).toHaveBeenCalledWith('imp_1')
  })
})
