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
import { sortByCategoryAndCode, categoryOrderOf } from './snapshotView.js'
import { theoreticalStock, countMoment } from './theoreticalStock.js'

const _pad = n => String(n).padStart(2, '0')
/** 'YYYY-MM' → { from, to }（その月の1日〜末日） */
export function monthRange(ym) {
  const [y, m] = String(ym).split('-').map(Number)
  const last = new Date(y, m, 0).getDate()
  return { from: `${y}-${_pad(m)}-01`, to: `${y}-${_pad(m)}-${_pad(last)}` }
}
const _prevDay = d => { const t = new Date(`${d}T12:00:00`); t.setDate(t.getDate() - 1); return `${t.getFullYear()}-${_pad(t.getMonth() + 1)}-${_pad(t.getDate())}` }
const _slash = d => String(d || '').replaceAll('-', '/')
const _r = v => Math.round(v * 1000) / 1000
const _n = v => (v === '' || v == null || !Number.isFinite(Number(v)) ? null : Number(v))
const _byTime = (a, b) => String(a.date).localeCompare(String(b.date)) || String(a.savedAt ?? '').localeCompare(String(b.savedAt ?? ''))

/** 期間の中でいちばん新しい棚卸（月末の棚卸） */
export function closingSnapshot(snapshots, { from, to }) {
  return [...(snapshots ?? [])].filter(s => s?.date && s.date >= from && s.date <= to).sort(_byTime).pop() ?? null
}
const _line = (snap, item) => (snap?.items ?? []).find(it => it?.item === item) ?? null
const _counted = it => (it && it.qty !== null && it.qty !== undefined && it.qty !== '' ? Number(it.qty) : null)

function _order(names, config) {
  return sortByCategoryAndCode(names, { categories: config.categories ?? {}, codes: config.codes ?? {}, categoryOrder: categoryOrderOf(config) })
}
const _keepMoney = money => c => money || !c.money

/** 棚卸表: 期間の最後の棚卸の、品目ごとの数・単価・金額 */
export function buildStocktakeReport(snapshots, config, { from, to, money = true } = {}) {
  const snap = closingSnapshot(snapshots, { from, to })
  if (!snap) return null
  const items = (snap.items ?? []).filter(it => it?.item && _counted(it) != null)
  const by = new Map(items.map(it => [it.item, it]))
  const rows = []
  let sum = 0
  for (const name of _order([...by.keys()], config)) {
    const it = by.get(name)
    const qty = _counted(it)
    const price = _n(it.unitPrice) ?? _n(config.prices?.[name])
    const amount = price != null ? Math.round(qty * price) : null
    if (amount != null) sum += amount
    rows.push({ date: snap.date, item_code: it.code ?? config.codes?.[name] ?? '', item: name, category: it.category ?? config.categories?.[name] ?? '',
      unit: it.unit ?? config.units?.[name] ?? '', qty, unit_price: price, amount })
  }
  const cols = [
    { key: 'date', label: '棚卸日' }, { key: 'item_code', label: '品目コード' }, { key: 'item', label: '品目' }, { key: 'category', label: '分類' },
    { key: 'unit', label: '単位' }, { key: 'qty', label: '数量', num: true }, { key: 'unit_price', label: '単価', num: true, money: true },
    { key: 'amount', label: '金額', num: true, money: true },
  ].filter(_keepMoney(money))
  const who = (snap.participants ?? []).map(p => p?.name).filter(Boolean).join('・')
  return {
    kind: 'stocktake', title: '棚卸表',
    meta: [`棚卸日 ${_slash(snap.date)}`, ...(who ? [`担当 ${who}`] : [])],
    cols, rows, total: money ? { item: '合計', amount: rows.some(r => r.amount != null) ? sum : null } : null,
  }
}

/**
 * 在庫受払表: 品目ごとに 期首（期間の前日の帳簿）＋入庫−出庫＝帳簿（期末）、実棚（期間の最後の棚卸）と差。
 * 差は「実棚 −（数えた時点の帳簿）」。月末に数えていれば帳簿（期末）との差と同じ。
 */
export function buildLedgerReport(snapshots, movements, config, { from, to, money = true } = {}) {
  const moves = (movements ?? []).filter(m => m && !m.deletedAt)
  const before = (snapshots ?? []).filter(s => s?.date && s.date < from)
  const close = closingSnapshot(snapshots, { from, to })
  const upto = (snapshots ?? []).filter(s => s?.date && s.date <= to)
  const names = new Set()
  for (const s of [...before.slice(-1), close].filter(Boolean)) for (const it of s.items ?? []) if (it?.item && _counted(it) != null) names.add(it.item)
  for (const m of moves) if (m.date >= from && m.date <= to) for (const l of m.lines ?? []) if (l?.item) names.add(l.item)
  if (!names.size) return null
  const rows = []
  let sum = 0, diffSum = 0
  for (const name of _order([...names], config)) {
    const open = theoreticalStock(name, before, moves, { asOf: _prevDay(from) })
    let inQ = 0, outQ = 0
    for (const m of moves) {
      if (m.date < from || m.date > to) continue
      for (const l of m.lines ?? []) {
        if (l?.item !== name) continue
        const q = Number(l.qty)
        if (!Number.isFinite(q) || q <= 0) continue
        if (m.type === 'out') outQ += q; else inQ += q
      }
    }
    const opening = open?.qty ?? 0
    const book = _r(opening + inQ - outQ)
    const it = _line(close, name)
    const counted = _counted(it)
    let diff = null
    if (counted != null) {
      const at = countMoment(close, it)
      const inPeriod = moves.filter(m => m.date >= from && (m.date < at.date || (m.date === at.date && String(m.savedAt ?? '') < String(at.savedAt ?? ''))))
      // 数えた時点の帳簿 = 期首 + 期間の初めから数えた時点までの入出庫
      let b = opening
      for (const m of inPeriod) for (const l of m.lines ?? []) {
        if (l?.item !== name) continue
        const q = Number(l.qty)
        if (Number.isFinite(q) && q > 0) b += m.type === 'out' ? -q : q
      }
      diff = _r(counted - b)
    }
    const price = _n(it?.unitPrice) ?? _n(config.prices?.[name])
    const closingQty = counted ?? book
    const amount = price != null ? Math.round(closingQty * price) : null
    if (amount != null) sum += amount
    if (diff != null && price != null) diffSum += Math.round(diff * price)
    rows.push({ period_from: from, period_to: to, item_code: config.codes?.[name] ?? it?.code ?? '', item: name,
      unit: it?.unit ?? config.units?.[name] ?? '', opening_qty: _r(opening), in_qty: _r(inQ), out_qty: _r(outQ),
      book_qty: book, counted_qty: counted, diff_qty: diff, unit_price: price, closing_amount: amount })
  }
  const prev = before.length ? [...before].sort(_byTime).pop() : null
  const cols = [
    { key: 'period_from', label: '期間の初め', csvOnly: true }, { key: 'period_to', label: '期間の終わり', csvOnly: true },
    { key: 'item_code', label: '品目コード', csvOnly: true },
    { key: 'item', label: '品目' }, { key: 'unit', label: '単位' },
    { key: 'opening_qty', label: '期首', num: true }, { key: 'in_qty', label: '入庫', num: true }, { key: 'out_qty', label: '出庫', num: true },
    { key: 'book_qty', label: '帳簿', num: true }, { key: 'counted_qty', label: '実棚', num: true }, { key: 'diff_qty', label: '差', num: true, sign: true },
    { key: 'unit_price', label: '単価', num: true, money: true }, { key: 'closing_amount', label: '期末金額', num: true, money: true },
  ].filter(_keepMoney(money))
  return {
    kind: 'ledger', title: '在庫受払表',
    meta: [`期間 ${_slash(from)}〜${_slash(to)}`, prev ? `期首 ${_slash(prev.date)} 棚卸` : '期首 棚卸なし（0から）', close ? `実棚 ${_slash(close.date)} 棚卸` : '実棚 この期間の棚卸なし'],
    cols, rows,
    total: money ? { item: '合計', diff_qty: rows.some(r => r.diff_qty != null && r.unit_price != null) ? diffSum : null, closing_amount: rows.some(r => r.closing_amount != null) ? sum : null, _diffYen: true } : null,
    note: '帳簿＝期首＋入庫−出庫。差＝実棚−数えた時点の帳簿（マイナスは記録していない出庫・ロス・数え違いの候補）',
  }
}

/** 入出庫台帳: 1行＝入出庫1件の品目1つ。取り消した記録も「取消」として残す */
export function buildMovementLedger(movements, config, { from, to } = {}) {
  const list = (movements ?? []).filter(m => m?.date && m.date >= from && m.date <= to).sort(_byTime)
  if (!list.length) return null
  const rows = []
  for (const m of list) for (const l of m.lines ?? []) {
    if (!l?.item) continue
    rows.push({ id: m.id ?? '', date: m.date, type: m.type === 'out' ? 'out' : 'in', type_label: m.type === 'out' ? '出庫' : '入庫',
      item_code: config.codes?.[l.item] ?? '', item: l.item, qty: _n(l.qty), unit: l.unit || config.units?.[l.item] || '',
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
