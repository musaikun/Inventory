/**
 * 帳票の中身（User決定 2026-12-04・モック https://claude.ai/artifact/3qCHeCwgRuQB8JVDCdPtwN）。
 * ここは表を返すだけ（純関数）。PDF・Excel・CSV にするのは utils/reportFile.js。
 *
 * 帳票の形: { kind, title, meta: string[], cols: [{ key, label, num?, money? }], rows: object[], total: object|null }
 * - key は CSV の見出し（ほかのソフトが読む英字）、label は PDF・Excel の見出し
 * - money の列は、金額を見る権限が無い人には出さない（呼び出し側で money=false）
 * - 合計（total）は PDF・Excel だけ。CSV には入れない（1行1件）
 *
 * 期間は月（1日〜末日）。単価は棚卸したときの単価（棚卸の明細の unitPrice。無ければ今の品目の単価）
 */
import { sortByCategoryAndCode, categoryOrderOf } from './snapshotView'
import { theoreticalStock, countMoment } from './theoreticalStock.js'
import { isRecord } from '../composables/configShape.js'
import type { ReportCol, ReportDoc } from '../utils/reportFile.js'

type Rec = Record<string, unknown>
/** 日付のある記録（棚卸・入出庫）。中の行は確かめてから読む */
type Dated = Rec & { date: string }
/** 帳票に使う設定（品目ごとの表は外から来るので unknown で読む） */
export interface ReportConfig {
  categories?: Record<string, unknown>; categoryCodes?: Record<string, unknown>
  codes?: Record<string, unknown>; prices?: Record<string, unknown>; units?: Record<string, unknown>
}
export interface ReportRange { from: string; to: string }
export type BuiltReport = ReportDoc & { kind: 'stocktake' | 'ledger' | 'moves' }

const _isDated = (v: unknown): v is Dated => isRecord(v) && typeof v.date === 'string' && v.date !== ''
const _rows = (v: unknown): Rec[] => (Array.isArray(v) ? v.filter(isRecord) : [])
const _name = (l: Rec): string => (typeof l.item === 'string' ? l.item : '')

const _pad = (n: number): string => String(n).padStart(2, '0')
/** 'YYYY-MM' → { from, to }（その月の1日〜末日） */
export function monthRange(ym: unknown): ReportRange {
  const [y = NaN, m = NaN] = String(ym).split('-').map(Number)
  const last = new Date(y, m, 0).getDate()
  return { from: `${y}-${_pad(m)}-01`, to: `${y}-${_pad(m)}-${_pad(last)}` }
}
const _prevDay = (d: string): string => { const t = new Date(`${d}T12:00:00`); t.setDate(t.getDate() - 1); return `${t.getFullYear()}-${_pad(t.getMonth() + 1)}-${_pad(t.getDate())}` }
const _slash = (d: unknown): string => String(d || '').replaceAll('-', '/')
const _r = (v: number): number => Math.round(v * 1000) / 1000
const _n = (v: unknown): number | null => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v))
const _byTime = (a: Rec, b: Rec): number => String(a.date).localeCompare(String(b.date)) || String(a.savedAt ?? '').localeCompare(String(b.savedAt ?? ''))

/** 期間の中でいちばん新しい棚卸（月末の棚卸） */
export function closingSnapshot(snapshots: readonly unknown[] | null | undefined, { from, to }: ReportRange): Dated | null {
  return (snapshots ?? []).filter(_isDated).filter(s => s.date >= from && s.date <= to).sort(_byTime).pop() ?? null
}
const _line = (snap: Rec | null, item: string): Rec | null => _rows(snap?.items).find(it => it.item === item) ?? null
const _counted = (it: Rec | null | undefined): number | null => (it && it.qty !== null && it.qty !== undefined && it.qty !== '' ? Number(it.qty) : null)

function _order(names: string[], config: ReportConfig): string[] {
  return sortByCategoryAndCode(names, { categories: config.categories ?? {}, codes: config.codes ?? {}, categoryOrder: categoryOrderOf(config) })
}
const _keepMoney = (money: boolean) => (c: ReportCol): boolean => money || !c.money

/** 棚卸表の1行（コード・分類・単位・単価は記録に無ければ今の品目リストから） */
function _stocktakeRow(date: unknown, name: string, it: Rec, qty: number, config: ReportConfig): Rec & { amount: number | null } {
  const price = _n(it.unitPrice) ?? _n(config.prices?.[name])
  const amount = price != null ? Math.round(qty * price) : null
  return { date, item_code: it.code ?? config.codes?.[name] ?? '', item: name, category: it.category ?? config.categories?.[name] ?? '',
    unit: it.unit ?? config.units?.[name] ?? '', qty, unit_price: price, amount }
}

/** 棚卸表: 期間の最後の棚卸の、品目ごとの数・単価・金額 */
export function buildStocktakeReport(
  snapshots: readonly unknown[] | null | undefined, config: ReportConfig,
  { from, to, money = true }: ReportRange & { money?: boolean },
): BuiltReport | null {
  const snap = closingSnapshot(snapshots, { from, to })
  if (!snap) return null
  const items = _rows(snap.items).filter(it => _name(it) && _counted(it) != null)
  const by = new Map(items.map(it => [_name(it), it]))
  const rows: Rec[] = []
  let sum = 0
  for (const name of _order([...by.keys()], config)) {
    const it = by.get(name)
    const qty = _counted(it)
    if (!it || qty == null) continue   // 上で数のある行だけにしてある（型のため）
    const row = _stocktakeRow(snap.date, name, it, qty, config)
    if (row.amount != null) sum += row.amount
    rows.push(row)
  }
  const cols = ([
    { key: 'date', label: '棚卸日' }, { key: 'item_code', label: '品目コード' }, { key: 'item', label: '品目' }, { key: 'category', label: '分類' },
    { key: 'unit', label: '単位' }, { key: 'qty', label: '数量', num: true }, { key: 'unit_price', label: '単価', num: true, money: true },
    { key: 'amount', label: '金額', num: true, money: true },
  ] satisfies ReportCol[]).filter(_keepMoney(money))
  const who = _rows(snap.participants).map(p => p.name).filter(Boolean).join('・')
  return {
    kind: 'stocktake', title: '棚卸表',
    meta: [`棚卸日 ${_slash(snap.date)}`, ...(who ? [`担当 ${who}`] : [])],
    cols, rows, total: money ? { item: '合計', amount: rows.some(r => r.amount != null) ? sum : null } : null,
  }
}

/** 入出庫の明細の数（正の数だけ。それ以外は数えない） */
function _qtyOf(l: Rec): number | null {
  const q = Number(l.qty)
  return Number.isFinite(q) && q > 0 ? q : null
}

/** 期間の入庫・出庫の合計 */
function _periodInOut(name: string, moves: readonly Rec[], from: string, to: string): { inQ: number, outQ: number } {
  let inQ = 0, outQ = 0
  for (const m of moves) {
    if (String(m.date) < from || String(m.date) > to) continue
    for (const l of _rows(m.lines)) {
      const q = l.item === name ? _qtyOf(l) : null
      if (q == null) continue
      if (m.type === 'out') outQ += q; else inQ += q
    }
  }
  return { inQ, outQ }
}

/** 差 = 実棚 − 数えた時点の帳簿（期首 + 期間の初めから数えた時点までの入出庫） */
function _countDiff(name: string, counted: number, opening: number, { close, it, moves, from }: { close: Dated | null, it: Rec | null, moves: readonly Rec[], from: string }): number {
  const at = countMoment(close, it)
  const inPeriod = moves.filter(m => String(m.date) >= from && (String(m.date) < at.date || (m.date === at.date && String(m.savedAt ?? '') < String(at.savedAt ?? ''))))
  let b = opening
  for (const m of inPeriod) for (const l of _rows(m.lines)) {
    const q = l.item === name ? _qtyOf(l) : null
    if (q != null) b += m.type === 'out' ? -q : q
  }
  return _r(counted - b)
}

/** 表に出す品目: 期首と期末の棚卸で数えた品目と、期間の入出庫の品目 */
function _ledgerNames(before: readonly Dated[], close: Dated | null, moves: readonly Rec[], from: string, to: string): Set<string> {
  const names = new Set<string>()
  for (const s of [...before.slice(-1), close]) if (s) for (const it of _rows(s.items)) if (_name(it) && _counted(it) != null) names.add(_name(it))
  for (const m of moves) if (String(m.date) >= from && String(m.date) <= to) for (const l of _rows(m.lines)) if (_name(l)) names.add(_name(l))
  return names
}

interface LedgerCtx { before: readonly Dated[], moves: readonly Rec[], close: Dated | null, config: ReportConfig, from: string, to: string }
/** 在庫受払表の1行と、合計に足す期末金額・差の金額 */
function _ledgerLine(name: string, { before, moves, close, config, from, to }: LedgerCtx): { row: Rec, amount: number | null, diffYen: number | null } {
  const open = theoreticalStock(name, before, moves, { asOf: _prevDay(from) })
  const { inQ, outQ } = _periodInOut(name, moves, from, to)
  const opening = open?.qty ?? 0
  const book = _r(opening + inQ - outQ)
  const it = _line(close, name)
  const counted = _counted(it)
  const diff = counted != null ? _countDiff(name, counted, opening, { close, it, moves, from }) : null
  const price = _n(it?.unitPrice) ?? _n(config.prices?.[name])
  const amount = price != null ? Math.round((counted ?? book) * price) : null
  const row = { period_from: from, period_to: to, item_code: config.codes?.[name] ?? it?.code ?? '', item: name,
    unit: it?.unit ?? config.units?.[name] ?? '', opening_qty: _r(opening), in_qty: _r(inQ), out_qty: _r(outQ),
    book_qty: book, counted_qty: counted, diff_qty: diff, unit_price: price, closing_amount: amount }
  return { row, amount, diffYen: diff != null && price != null ? Math.round(diff * price) : null }
}

/**
 * 在庫受払表: 品目ごとに 期首（期間の前日の帳簿）＋入庫−出庫＝帳簿（期末）、実棚（期間の最後の棚卸）と差。
 * 差は「実棚 −（数えた時点の帳簿）」。月末に数えていれば帳簿（期末）との差と同じ。
 */
export function buildLedgerReport(
  snapshots: readonly unknown[] | null | undefined, movements: readonly unknown[] | null | undefined, config: ReportConfig,
  { from, to, money = true }: ReportRange & { money?: boolean },
): BuiltReport | null {
  const moves = (movements ?? []).filter(isRecord).filter(m => !m.deletedAt)
  const before = (snapshots ?? []).filter(_isDated).filter(s => s.date < from)
  const close = closingSnapshot(snapshots, { from, to })
  const names = _ledgerNames(before, close, moves, from, to)
  if (!names.size) return null
  const rows: Rec[] = []
  let sum = 0, diffSum = 0
  for (const name of _order([...names], config)) {
    const { row, amount, diffYen } = _ledgerLine(name, { before, moves, close, config, from, to })
    if (amount != null) sum += amount
    if (diffYen != null) diffSum += diffYen
    rows.push(row)
  }
  const prev = before.length ? [...before].sort(_byTime).pop() : null
  const cols = ([
    { key: 'period_from', label: '期間の初め', csvOnly: true }, { key: 'period_to', label: '期間の終わり', csvOnly: true },
    { key: 'item_code', label: '品目コード', csvOnly: true },
    { key: 'item', label: '品目' }, { key: 'unit', label: '単位' },
    { key: 'opening_qty', label: '期首', num: true }, { key: 'in_qty', label: '入庫', num: true }, { key: 'out_qty', label: '出庫', num: true },
    { key: 'book_qty', label: '帳簿', num: true }, { key: 'counted_qty', label: '実棚', num: true }, { key: 'diff_qty', label: '差', num: true, sign: true },
    { key: 'unit_price', label: '単価', num: true, money: true }, { key: 'closing_amount', label: '期末金額', num: true, money: true },
  ] satisfies ReportCol[]).filter(_keepMoney(money))
  return {
    kind: 'ledger', title: '在庫受払表',
    meta: [`期間 ${_slash(from)}〜${_slash(to)}`, prev ? `期首 ${_slash(prev.date)} 棚卸` : '期首 棚卸なし（0から）', close ? `実棚 ${_slash(close.date)} 棚卸` : '実棚 この期間の棚卸なし'],
    cols, rows,
    total: money ? { item: '合計', diff_qty: rows.some(r => r.diff_qty != null && r.unit_price != null) ? diffSum : null, closing_amount: rows.some(r => r.closing_amount != null) ? sum : null, _diffYen: true } : null,
    note: '帳簿＝期首＋入庫−出庫。差＝実棚−数えた時点の帳簿（マイナスは記録していない出庫・ロス・数え違いの候補）',
  }
}

/** 入出庫台帳: 1行＝入出庫1件の品目1つ。取り消した記録も「取消」として残す */
export function buildMovementLedger(movements: readonly unknown[] | null | undefined, config: ReportConfig, { from, to }: ReportRange): BuiltReport | null {
  const list = (movements ?? []).filter(_isDated).filter(m => m.date >= from && m.date <= to).sort(_byTime)
  if (!list.length) return null
  const rows: Rec[] = []
  for (const m of list) for (const l of _rows(m.lines)) {
    const item = _name(l)
    if (!item) continue
    rows.push({ id: m.id ?? '', date: m.date, type: m.type === 'out' ? 'out' : 'in', type_label: m.type === 'out' ? '出庫' : '入庫',
      item_code: config.codes?.[item] ?? '', item, qty: _n(l.qty), unit: l.unit || config.units?.[item] || '',
      note: m.note ?? '', by: m.by ?? '', voided: m.deletedAt ? 1 : 0, voided_label: m.deletedAt ? '取消' : '' })
  }
  return {
    kind: 'moves', title: '入出庫台帳',
    meta: [`期間 ${_slash(from)}〜${_slash(to)}`],
    cols: [
      { key: 'id', label: 'ID', csvOnly: true }, { key: 'date', label: '日付' },
      { key: 'type', label: '種類', csvOnly: true }, { key: 'type_label', label: '種類', viewOnly: true },
      { key: 'item_code', label: '品目コード', csvOnly: true }, { key: 'item', label: '品目' },
      { key: 'qty', label: '数量', num: true }, { key: 'unit', label: '単位' }, { key: 'note', label: 'メモ' }, { key: 'by', label: '記録した人' },
      { key: 'voided', label: '取消', csvOnly: true }, { key: 'voided_label', label: '取消', viewOnly: true },
    ],
    rows, total: null,
  }
}
