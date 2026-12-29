/**
 * 書き出す中身（表）を組み立てる（User決定 2026-10-17・モック docs/mocks/export-v2.html）。
 * ここは表（行の配列）を返すだけ。ファイル（CSV / Excel）にするのは utils/exportFile.js。
 *
 * - 並びはどれもジャンル順 → 商品コード順（ジャンルの順は取り込み元の分類コードを優先）
 * - 品目リスト: このアプリの形。そのまま「取り込む › 品目リスト」に入れると問いなしで読める
 *   （見出しの名前で列を決める。utils/itemImport.js の ownItemMapping）。非表示の品目は選んだときだけ（「非表示」の列に ○）
 * - 棚卸結果: 選んだ回。2回以上は「横に並べて1枚（品目×日付）」か「回ごと」。
 *   数えていない品目も、いま非表示でなければ空欄で出す
 * - 発注の記録・入出庫の記録: 期間の1行＝1品目
 * 金額は money=false なら列ごと出さない（金額を見る権限が無い人は、呼び出し側でいつも false）
 */

import { sortByCategoryAndCode, categoryOrderOf } from './snapshotView'
import { isRecord } from '../composables/configShape.js'
import type { ExportSheet } from '../utils/exportFile.js'

type Rec = Record<string, unknown>
type Cell = unknown
/** 書き出しに使う設定（品目ごとの表は外から来るので unknown で読む） */
export interface ExportBuildConfig {
  order?: readonly string[]; hiddenItems?: readonly string[]; axisNames?: readonly (string | null | undefined)[]
  categories?: Record<string, unknown>; categoryCodes?: Record<string, unknown>; codes?: Record<string, unknown>
  units?: Record<string, unknown>; prices?: Record<string, unknown>; prevMonths?: Record<string, unknown>
  lotSizes?: Record<string, unknown>; reorderPoints?: Record<string, unknown>; dictionary?: Record<string, unknown>
  tagsA?: Record<string, unknown>; tagsB?: Record<string, unknown>
}
/** 記録の封（REC-001）。hash が無ければ封はまだ無い */
export interface SealInfo { hash?: unknown; n?: unknown; upto_seq?: unknown; at?: unknown }

const _rows = (v: unknown): Rec[] => (Array.isArray(v) ? v.filter(isRecord) : [])
const _name = (l: Rec): string => (typeof l.item === 'string' ? l.item : '')
const _list = (v: unknown): unknown[] => (Array.isArray(v) ? v : [])

export const HIDDEN_MARK = '○'

/**
 * 書き出す並び（User決定 2026-10-19）: ジャンル順 → 商品コード順。ジャンルの順は取り込み元の分類コードを優先
 * （categoryOrderOf）。コードの無い品目は品目リストの順で後ろ。画面で自分で並び替えた順・並び替え①②のグループには寄せない
 */
function _exportOrder(
  names: readonly string[], config: ExportBuildConfig,
  categories: Record<string, unknown> = config.categories ?? {}, codes: Record<string, unknown> = config.codes ?? {},
): string[] {
  return sortByCategoryAndCode([...names], { categories, codes, categoryOrder: categoryOrderOf(config) })
}

const _axis = (config: ExportBuildConfig, i: number): string => config.axisNames?.[i] || (i === 0 ? '並び替え①' : '並び替え②')

/** 品目リストの見出し（このアプリの形）。取り込みはこの名前で列を当てる */
export function itemHeaders(config: ExportBuildConfig, { money = true, includeHidden = false }: { money?: boolean; includeHidden?: boolean } = {}): string[] {
  return [
    '品目名', '単位', ...(money ? ['単価'] : []), 'カテゴリ', 'エイリアス', '商品コード', '分類コード',
    '前月実績', '入数', _axis(config, 0), _axis(config, 1), '発注点', ...(includeHidden ? ['非表示'] : []),
  ]
}

/** 品目ごとの表の値（無ければ ''） */
const _of = (table: Record<string, unknown> | undefined, key: string): unknown => table?.[key] ?? ''
/** 回の値、無ければ品目ごとの表の値 */
const _or = (v: unknown, table: Record<string, unknown> | undefined, key: string): unknown => v ?? _of(table, key)

const _num = (v: unknown): number | '' => (v === '' || v == null || !Number.isFinite(Number(v)) ? '' : Number(v))

/** 品目リスト（並びはいまの品目の並び） */
/** 品目 → エイリアスの一覧（辞書の逆引き） */
function _aliasesOf(dictionary: Record<string, unknown> | undefined): Map<unknown, string[]> {
  const aliases = new Map<unknown, string[]>()
  for (const [alias, target] of Object.entries(dictionary ?? {})) {
    let list = aliases.get(target)
    if (!list) { list = []; aliases.set(target, list) }
    list.push(alias)
  }
  return aliases
}

/** 品目リストの1行 */
function _itemRow(config: ExportBuildConfig, item: string, aliases: readonly string[], { money, hiddenMark }: { money: boolean, hiddenMark: string | null }): Cell[] {
  const cat = _of(config.categories, item)
  return [
    item,
    _of(config.units, item),
    ...(money ? [_num(config.prices?.[item])] : []),
    cat,
    aliases.join(','),
    _of(config.codes, item),
    _num(config.categoryCodes?.[String(cat)]),
    _of(config.prevMonths, item),
    _of(config.lotSizes, item),
    _list(config.tagsA?.[item]).join('|'),
    _list(config.tagsB?.[item]).join('|'),
    _num(config.reorderPoints?.[item]),
    ...(hiddenMark !== null ? [hiddenMark] : []),
  ]
}

export function buildItemRows(config: ExportBuildConfig, { money = true, includeHidden = false }: { money?: boolean; includeHidden?: boolean } = {}): Cell[][] {
  const hidden = new Set(config.hiddenItems ?? [])
  const aliases = _aliasesOf(config.dictionary)
  const rows: Cell[][] = [itemHeaders(config, { money, includeHidden })]
  for (const item of _exportOrder(config.order ?? [], config)) {
    const isHidden = hidden.has(item)
    if (isHidden && !includeHidden) continue
    const hiddenMark = includeHidden ? (isHidden ? HIDDEN_MARK : '') : null
    rows.push(_itemRow(config, item, aliases.get(item) ?? [], { money, hiddenMark }))
  }
  return rows
}

// ── 棚卸結果 ─────────────────────────────────────────────────

const _md = (date: unknown): string => { const [, m, d] = String(date).split('-').map(Number); return m && d ? `${m}/${d}` : String(date) }

/**
 * 出す品目の並び: ジャンル順 → 商品コード順（_exportOrder）。
 * いま非表示の品目は、選んだ回のどれかで数えていたときだけ出す
 */
function _stockNames(snaps: readonly Rec[], config: ExportBuildConfig): string[] {
  const hidden = new Set(config.hiddenItems ?? [])
  const counted = new Set<string>()
  const inSnap: string[] = []
  for (const s of snaps) {
    for (const it of _rows(s.items)) {
      const item = _name(it)
      if (!item) continue
      if (it.qty !== null && it.qty !== undefined && it.qty !== '') counted.add(item)
      inSnap.push(item)
    }
  }
  const seen = new Set<string>(), out: string[] = []
  const add = (n: string): void => { if (!seen.has(n) && (!hidden.has(n) || counted.has(n))) { seen.add(n); out.push(n) } }
  for (const n of config.order ?? []) add(n)
  for (const n of inSnap) add(n)
  // 棚卸にだけある品目は、その棚卸のジャンル・コードで並べる
  const categories: Rec = { ...(config.categories ?? {}) }, codes: Rec = { ...(config.codes ?? {}) }
  for (const s of snaps) for (const it of _rows(s.items)) {
    const item = _name(it)
    if (!item) continue
    if (categories[item] == null && it.category) categories[item] = it.category
    if (codes[item] == null && it.code) codes[item] = it.code
  }
  return _exportOrder(out, config, categories, codes)
}
const _itemMap = (snap: Rec): Map<string, Rec> => {
  const m = new Map<string, Rec>()
  for (const it of _rows(snap.items)) { const item = _name(it); if (item && !m.has(item)) m.set(item, it) }
  return m
}
const _qty = (it: Rec | null | undefined): number | '' => (it && it.qty !== null && it.qty !== undefined && it.qty !== '' ? Number(it.qty) : '')

/** 品目×日付の表の1行。money が null なら単価・在庫金額の列を外す */
function _wideRow(n: string, maps: readonly Map<string, Rec>[], config: ExportBuildConfig, money: { price: number | '', sub: unknown } | null): Cell[] {
  const any = maps.map(m => m.get(n)).find(Boolean)
  return [
    n, any?.category ?? config.categories?.[n] ?? '', any?.unit ?? config.units?.[n] ?? '',
    ...(money ? [money.price] : []),
    ...maps.map(m => _qty(m.get(n))),
    ...(money ? [_num(money.sub)] : []),
  ]
}

/** いちばん新しい回の単価（どの回にも無ければ null） */
function _latestPrice(maps: readonly Map<string, Rec>[], n: string): number | null {
  for (let i = maps.length - 1; i >= 0; i--) { const p = maps[i]?.get(n)?.unitPrice; if (p != null && p !== '') return Number(p) }
  return null
}

/**
 * snaps は選んだ回（並びは問わない。古い順に並べ直す）。
 * layout: wide=品目×日付で1枚 / each=回ごとに1枚（今までと同じ形・過去の棚卸として取り込み直せる）
 */
export function buildStocktakeSheets(
  snaps: readonly unknown[], config: ExportBuildConfig,
  { money = true, layout = 'wide' }: { money?: boolean; layout?: string } = {},
): ExportSheet[] {
  const list = snaps.filter(isRecord).sort((a, b) => String(a.date).localeCompare(String(b.date)))
  const latest = list[list.length - 1]
  if (!latest) return []
  if (layout === 'each' || list.length === 1) {
    return list.map(s => ({ name: s.date, rows: _eachRows(s, config, money) }))
  }
  const names = _stockNames(list, config)
  const maps = list.map(_itemMap)
  const latestMap = maps[maps.length - 1]
  const priceOf = (n: string): number | '' => _latestPrice(maps, n) ?? _num(config.prices?.[n])
  const head = ['品目名', 'カテゴリ', '単位', ...(money ? ['単価'] : []), ...list.map(s => _md(s.date)), ...(money ? [`${_md(latest.date)} 在庫金額`] : [])]
  const rows: Cell[][] = [head]
  for (const n of names) rows.push(_wideRow(n, maps, config, money ? { price: priceOf(n), sub: latestMap?.get(n)?.subtotal } : null))
  if (money) {
    rows.push(['【合計金額】', '', '', '', ...list.map(s => _num(s.totalValue)), _num(latest.totalValue)])
  }
  return [{ name: '棚卸結果', rows }]
}

/** 単価・在庫金額（回に無い品目は今の単価だけ） */
const _money = (it: Rec | undefined, price: unknown): Cell[] => (it ? [_num(it.unitPrice), _num(it.subtotal)] : [_num(price), ''])

/** 1回分（今までの書き出しと同じ列。金額なしなら単価・在庫金額の列を外す） */
function _eachRows(snap: Rec, config: ExportBuildConfig, money: boolean): Cell[][] {
  const head = ['日付', '商品コード', '品目名', 'カテゴリ', '単位', '入数', '前月実績', '数量', ...(money ? ['単価', '在庫金額'] : [])]
  const rows: Cell[][] = [head]
  const m = _itemMap(snap)
  for (const n of _stockNames([snap], config)) {
    const it = m.get(n)
    rows.push([
      snap.date, _or(it?.code, config.codes, n), n, _or(it?.category, config.categories, n),
      _or(it?.unit, config.units, n), _or(it?.lotSize, config.lotSizes, n), _or(it?.prevMonth, config.prevMonths, n),
      _qty(it),
      ...(money ? _money(it, config.prices?.[n]) : []),
    ])
  }
  if (money && snap.totalValue != null) rows.push([snap.date, '', '【合計】', '', '', '', '', '', '', _num(snap.totalValue)])
  return rows
}

// ── 発注・入出庫の記録 ────────────────────────────────────────

// 日付が文字でない記録は、期間を決めたときには入れない（今までの比べ方と同じ結果）
const _inRange = (date: unknown, from: string, to: string): boolean =>
  (!from || (typeof date === 'string' && date >= from)) && (!to || (typeof date === 'string' && date <= to))
const _byDate = (a: Rec, b: Rec): number => String(a.date).localeCompare(String(b.date)) || String(a.savedAt ?? '').localeCompare(String(b.savedAt ?? ''))
const _amount = (qty: number | '', price: number | ''): number | '' => (qty !== '' && price !== '' ? Math.round(qty * price) : '')

/** 発注の記録（1行＝発注1回の品目1つ）。単価はいまの品目の単価 */
export interface RecordRange { money?: boolean; from?: string; to?: string }

export function buildOrderRows(orders: readonly unknown[] | null | undefined, config: ExportBuildConfig, { money = true, from = '', to = '' }: RecordRange = {}): Cell[][] {
  const rows: Cell[][] = [['日付', '業者', '品目名', '数量', '単位', ...(money ? ['単価', '金額'] : []), '発注した人']]
  for (const o of (orders ?? []).filter(isRecord).filter(o => !o.deletedAt && _inRange(o.date, from, to)).sort(_byDate)) {
    for (const l of _rows(o.lines)) {
      const item = String(l.item)
      const qty = _num(l.qty), price = _num(config.prices?.[item])
      rows.push([o.date, o.supplier || o.axis || '', l.item, qty, l.unit ?? config.units?.[item] ?? '',
        ...(money ? [price, _amount(qty, price)] : []), o.by ?? ''])
    }
  }
  return rows
}

/** 入出庫の記録（取り消したものは出さない） */
export function buildMovementRows(movements: readonly unknown[] | null | undefined, config: ExportBuildConfig, { money = true, from = '', to = '' }: RecordRange = {}): Cell[][] {
  const rows: Cell[][] = [['日付', '種別', '品目名', '数量', '単位', ...(money ? ['単価', '金額'] : []), 'メモ', '記録した人']]
  for (const m of (movements ?? []).filter(isRecord).filter(m => !m.deletedAt && _inRange(m.date, from, to)).sort(_byDate)) {
    for (const l of _rows(m.lines)) {
      const item = String(l.item)
      const qty = _num(l.qty), price = _num(config.prices?.[item])
      rows.push([m.date, m.type === 'out' ? '出庫' : '入庫', l.item, qty, l.unit ?? config.units?.[item] ?? '',
        ...(money ? [price, _amount(qty, price)] : []), m.note ?? '', m.by ?? ''])
    }
  }
  return rows
}

// ── サーバーから読む記録（RET-001・復元）──
const TASK_PROGRESS: Record<string, string> = { doing: '進行中', waiting: '待ち' }
const CL_STATE: Record<string, string> = { done: '済み', skip: '飛ばした' }
/** ISO の時刻 → 「YYYY-MM-DD HH:MM」（端末の時間帯）。空・読めないものは空 */
export function stamp(at: unknown): string {
  if (!at) return ''
  const d = new Date(typeof at === 'number' || at instanceof Date ? at : String(at))
  if (Number.isNaN(d.getTime())) return String(at)
  const p = (n: number): string => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}`
}

/** やること（1行＝1件。消したもの・済んだものも。経過は1つのセルに改行で） */
export function buildTaskRows(tasks: readonly unknown[] | null | undefined): Cell[][] {
  const rows: Cell[][] = [['日付', '時刻', '内容', 'メモ', '種類', '担当', '状態', '済んだ時刻', '済ませた人', '期限', '経過', '作った人', '作った時刻', '消した時刻']]
  for (const t of (tasks ?? []).filter(isRecord)) {
    const state = t.deletedAt ? '消した' : t.closedAt ? '対応不要' : t.doneAt ? '済み' : (TASK_PROGRESS[String(t.progress)] ?? '未完了')
    const notes = _rows(t.notes).map(n => `${stamp(n.at)} ${n.by ?? ''}: ${n.body ?? ''}`).join('\n')
    rows.push([t.date, [t.time, t.endTime].filter(Boolean).join('〜'), t.body ?? '', t.note ?? '', t.category ?? '', t.assignee ?? '',
      state, stamp(t.doneAt), t.doneBy ?? '', t.deadline ?? '', notes, t.createdBy ?? '', stamp(t.createdAt), stamp(t.deletedAt)])
  }
  return rows
}

/** チェック表の記録（1行＝ある日・ある回の項目1つ） */
export function buildChecklistRows(runs: readonly unknown[] | null | undefined): Cell[][] {
  const rows: Cell[][] = [['日付', '回', 'チェック表', '項目', '結果', '理由', 'した人', '時刻']]
  for (const r of (runs ?? []).filter(isRecord)) {
    for (const l of _rows(r.lines)) {
      rows.push([r.date, r.slot ?? '', r.name ?? '', l.text ?? '', CL_STATE[String(l.state)] ?? '未', l.reason ?? '', l.by ?? '', stamp(l.at)])
    }
  }
  return rows
}

/** 変更の記録（1行＝1件。中身は画面と同じ言葉） */
export function buildChangeRows<C extends Rec>(
  changes: readonly C[] | null | undefined,
  { lines, name, action, target }: {
    lines: (c: C) => string[]; name: (c: C) => string; action: (a: unknown) => string; target: (t: unknown) => string
  },
): Cell[][] {
  const rows: Cell[][] = [['時刻', '誰が', '何の記録', '名前', 'したこと', '中身']]
  for (const c of changes ?? []) rows.push([stamp(c.at), c.by ?? '', target(c.target), name(c), action(c.action), lines(c).join('\n')])
  return rows
}

/**
 * 書き出したファイルの最後に、記録の封の指紋を足す（REC-001）。あとで「このファイルの時点の記録が書き換えられていない」と
 * 照らし合わせる控え。封がまだ無ければ足さない。封は毎時なので、最後の1時間の記録はまだ入っていないことがある
 */
export function withSealRows(rows: Cell[][], seal: SealInfo | null | undefined): Cell[][] {
  if (!seal?.hash) return rows
  return [...rows, [], ['記録の封', `${String(seal.n)}番`, `記録 ${String(seal.upto_seq)} まで`, seal.at ?? '', seal.hash]]
}

/**
 * 取り込み直せる書き出し（棚卸結果・発注・入出庫）の封は、Excel の最後の別シートに置く（REC-001）。
 * 取り込みは先頭シートだけを読むので、中身の表を崩さない。CSV は1枚の表なので付けない。
 */
export function sealSheet(seal: SealInfo | null | undefined): ExportSheet | null {
  if (!seal?.hash) return null
  return { name: '記録の封', rows: [['記録の封', '番号', '記録の範囲', '封の時刻', '指紋（SHA-256）'], ['記録の封', `${String(seal.n)}番`, `記録 ${String(seal.upto_seq)} まで`, seal.at ?? '', seal.hash]] }
}

/** 期間の選択肢（端末の日付） */
export function periodRange(kind: string, today: Date = new Date()): { from: string; to: string } {
  const p = (n: number): string => String(n).padStart(2, '0')
  const key = (d: Date): string => `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())}`
  const y = today.getFullYear(), m = today.getMonth()
  if (kind === 'lastMonth') return { from: key(new Date(y, m - 1, 1)), to: key(new Date(y, m, 0)) }
  if (kind === '3months') return { from: key(new Date(y, m - 2, 1)), to: key(today) }
  if (kind === 'year') return { from: key(new Date(y - 1, m, today.getDate() + 1)), to: key(today) }
  if (kind === 'all') return { from: '', to: '' }
  return { from: key(new Date(y, m, 1)), to: key(today) }   // thisMonth
}
