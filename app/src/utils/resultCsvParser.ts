// 棚卸結果CSV（エクスポートしたもの）から、入力復元用に品目名・数量・単位・コードを抽出する。
// 形式: 日付,商品コード,品目名,単位,数量[,単価,在庫金額]
// ヘッダ名で列を特定するため、列順が多少違っても動く。

import { tokenizeCSV, readNumericCell } from './csvParse.js'
import type { CsvRecord, ReadNumericCell, NumericCellError } from './csvParse.js'
import { normalizeImportDate } from './importDate.js'
import { IMPORT_MAX_INVENTORY_QTY, IMPORT_MAX_UNIT_PRICE } from './importLimits.js'

/** 読めなかった行（行番号・列名・元の値・理由。品目取込と同じ形） */
export interface ResultRowError {
  line: number | undefined; column: number | null; columnLabel: string; value: string; reason: string
  name?: string; date?: string
}
/** 復元用の1行 */
export interface ResultRow {
  name: string; qty: number; unit: string; code: string; price: number | null
  category: string; lotSize: string; prevMonth: string
}
/** 過去棚卸の1品目 */
export interface ResultSnapshotItem {
  item: string; qty: number; unit: string; unitPrice: number | null; code: string
  category: string | null; lotSize: string; prevMonth: string
}

// 字句解析は utils/csvParse.js と共用する（エスケープされた引用符・未閉じ引用符・
// 引用符内の改行の扱いを、品目取込と棚卸結果取込で1つにするため）。
// ファイル全体をレコードへ分解する。未閉じ引用符は黙って受理せず throw する。
function _records(csvText: unknown): CsvRecord[] {
  const { rows, error } = tokenizeCSV(csvText)
  if (error) throw Object.assign(new Error(error.message), { code: error.code, line: error.line })
  return rows.map(r => ({ line: r.line, cols: r.cols.map(c => c.trim()) }))
}

/**
 * 数値の読み方は品目取込・納品取込と同じ契約（csvParse.readNumericCell）を使う。
 * `parseFloat` の前方一致受理をやめたので、`12abc` `1,20` `-100` `abc100` は
 * 「取り込めない行」になり、行番号・列名・元の値・理由つきで呼び出し側へ渡る。
 */
export const RESULT_ERROR_INVALID_ROWS = 'invalid_rows'

/** 不正行を握り潰さずに例外へ載せる（画面が行番号・列名・元の値・理由を出せるようにする） */
function _invalidRowsError(errors: ResultRowError[]): Error {
  const detail = errors.slice(0, 5).map(e => `${e.line}行目 ${e.reason}`).join(' / ')
  const rest   = errors.length > 5 ? ` ほか${errors.length - 5}件` : ''
  return Object.assign(
    new Error(`そのまま読めない値が${errors.length}件あります（${detail}${rest}）。ファイルを直してから取り込んでください`),
    { code: RESULT_ERROR_INVALID_ROWS, errors },
  )
}

// ヘッダ候補（表記ゆれを許容）
const COLS: Record<string, readonly string[]> = {
  name:      ['品目名', '商品名', '品名', '名称'],
  qty:       ['数量', '在庫数', '棚卸数'],
  unit:      ['単位'],
  code:      ['商品コード', 'コード', 'jan', 'ean'],
  price:     ['単価', '原価'],
  category:  ['カテゴリ', '分類', '種別', 'ジャンル'],
  lotSize:   ['入数', '入り数', 'ロット'],
  prevMonth: ['前月実績', '前月', '先月'],
  date:      ['日付', '棚卸日', '実施日', 'date'],
}

// 日付を 'YYYY-MM-DD' に正規化。解釈できない・実在しない日は ''。
// 判定は utils/importDate.js（納品取込と共用）。範囲だけを見ていた頃は
// `2026-04-31` が通り、存在しない日の棚卸セッションを作れてしまった。
const _normDate = normalizeImportDate

/**
 * ヘッダと列数が違う行のエラー。列がずれると、隣の列の値を別の項目として読んでしまう
 * （`日付,品目名,単位,数量,単価` に4列の行を渡すと 単位=1 / 数量=100 になる）。
 * 形は品目取込（itemImport）と同じ `{ line, column, columnLabel, value, reason }`。
 */
function _colCountError(line: number, cols: readonly string[], header: readonly string[]): ResultRowError {
  return {
    line, column: null, columnLabel: '列数',
    value: `${cols.length}列`,
    reason: `列数がヘッダ（${header.length}列）と一致しません`,
  }
}

function _findCol(header: readonly string[], names: readonly string[] | undefined): number {
  const lower = header.map(h => h.toLowerCase())
  for (const n of names ?? []) {
    const i = lower.indexOf(n.toLowerCase())
    if (i >= 0) return i
  }
  return -1
}

// 復元用の行配列を返す: [{ name, qty, unit, code, price, category, lotSize, prevMonth }]
// 数量が空・【合計】行・品目名が空の行はスキップする。
// 数として読めたか（空は呼び手が先に飛ばしている）
const _value = (r: ReadNumericCell): number | null => ('value' in r ? r.value : null)
const _text = (v: string | undefined): string => (v ?? '').trim()

export function parseResultCSV(csvText: unknown): ResultRow[] {
  const records = _records(csvText)
  if (records.length < 2) throw new Error('データ行がありません')

  const header = records[0]?.cols ?? []
  const ci = {
    name:      _findCol(header, COLS.name),
    qty:       _findCol(header, COLS.qty),
    unit:      _findCol(header, COLS.unit),
    code:      _findCol(header, COLS.code),
    price:     _findCol(header, COLS.price),
    category:  _findCol(header, COLS.category),
    lotSize:   _findCol(header, COLS.lotSize),
    prevMonth: _findCol(header, COLS.prevMonth),
  }
  if (ci.name < 0 || ci.qty < 0) {
    throw new Error('棚卸結果CSVの形式ではありません（「品目名」「数量」列が必要です）')
  }

  const _cell = (cols: readonly string[], i: number): string => i >= 0 ? _text(cols[i]) : ''
  const label = (i: number, fallback: string): string => _text(header[i]) || fallback
  const rows: ResultRow[] = []
  const errors: ResultRowError[] = []

  for (const { line, cols } of records.slice(1)) {
    // 列数の照合は値を読む前に行う。ずれた行を読むと隣の列が別項目として通ってしまう。
    if (cols.length !== header.length) { errors.push(_colCountError(line, cols, header)); continue }

    const name = _text(cols[ci.name])
    if (_skipName(name)) continue

    // 数量が空欄の行は「未入力」であって不正ではない（棚卸で触っていない品目）
    if (_text(cols[ci.qty]) === '') continue

    const read = _qtyAndPrice(cols, line, ci, label)
    if (!read) continue   // 空欄は上で飛ばしてある（型のため）
    if ('error' in read) { errors.push({ ...read.error, name }); continue }
    const { qty: qtyValue, price } = read

    rows.push({
      name,
      qty:       qtyValue,
      unit:      _cell(cols, ci.unit),
      code:      _cell(cols, ci.code),
      price,
      category:  _cell(cols, ci.category),
      lotSize:   _cell(cols, ci.lotSize),
      prevMonth: _cell(cols, ci.prevMonth),
    })
  }

  // 復元は確認画面を持たない一発操作なので、不正値があれば**取り込ませない**。
  // 一部だけ黙って復元すると、画面の「N件復元しました」が実データと合わなくなる。
  if (errors.length) throw _invalidRowsError(errors)
  if (rows.length === 0) throw new Error('復元できる数量データが見つかりませんでした')
  return rows
}

/** 品目でない行（名前が空・合計の行） */
const _skipName = (name: string): boolean => !name || name === '【合計】' || name === '合計'

/** 日付が空欄・読めない行のエラー */
function _dateError(at: Omit<ResultRowError, 'reason'>): ResultRowError {
  return {
    ...at,
    reason: at.value === ''
      ? '日付が空欄です（過去棚卸の取込には日付が必要です）'
      : `日付「${at.value}」を YYYY-MM-DD として読めません`,
  }
}

/** 数量と単価を読む（上限はサーバーと同じ）。数量が空欄なら null、読めなければ最初のエラー */
function _qtyAndPrice(cols: readonly string[], line: number | undefined, ci: { qty: number, price: number }, label: (i: number, fallback: string) => string): { qty: number, price: number | null } | { error: NumericCellError } | null {
  const qty = readNumericCell(cols[ci.qty], { line, column: ci.qty, columnLabel: label(ci.qty, '数量'), max: IMPORT_MAX_INVENTORY_QTY })
  if ('error' in qty) return qty
  const qtyValue = _value(qty)
  if (qtyValue == null) return null
  if (ci.price < 0) return { qty: qtyValue, price: null }
  const p = readNumericCell(cols[ci.price], { line, column: ci.price, columnLabel: label(ci.price, '単価'), max: IMPORT_MAX_UNIT_PRICE })
  if ('error' in p) return p
  return { qty: qtyValue, price: _value(p) }
}

// 過去棚卸の一括インポート用。日付列を持つ棚卸結果CSVを日付ごとのスナップショットに束ねる。
// 戻り値: { snapshots: [{ date:'YYYY-MM-DD', items:[{ item, qty, unit, unitPrice, ... }] }], errors: [...] }
// 日付列が無い／有効な日付が1つも無い場合は throw（過去棚卸には日付が必須）。
// 数値として読めない数量・単価は捨てずに errors へ入れ、確認画面が行番号つきで出す。
export function parseResultSnapshots(csvText: unknown): { snapshots: { date: string; items: ResultSnapshotItem[] }[]; errors: ResultRowError[] } {
  const records = _records(csvText)
  if (records.length < 2) throw new Error('データ行がありません')

  const header = records[0]?.cols ?? []
  const ci = {
    date:      _findCol(header, COLS.date),
    name:      _findCol(header, COLS.name),
    qty:       _findCol(header, COLS.qty),
    unit:      _findCol(header, COLS.unit),
    code:      _findCol(header, COLS.code),
    price:     _findCol(header, COLS.price),
    category:  _findCol(header, COLS.category),
    lotSize:   _findCol(header, COLS.lotSize),
    prevMonth: _findCol(header, COLS.prevMonth),
  }
  if (ci.date < 0) throw new Error('過去棚卸の取込には「日付」列が必要です')
  if (ci.name < 0 || ci.qty < 0) throw new Error('棚卸結果CSVの形式ではありません（「品目名」「数量」列が必要です）')

  const _cell = (cols: readonly string[], i: number): string => i >= 0 ? _text(cols[i]) : ''
  const label  = (i: number, fallback: string): string => _text(header[i]) || fallback
  const byDate = new Map<string, ResultSnapshotItem[]>()
  const errors: ResultRowError[] = []

  for (const { line, cols } of records.slice(1)) {
    // 列数の照合は値を読む前に行う。ずれた行を読むと隣の列が別項目として通ってしまう。
    if (cols.length !== header.length) { errors.push(_colCountError(line, cols, header)); continue }

    const name = _text(cols[ci.name])
    if (_skipName(name)) continue

    const qtyRaw  = _text(cols[ci.qty])
    const dateRaw = _text(cols[ci.date])
    const date    = _normDate(cols[ci.date])
    if (!date) {
      // 数量が入っている＝実データ行。日付が無いとその1日ぶんを丸ごと失うので、
      // 空欄でも読めない値でも**行エラーとして出す**（黙って捨てない）。
      // 数量も空の行だけは集計行などの非データ行とみなして従来どおり飛ばす。
      if (qtyRaw !== '') errors.push(_dateError({ line, column: ci.date, columnLabel: label(ci.date, '日付'), value: dateRaw, name }))
      continue
    }

    if (qtyRaw === '') continue

    const read = _qtyAndPrice(cols, line, ci, label)
    if (!read) continue   // 空欄は上で飛ばしてある（型のため）
    if ('error' in read) { errors.push({ ...read.error, name, date }); continue }
    const { qty: qtyValue, price } = read

    let list = byDate.get(date)
    if (!list) { list = []; byDate.set(date, list) }
    list.push({
      item:      name,
      qty:       qtyValue,
      unit:      _cell(cols, ci.unit),
      unitPrice: price,
      code:      _cell(cols, ci.code),
      category:  _cell(cols, ci.category) || null,
      lotSize:   _cell(cols, ci.lotSize),
      prevMonth: _cell(cols, ci.prevMonth),
    })
  }

  if (byDate.size === 0) {
    if (errors.length) throw _invalidRowsError(errors)
    throw new Error('取り込める棚卸データが見つかりませんでした（日付・数量を確認してください）')
  }

  // 過去棚卸は確認画面を持つので、不正行は捨てずに一緒に返して画面へ出す
  // （ユーザーが気づかないまま確定できないよう、画面側で確認を必須にする）。
  return {
    snapshots: [...byDate.entries()]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([date, items]) => ({ date, items })),
    errors,
  }
}
