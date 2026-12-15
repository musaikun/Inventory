// @vitest-environment node
// ↑ ブラウザの機能を使わないテスト。jsdom の用意を省いて速く回す（関門の時間）
import { describe, it, expect } from 'vitest'
import { monthRange, buildStocktakeReport, buildLedgerReport, buildMovementLedger } from './reportBuild.js'
import { reportCsvRows, reportXlsxRows, reportHtml } from '../utils/reportFile.js'

const config = { order: ['トマト', '玉ねぎ'], units: { トマト: '個', 玉ねぎ: 'kg' }, prices: { トマト: 50, 玉ねぎ: 200 }, codes: { トマト: 'T1' }, categories: {} }
const snap = (date, items, savedAt = `${date}T20:00:00.000Z`) => ({ date, savedAt, items, participants: [{ name: '山田' }] })
const mv = (date, type, item, qty, extra = {}) => ({ id: `${date}${type}${item}`, date, type, savedAt: `${date}T10:00:00.000Z`, lines: [{ item, qty }], ...extra })

const snaps = [
  snap('2026-11-30', [{ item: 'トマト', qty: 100, unitPrice: 40 }, { item: '玉ねぎ', qty: 20, unitPrice: 200 }]),
  snap('2026-12-31', [{ item: 'トマト', qty: 130, unitPrice: 48 }, { item: '玉ねぎ', qty: 18, unitPrice: 200 }]),
]
const moves = [
  mv('2026-12-02', 'in', 'トマト', 180), mv('2026-12-05', 'out', 'トマト', 145),
  mv('2026-12-09', 'in', '玉ねぎ', 10), mv('2026-12-10', 'out', '玉ねぎ', 3, { deletedAt: '2026-12-10T11:00:00Z' }),
]

describe('帳票', () => {
  it('月の範囲', () => {
    expect(monthRange('2026-02')).toEqual({ from: '2026-02-01', to: '2026-02-28' })
    expect(monthRange('2026-12')).toEqual({ from: '2026-12-01', to: '2026-12-31' })
  })

  it('棚卸表: 月の最後の棚卸を、棚卸したときの単価で。合計あり', () => {
    const r = buildStocktakeReport(snaps, config, monthRange('2026-12'))
    expect(r.meta).toEqual(['棚卸日 2026/12/31', '担当 山田'])
    expect(r.rows.map(x => [x.item, x.qty, x.unit_price, x.amount])).toEqual([['トマト', 130, 48, 6240], ['玉ねぎ', 18, 200, 3600]])
    expect(r.total.amount).toBe(9840)
    expect(buildStocktakeReport(snaps, config, monthRange('2026-10'))).toBeNull()
  })

  it('棚卸表: 金額の権限が無ければ単価・金額の列なし・合計なし', () => {
    const r = buildStocktakeReport(snaps, config, { ...monthRange('2026-12'), money: false })
    expect(r.cols.map(c => c.key)).not.toContain('amount')
    expect(r.total).toBeNull()
  })

  it('在庫受払表: 期首＋入庫−出庫＝帳簿、実棚との差（取り消した入出庫は数えない）', () => {
    const r = buildLedgerReport(snaps, moves, config, monthRange('2026-12'))
    const t = r.rows.find(x => x.item === 'トマト')
    expect([t.opening_qty, t.in_qty, t.out_qty, t.book_qty, t.counted_qty, t.diff_qty]).toEqual([100, 180, 145, 135, 130, -5])
    const o = r.rows.find(x => x.item === '玉ねぎ')
    expect([o.opening_qty, o.in_qty, o.out_qty, o.book_qty, o.counted_qty, o.diff_qty]).toEqual([20, 10, 0, 30, 18, -12])
    expect(r.total.closing_amount).toBe(130 * 48 + 18 * 200)
    expect(r.meta).toEqual(['期間 2026/12/01〜2026/12/31', '期首 2026/11/30 棚卸', '実棚 2026/12/31 棚卸'])
  })

  it('在庫受払表: 月の途中に数えたら、差はそのときの帳簿と比べる', () => {
    const mid = [snaps[0], snap('2026-12-20', [{ item: 'トマト', qty: 130 }])]
    const r = buildLedgerReport(mid, [...moves, mv('2026-12-25', 'in', 'トマト', 50)], config, monthRange('2026-12'))
    const t = r.rows.find(x => x.item === 'トマト')
    expect(t.book_qty).toBe(185)       // 100+230-145
    expect(t.diff_qty).toBe(-5)        // 130 − (100+180−145)
  })

  it('入出庫台帳: 取り消した記録も「取消」で残す', () => {
    const r = buildMovementLedger(moves, config, monthRange('2026-12'))
    expect(r.rows).toHaveLength(4)
    expect(r.rows[3]).toMatchObject({ item: '玉ねぎ', type: 'out', voided: 1, voided_label: '取消' })
  })

  it('CSV は英字の見出し・合計なし。Excel は日本語の見出しと合計。PDF の HTML は文字を逃がす', () => {
    const r = buildStocktakeReport(snaps, config, monthRange('2026-12'))
    const csv = reportCsvRows(r)
    expect(csv[0]).toEqual(['date', 'item_code', 'item', 'category', 'unit', 'qty', 'unit_price', 'amount'])
    expect(csv).toHaveLength(3)
    const x = reportXlsxRows(r)
    expect(x[0]).toEqual(['棚卸表'])
    expect(x[3][2]).toBe('品目')
    expect(x[x.length - 1]).toContain(9840)
    const html = reportHtml({ ...r, rows: [{ ...r.rows[0], item: '<b>x</b>' }] }, { store: 'A&B' })
    expect(html).toContain('&lt;b&gt;x&lt;/b&gt;')
    expect(html).toContain('A&amp;B')
  })
})
