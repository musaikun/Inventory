// PDF・Excel から品目を読む処理の今の動き（REF-001。分けて TS にする前に留める）
// - Excel: 自分で作ったテンプレート（1行目が「品目名」）と、業者の帳票（左右2段・行番号 1〜60・「分類」の右がカテゴリ）
// - PDF: 90 度回した業者の帳票（列の見出しの y と、行の x で品目を組む）
// - 品目名から付ける別名（itemsToConfigCSV）
import { describe, it, expect, vi, beforeEach } from 'vitest'

const worker = vi.hoisted(() => ({ parseSpreadsheetInWorker: vi.fn() }))
vi.mock('../utils/spreadsheetWorkerClient.js', () => worker)

const pdf = vi.hoisted(() => ({ pages: [], fail: null, destroyed: 0 }))
vi.mock('pdfjs-dist/legacy/build/pdf.mjs', () => ({
  GlobalWorkerOptions: {},
  getDocument: () => ({
    promise: pdf.fail ? Promise.reject(pdf.fail) : Promise.resolve({
      numPages: pdf.pages.length,
      getPage: async (p) => {
        const pg = pdf.pages[p - 1]
        return {
          rotate: pg.rotate,
          getViewport: () => ({ width: 595.3, height: 841.9 }),
          getTextContent: async () => ({
            items: pg.tokens.map(([str, x, y, width, height]) => ({ str, transform: [1, 0, 0, 1, x, y], width, height })),
          }),
        }
      },
    }),
    // pdfjs 6 は文書に destroy を持たない。片付けは読み込みの task から
    destroy: async () => { pdf.destroyed++ },
  }),
}))

const generic = vi.hoisted(() => ({ parseGenericTable: vi.fn((tokens) => [{ name: '汎用', n: tokens.length }]) }))
vi.mock('../utils/pdfTableParser.js', () => generic)

import { parseExcelFile, excelToCsv, parsePdfFile, itemsToConfigCSV } from './usePdfImporter.js'
import { tokenizeCSV } from '../utils/csvParse.js'

beforeEach(() => {
  worker.parseSpreadsheetInWorker.mockReset()
  pdf.pages = []
  pdf.fail = null
  pdf.destroyed = 0
})

// 業者の帳票の1行（左 = 列3 品目名・列5 単位、右 = 列11 品目名・列15 単位）
const row = (n, cells = {}) => { const r = Array(18).fill(''); r[0] = n; for (const [i, v] of Object.entries(cells)) r[i] = v; return r }

describe('Excel: 自分で作ったテンプレート', () => {
  it('1行目が「品目名」なら全部のシートを列の順に読む。見出しの行と空の名前は飛ばし、別名は 、, ， で分ける', async () => {
    worker.parseSpreadsheetInWorker.mockResolvedValue([
      [[], [' 品目名 ', '単位', '単価', 'カテゴリ', 'エイリアス', '商品コード', 'カテゴリコード', '前月実績', '入数'],
        [' 牛乳 ', '本', '200', '乳製品', 'ミルク、 みるく，m,', 'A1', 'C1', '3', '12'], ['', '個']],
      [['品目名'], ['卵', '', '', '', '', '', '', '', '']],
    ])
    const items = await parseExcelFile(new ArrayBuffer(1))
    expect(worker.parseSpreadsheetInWorker).toHaveBeenCalledWith(expect.any(ArrayBuffer), 'rows')
    expect(items).toEqual([
      { name: '牛乳', unit: '本', price: '200', category: '乳製品', aliases: ['ミルク', 'みるく', 'm'], code: 'A1', categoryCode: 'C1', prevMonth: '3', packQty: '12' },
      { name: '卵', unit: '', price: '', category: '', aliases: [], code: '', categoryCode: '', prevMonth: '', packQty: '' },
    ])
  })
})

describe('Excel: 業者の帳票', () => {
  const header = () => { const r = row('', { 3: '商品名', 1: '商品ｺｰﾄﾞ', 4: '入数', 6: '前月実績', 11: '商品名', 12: '商品コード', 14: '入数', 16: '前月実績' }); return r }

  it('シートが複数なら各シートを読む。左右2段・行番号 1〜60 だけ・見出しから商品コード・入数・前月実績の列を探す', async () => {
    const sheet = [
      row('', { 2: '分類', 4: '123', 5: '飲料' }),
      header(),
      row('1', { 1: 'L1', 3: '牛乳', 4: '6', 5: '本', 6: '2', 11: '豆乳', 12: 'R1', 14: '12', 15: '本', 16: '1' }),
      row('61', { 3: '番号の外' }),
      row('0', { 3: '番号の外' }),
      row('x', { 3: '番号でない' }),
      row(' 60 ', { 11: '右だけ' }),
    ]
    worker.parseSpreadsheetInWorker.mockResolvedValue([sheet, [row('分類', { 1: '食品' }), row('2', { 3: '卵', 5: '個' })]])
    expect(await parseExcelFile(new ArrayBuffer(1))).toEqual([
      { name: '牛乳', unit: '本', category: '飲料', code: 'L1', packQty: '6', prevMonth: '2' },
      { name: '豆乳', unit: '本', category: '飲料', code: 'R1', packQty: '12', prevMonth: '1' },
      { name: '右だけ', unit: '', category: '飲料', code: '', packQty: '', prevMonth: '' },
      // 見出しの無いシートは追加の列が空。「分類」の行も行番号の外なので品目にならない
      { name: '卵', unit: '個', category: '食品', code: '', packQty: '', prevMonth: '' },
    ])
  })

  it('「分類」の右の6つまでに日本語が無ければカテゴリは空。数字だけのものは飛ばす。シートの最初のカテゴリを使い続ける', async () => {
    worker.parseSpreadsheetInWorker.mockResolvedValue([
      [row('', { 1: '分類', 2: '12', 8: '遠すぎる' }), row('1', { 3: 'A' })],
      [row('', { 1: '分類', 2: '99', 3: '近い' }), row('1', { 3: 'B' }), row('', { 1: '分類', 2: '後の分類' }), row('2', { 3: 'C' })],
      [row('', { 1: '分類', 7: 'ちょうど6つ目' }), row('1', { 3: 'D' })],
    ])
    const items = await parseExcelFile(new ArrayBuffer(1))
    expect(items.map((i) => [i.name, i.category])).toEqual([['A', ''], ['B', '近い'], ['C', '近い'], ['D', 'ちょうど6つ目']])
  })

  it('シートが1つなら「業態名」の行ごとに区切り、区切りごとにカテゴリを探し直す', async () => {
    worker.parseSpreadsheetInWorker.mockResolvedValue([[
      row('業態名'), row('', { 1: '分類', 2: '飲料' }), row('1', { 3: 'コーラ' }),
      row('業態名'), row('', { 1: '分類', 2: '食品' }), row('1', { 3: '卵' }),
    ]])
    const items = await parseExcelFile(new ArrayBuffer(1))
    expect(items.map((i) => [i.name, i.category])).toEqual([['コーラ', '飲料'], ['卵', '食品']])
  })

  it('空のブックは品目0件。CSV にするときは worker に csv で頼む', async () => {
    worker.parseSpreadsheetInWorker.mockResolvedValueOnce([])
    expect(await parseExcelFile(new ArrayBuffer(1))).toEqual([])
    worker.parseSpreadsheetInWorker.mockResolvedValueOnce('a,b')
    expect(await excelToCsv(new ArrayBuffer(1))).toBe('a,b')
    expect(worker.parseSpreadsheetInWorker).toHaveBeenLastCalledWith(expect.any(ArrayBuffer), 'csv')
  })
})

describe('PDF: 90 度回した業者の帳票', () => {
  // [文字, x, y, 幅, 高さ]。回した紙では y が列（見出しの y ≒ データの y）、x が行
  const rotatedPage = () => ({
    rotate: 90,
    tokens: [
      // 分類: 同じ x の日本語がカテゴリ、小さな整数（1〜999）が分類コード。日付・見出し・コードの字は除く
      ['分類', 600, 100, 20, 10], ['離れた字', 607, 110, 30, 10], ['2026年4月', 601, 120, 40, 10], ['店舗名', 600, 130, 30, 10],
      ['カテゴリｺｰﾄﾞ', 602, 140, 40, 10], ['飲料', 602, 150, 20, 10], ['120', 599, 160, 15, 10],
      // 行番号（x が行の位置。表の x の上限 = 最大 + 20）
      ['1', 300, 50, 5, 10], ['2', 280, 50, 5, 10], ['3', 260, 50, 5, 10],
      // 列の見出し
      ['商品名', 520, 539, 30, 10], ['単位', 520, 647, 20, 10], ['商品コード', 520, 700, 40, 10],
      ['入数', 520, 760, 20, 10], ['前月実績', 520, 820, 40, 10],
      // 品目名（同じ x の2つは1つにつなぐ）・下の端の字（x<130）・表の外（x が上限より大きい）
      ['豆乳', 300, 530, 20, 10], ['２００ｍｌ', 302, 545, 30, 10], ['コーラ', 280, 539, 30, 10],
      ['メタ', 100, 539, 20, 10], ['表の外', 400, 539, 30, 10], [' ', 290, 539, 5, 10],
      // 単位・コード（60 以下の数は行番号なのでコードにしない）・入数・前月実績
      // 同じ行に候補が2つあれば見出しの y に近い方（箱は 33 離れている）。60 以下の数は行番号なのでコードにしない
      ['箱', 300, 680, 10, 10], ['本', 300, 647, 10, 10], ['缶', 281, 650, 10, 10],
      ['7', 280, 700, 5, 10], ['1001', 300, 700, 20, 10], ['1002', 280, 700, 20, 10], ['5', 290, 705, 5, 10],
      ['12', 300, 760, 10, 10], ['3', 280, 820, 5, 10],
    ],
  })

  it('見出しの y と行の x で品目を組む', async () => {
    pdf.pages = [rotatedPage()]
    const progress = []
    const out = await parsePdfFile(new ArrayBuffer(1), { onProgress: (p) => progress.push(p) })
    expect(out.items).toEqual([
      { name: 'コーラ', unit: '缶', category: '飲料', categoryCode: '120', code: '1002', packQty: '', prevMonth: '3' },
      { name: '豆乳 ２００ｍｌ', unit: '本', category: '飲料', categoryCode: '120', code: '1001', packQty: '12', prevMonth: '' },
    ])
    expect(progress).toEqual([{ current: 1, total: 1 }])
    expect(pdf.destroyed).toBe(1)
    // 空の字は捨て、幅と高さも持って出る（表に均すときに使う）
    expect(out.pages[0].rotate).toBe(90)
    expect(out.pages[0].tokens).toHaveLength(rotatedPage().tokens.length - 1)
    expect(out.pages[0].tokens[0]).toEqual({ text: '分類', x: 600, y: 100, w: 20, h: 10 })
    expect(out.debugLines[0]).toBe('pageW=595 pageH=842 rotate=90')
    expect(out.debugLines[1]).toBe('x= 280  y= 820  "3"')
  })

  it('「商品名」の見出しが無い紙は、回していない（0・360 度）ときだけ汎用の読み方に回す', async () => {
    const t = [['品名', 300, 539, 20, 10], ['牛乳', 300, 520, 20, 10]]
    pdf.pages = [{ rotate: 90, tokens: t }, { rotate: 180, tokens: t }, { rotate: 0, tokens: t }, { rotate: 360, tokens: t }]
    const out = await parsePdfFile(new ArrayBuffer(1))
    expect(out.items).toEqual([{ name: '汎用', n: 2 }, { name: '汎用', n: 2 }])
    expect(out.pages.map((p) => p.rotate)).toEqual([90, 180, 0, 360])
    expect(out.debugLines.filter((l) => l.startsWith('pageW='))).toHaveLength(1)
  })

  it('単位・コードなどの見出しが無ければ、その欄は空', async () => {
    pdf.pages = [{ rotate: 90, tokens: [['商品名', 520, 539, 30, 10], ['牛乳', 300, 530, 20, 10]] }]
    expect((await parsePdfFile(new ArrayBuffer(1))).items).toEqual([
      { name: '牛乳', unit: '', category: '', categoryCode: '', code: '', packQty: '', prevMonth: '' },
    ])
  })

  it('読めない PDF は分かる文で失敗し、取り消しは AbortError', async () => {
    pdf.fail = new Error('bad xref')
    await expect(parsePdfFile(new ArrayBuffer(1))).rejects.toThrow('PDFの読み込みに失敗しました。ファイルが壊れているか、対応していない形式の可能性があります。(bad xref)')
    pdf.fail = Object.assign(new Error('x'), { name: 'AbortError' })
    await expect(parsePdfFile(new ArrayBuffer(1))).rejects.toMatchObject({ name: 'AbortError' })
    pdf.fail = null
    pdf.pages = [rotatedPage()]
    const ac = new AbortController(); ac.abort()
    await expect(parsePdfFile(new ArrayBuffer(1), { signal: ac.signal })).rejects.toMatchObject({ name: 'AbortError', message: 'キャンセルされました' })
    expect(pdf.destroyed).toBe(1)
  })
})

describe('itemsToConfigCSV — 品目名から別名を付ける', () => {
  const cells = (csv) => tokenizeCSV(csv).rows.map((r) => r.cols)
  const aliasesOf = (item) => cells(itemsToConfigCSV([item]))[1][4]

  it('カテゴリと入力した別名を先に、規則で足す別名を後ろに、重ならないように並べる', () => {
    expect(aliasesOf({ name: '豆乳 200ml', category: '飲料', aliases: ['ソイ', ''] })).toBe('飲料,ソイ,ソイミルク')
  })
  it('ジンジャーエールにジンの別名を付けない・当たる規則は全部足す', () => {
    expect(aliasesOf({ name: 'ジンジャーエール' })).toBe('ジンジャー,ジンジャーエール')
    expect(aliasesOf({ name: 'ドライジン' })).toBe('')
    expect(aliasesOf({ name: 'ジンソーダ' })).toBe('ジン,gin')
    expect(aliasesOf({ name: '牛乳プリン（卵）' })).toBe('ミルク,たまご,エッグ')
  })
  it('別名が配列でなければ使わない。欠けた欄は空のセル', () => {
    const rows = cells(itemsToConfigCSV([{ name: 'X', aliases: 'a,b', price: 0 }]))
    expect(rows[0]).toEqual(['品目名', '単位', '単価', 'カテゴリ', 'エイリアス', '商品コード', 'カテゴリコード', '前月実績', '入数'])
    expect(rows[1]).toEqual(['X', '', '0', '', '', '', '', '', ''])
  })
})
