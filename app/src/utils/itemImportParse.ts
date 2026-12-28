// 品目リストの取込: 解析（ファイル → 行の中間表現）。取り込めない行は行番号・列・理由を残す。
// 計画（buildImportPlan）は itemImport.ts。REF-001 で itemImport.js から分けた
import { tokenizeCSV, readNumericCell } from './csvParse.js'
import type { CsvRecord, NumericCellOpts, NumericCellError, ReadNumericCell } from './csvParse.js'
import { normHeader, isMetaName, metaReason } from './importText.js'
import { IMPORT_MAX_REORDER_POINT, IMPORT_MAX_UNIT_PRICE } from './importLimits.js'

// 品目名の長さ上限（worker の MAX_INGREDIENT_LEN と揃える）
export const ITEM_NAME_MAX = 200

/** 列の番号で読む項目（品目名のほかに） */
export type ItemSpecKey =
  | 'unit' | 'price' | 'category' | 'code' | 'lotSize' | 'spec' | 'prevMonth'
  | 'axisA' | 'axisB' | 'reorderPoint' | 'categoryCode' | 'hidden'
/** 項目 → 列の番号（使わない項目は無い） */
export type ItemSpec = { name: number } & Partial<Record<ItemSpecKey, number>>
/** 列の対応（画面の列指定・このアプリの品目リスト）。null は使わない */
export type ItemMapping = Partial<Record<'name' | ItemSpecKey, number | null>>

/** 読み取った1行 */
export interface ImportRow {
  line: number
  name: string
  aliases: string[]
  unit?: string | undefined
  category?: string | undefined
  code?: string | undefined
  prevMonth?: string | undefined
  lotSize?: string | undefined
  spec?: string | undefined
  tagsA?: string[] | undefined
  tagsB?: string[] | undefined
  price?: number
  categoryCode?: number
  hidden?: boolean
  reorderPoint?: number | null
  reorderPointUnreadable?: boolean
}
/** 読めなかった欄・列数の合わない行 */
export type ImportIssue = NumericCellError & { name?: string }
export interface ImportSkip { line: number, name: string, reason: string }
export interface ImportCodeCollision { line: number, name: string, code: string | undefined, reason: string }
/** 解析の結果 */
export interface ParsedImport {
  rows: ImportRow[]
  skipped: ImportSkip[]
  errors: unknown[]
  truncatedNames: { line: number, before: string, after: string }[]
  unreadable: ImportIssue[]
  columnMismatch: { line: number, column: null, columnLabel: string, value: string, reason: string }[]
  metaRows: ImportSkip[]
  codeCollisions: ImportCodeCollision[]
  duplicates: number
  hasReorderColumn: boolean
  hasHiddenColumn?: boolean
  headers: string[]
  axisHeaders: (string | null)[]
}

// 解析エラーのコード（UI が文言と次の操作を選ぶために使う）
export const IMPORT_ERROR_NO_HEADER     = 'no_header'
export const IMPORT_ERROR_NO_VALID_ROWS = 'no_valid_rows'

/**
 * 取り込める行が1件も無いときの例外。
 *
 * 「1件も取り込めなかった」だけを投げると、なぜ取り込めなかったのかが画面から消える。
 * 除外・エラーの明細を例外へ載せて、プレビューが行番号・列・理由を出せるようにする。
 */
export function noValidRowsError(parsed: ParsedImport): Error {
  return Object.assign(new Error('有効な品目が見つかりませんでした'), {
    code:       IMPORT_ERROR_NO_VALID_ROWS,
    errors:     parsed.errors,
    skipped:    parsed.skipped,
    unreadable: parsed.unreadable,
    metaRows:   parsed.metaRows,
    codeCollisions: parsed.codeCollisions,
  })
}

// スキップ理由（UI と テストで文字列を共有する）
export const SKIP_NO_NAME   = '品目名が空'
export const SKIP_DUPLICATE = 'ファイル内の重複（先に出てきた行を採用）'
export const SKIP_SAME_NAME_OTHER_CODE = '同じ名前・違う商品コード（別の商品かもしれません）'

// ヘッダ行の1列目に現れうる「品目名」列の呼び方。
// 先頭行がこのどれでもないファイルは、ヘッダ無しとして扱って列指定を促す
// （先頭行を黙ってヘッダ扱いにすると、1品目目が取り込まれずに消える）。
const NAME_HEADERS = ['品目名', '商品名', '品名', '名称', 'item', 'itemname', 'name']

/** 先頭行がヘッダ行として使えるか（1列目が「品目名」相当か） */
export function looksLikeHeaderRow(cols: readonly unknown[] | null | undefined): boolean {
  return NAME_HEADERS.includes(normHeader(cols?.[0]))
}

function _cellAt(cols: readonly string[], idx: number | null | undefined): string | undefined {
  if (idx === null || idx === undefined || idx < 0) return undefined
  const v = cols[idx]
  if (v === undefined || v === null) return undefined
  const s = String(v).trim()
  return s === '' ? undefined : s
}

function _tagList(cols: readonly string[], idx: number | null | undefined): string[] | undefined {
  const s = _cellAt(cols, idx)
  if (s === undefined) return undefined
  const arr = s.split('|').map(x => x.trim()).filter(Boolean)
  return arr.length ? [...new Set(arr)] : undefined
}

function _emptyParsed(): ParsedImport {
  return {
    rows: [], skipped: [], errors: [], truncatedNames: [],
    // 読めなかった欄。行は取り込み、**その欄だけ**触らない（下の _buildRow を参照）
    unreadable: [], columnMismatch: [],
    // 品目に見えない行（小計・合計・【野菜】等）。既定で外し、理由つきで返して戻せるようにする
    metaRows: [],
    // 同じ名前だが商品コードが違う行。「重複」として黙って消してはいけないもの
    codeCollisions: [],
    duplicates: 0, hasReorderColumn: false, headers: [], axisHeaders: [null, null],
  }
}

/**
 * 数値セルを読む。空欄・不正・範囲外を呼び出し側が区別できる形で返す。
 * 判定そのものは csvParse.readNumericCell（全取込入口の共通契約）に任せ、
 * 不正値を「未指定（＝既存値を維持）」へすり替えないことだけをここで守る。
 */
function _numCell(cols: readonly string[], idx: number | null | undefined, opts: NumericCellOpts = {}): ReadNumericCell {
  if (idx === null || idx === undefined || idx < 0) return { empty: true }
  return readNumericCell(cols[idx], { column: idx, ...opts })
}

/**
 * 行を1件組み立てる。読めない値があっても**行は捨てない**。その欄だけ触らずに残し、
 * 「読めなかった」を呼び出し側へ返す。
 *
 * IMPORT-001 で直したのは「読めない数値を*既存値の維持として黙って扱っていた*」こと。
 * エラーにしたのは正しかったが、そこから「エラー＝行ごと捨てる」まで踏み込んでいて、
 * 単価が `約980円` と書かれているだけで品目名も単位もカテゴリも正常な行が丸ごと消えていた。
 * **黙って壊さない契約は、捨てることではなく言うことで守る**（User判断 2026-09-02）。
 * 読めなかった欄は必ず件数・行番号・元の値つきで画面に出す。
 */
function _buildRow({ line, cols, spec, headers }: { line: number, cols: readonly string[], spec: ItemSpec, headers: readonly string[] }): { row: Omit<ImportRow, 'name'>, unreadable: NumericCellError[] } {
  const unreadable: NumericCellError[] = []
  const label = (idx: number, fallback: string): string => headers[idx]?.trim() || fallback

  const num = (idx: number, fallback: string, opts?: NumericCellOpts): ReadNumericCell => {
    const r = _numCell(cols, idx, { line, columnLabel: label(idx, fallback), ...opts })
    if ('error' in r) unreadable.push(r.error)
    return r
  }

  const row: Omit<ImportRow, 'name'> = { line, aliases: [] }

  if (spec.unit      !== undefined) row.unit      = _cellAt(cols, spec.unit)
  if (spec.category  !== undefined) row.category  = _cellAt(cols, spec.category)
  if (spec.code      !== undefined) row.code      = _cellAt(cols, spec.code)
  if (spec.prevMonth !== undefined) row.prevMonth = _cellAt(cols, spec.prevMonth)
  if (spec.lotSize   !== undefined) row.lotSize   = _cellAt(cols, spec.lotSize)
  // 規格（「50入×10袋」など・D-050④）。入数の候補を読むためだけに持つ（品目リストには入れない）
  if (spec.spec      !== undefined) row.spec      = _cellAt(cols, spec.spec)
  if (spec.axisA     !== undefined) row.tagsA     = _tagList(cols, spec.axisA)
  if (spec.axisB     !== undefined) row.tagsB     = _tagList(cols, spec.axisB)

  if (spec.price !== undefined) {
    const r = num(spec.price, '単価', { positive: true, max: IMPORT_MAX_UNIT_PRICE })
    if ('value' in r) row.price = r.value
  }
  if (spec.categoryCode !== undefined) {
    // 分類コードは worker 側に数値契約が無いので、上限を勝手に足さない
    const r = num(spec.categoryCode, '分類コード')
    if ('value' in r) row.categoryCode = r.value
  }
  if (spec.hidden !== undefined && spec.hidden >= 0) {
    // このアプリの書き出しの「非表示」列（○ で非表示・空欄で表示）。2026-10-17
    row.hidden = String(_cellAt(cols, spec.hidden) ?? '').trim() !== ''
  }
  if (spec.reorderPoint !== undefined && spec.reorderPoint >= 0) {
    const r = num(spec.reorderPoint, '発注点', { max: IMPORT_MAX_REORDER_POINT })
    // 発注点列があるとき、空欄は「解除」を意味する。undefined（列なし）と区別して null にする。
    // 読めない値は「解除」ではない。発注点の列を持つファイルは既存の発注点を
    // いったん全部捨てて置き直すので、undefined のままだと結局その品目の発注点が消える。
    // 「読めなかったから触らない」を計画側で実行できるよう、印だけ立てる。
    if ('error' in r) row.reorderPointUnreadable = true
    else row.reorderPoint = 'empty' in r ? null : r.value
  }

  return { row, unreadable }
}

/**
 * 同じ品目名に、違う商品コードが振られている組を先に洗い出す。
 *
 * 帳票が品目名を印字幅で切り詰めるため、サイズ違いの別商品が同じ名前になる
 * （実物では `ｷｯｻｶﾊﾞTｼｬﾂ` にコード 85279/85280/85281/85282 の4商品）。
 * 名前だけで重複判定すると、棚卸でサイズ違いが1件に潰れて在庫数が合わなくなる。
 * コードが全員違う＝確実に別商品なので、ここは「重複」と別の扱いにする。
 */
function _codeCollisions(records: readonly CsvRecord[], spec: ItemSpec): Set<string> {
  if (spec.code === undefined) return new Set()
  const byName = new Map<string, Set<string>>()
  for (const { cols } of records) {
    const n = _cellAt(cols, spec.name)
    const c = _cellAt(cols, spec.code)
    if (!n || !c) continue
    if (!byName.has(n)) byName.set(n, new Set())
    byName.get(n)!.add(c)   // 上で入れた
  }
  const out = new Set<string>()
  for (const [n, codes] of byName) if (codes.size > 1) out.add(n)
  return out
}

/**
 * 行を1本のパイプラインで詰める。ヘッダ解釈以外は推奨形式も列指定も同じ扱いにする。
 *
 * @param {boolean} [splitByCode=false] 同名・別コードの行を、名前にコードを付けて別々に登録するか。
 * @param {boolean} [keepMeta=false] 小計・区分見出しらしい行も品目として取り込むか。
 *   既定で外すのは、業者の請求明細をそのまま入れると「小計」が単価つきの品目として
 *   登録され、品目リスト・棚卸カード・発注点に残るため（`pdfTableParser` は元から
 *   外していたのに、CSV経路にだけ同じ仕組みが無かった）。
 *   本当に「小計」という名前の品目がある店のために、外した行は理由つきで返して戻せるようにする。
 */
function _collectRows({ records, parsed, spec, headers, keepMeta = false, splitByCode = false }: {
  records: readonly CsvRecord[], parsed: ParsedImport, spec: ItemSpec, headers: readonly string[], keepMeta?: boolean, splitByCode?: boolean,
}): void {
  const seen = new Set<string>()
  const collide = _codeCollisions(records, spec)

  for (const { line, cols } of records) {
    // 列数がヘッダと違う行も捨てない。**読めた列だけ使う**。
    // 前置き（社名だけの行・空行）のある帳票では必ず出るもので、そこで行ごと弾くと
    // 表本体まで巻き添えになる。名前の列が取れなければ、下の「品目名が空」で外れる。
    if (headers.length && cols.length !== headers.length) {
      parsed.columnMismatch.push({
        line, column: null, columnLabel: '列数',
        value: `${cols.length}列`,
        reason: `列数がヘッダ（${headers.length}列）と一致しません。読めた列だけ使います`,
      })
    }

    const rawName = _cellAt(cols, spec.name)
    if (!rawName) { parsed.skipped.push({ line, name: '', reason: SKIP_NO_NAME }); continue }

    if (!keepMeta && isMetaName(rawName)) {
      parsed.metaRows.push({ line, name: rawName, reason: metaReason(rawName) })
      continue
    }

    let name = rawName
    if (name.length > ITEM_NAME_MAX) {
      name = name.slice(0, ITEM_NAME_MAX)
      parsed.truncatedNames.push({ line, before: rawName, after: name })
    }

    // 同名・別コードの行は、コードを付けた別の名前で登録できる。
    // 既定は付けない（品目名を勝手に変えない）が、そのぶん後の行が落ちるので、
    // 「重複」ではなく専用の理由で必ず見せる。
    const code = spec.code === undefined ? undefined : _cellAt(cols, spec.code)
    const collided = collide.has(name) && !!code
    if (collided && splitByCode) {
      const withCode = `${name}（${code}）`
      name = withCode.length > ITEM_NAME_MAX ? withCode.slice(0, ITEM_NAME_MAX) : withCode
    }

    if (seen.has(name)) {
      if (collided) parsed.codeCollisions.push({ line, name, code, reason: SKIP_SAME_NAME_OTHER_CODE })
      else {
        parsed.duplicates++
        parsed.skipped.push({ line, name, reason: SKIP_DUPLICATE })
      }
      continue
    }

    const { row, unreadable } = _buildRow({ line, cols, spec, headers })
    if (unreadable.length) parsed.unreadable.push(...unreadable.map(e => ({ ...e, name })))

    seen.add(name)
    parsed.rows.push({ ...row, name })   // 名前は最後の項目（今までの row.name = name と同じ並び）
  }
}

/** ファイル全体をレコードへ分解し、共通のエラー条件をここで throw する */
function _records(csvText: unknown): CsvRecord[] {
  const { rows, error } = tokenizeCSV(csvText)
  if (error) throw Object.assign(new Error(error.message), { code: error.code, line: error.line })
  if (rows.length < 2) throw new Error('データ行がありません')
  return rows
}

/** 推奨フォーマットの並び替え軸の列（見出しが空・「発注点」なら -1） */
const _axisCol = (headers: readonly string[], hasCategoryCol: boolean, at: number): number => (hasCategoryCol && headers[at] && headers[at] !== '発注点' ? at : -1)

/**
 * 棚卸品目 CSV の解析（品目名,単位,単価,カテゴリ,エイリアス,…）。
 * 推奨フォーマット（exportConfigCSV の出力）に加え、旧2/3/4列フォーマットも受け付ける。
 *
 * 先頭行がヘッダでないファイルは throw する。黙ってヘッダ扱いにすると先頭の品目が消えるため、
 * 呼び出し側は列指定（parseMappedCSV）へ誘導する。
 */
export function parseItemCSV(csvText: unknown, { keepMeta = false, splitByCode = false }: { keepMeta?: boolean, splitByCode?: boolean } = {}): ParsedImport {
  const records = _records(csvText)

  const headers = records[0]!.cols.map(h => h.trim())   // 2行以上ある
  if (!looksLikeHeaderRow(headers)) {
    throw Object.assign(
      new Error('1行目が見出し行ではありません。列を指定して取り込んでください（先頭の品目を見出しとして捨てないため）'),
      { code: IMPORT_ERROR_NO_HEADER },
    )
  }

  const isOldFormat    = headers[1] === 'エイリアス'
  const hasPriceCol    = !isOldFormat && headers[2] === '単価'
  const hasCategoryCol = hasPriceCol  && headers[3] === 'カテゴリ'
  // 発注点は列位置が可変（将来の列追加に耐える）ため、ヘッダ名で位置を特定する。
  // 列が無い旧CSVは既存の発注点を保持（非破壊）。
  const reorderIdx     = headers.indexOf('発注点')
  // 推奨フォーマットの並び替え軸列（10・11列目）。列名はそのまま軸名の候補になる。
  // 発注点列が繰り上がっている旧エクスポートを軸列と誤認しないよう名前で除外する。
  const axisAIdx = _axisCol(headers, hasCategoryCol, 9)
  const axisBIdx = _axisCol(headers, hasCategoryCol, 10)

  const parsed = _emptyParsed()
  parsed.headers          = headers
  parsed.hasReorderColumn = reorderIdx >= 0
  // 軸の列を使うのは、その見出しが空でないときだけ（上の判定）。?? null は当たらない
  parsed.axisHeaders      = [
    axisAIdx >= 0 ? headers[axisAIdx] ?? null : null,
    axisBIdx >= 0 ? headers[axisBIdx] ?? null : null,
  ]

  // 別名（エイリアス）は取り込まない。
  //
  // 列は位置で決めているのに、5列目が「エイリアス」かどうかを列名で確かめていなかった。
  // 5列目が別の意味を持つファイル（規格・旧品名など）では、その値が全行の別名として
  // 読まれ、1つの値を多数の品目が取り合う＝全件衝突になっていた（実データで1093件）。
  // 別名は voice 入力の名寄せにしか効かないのに、取込のたびに大量の選択を強いる。
  //
  // 既存の別名（config.dictionary）は消さない。ここでは「ファイルから増やさない」だけ。
  const spec: ItemSpec = { name: 0, reorderPoint: reorderIdx }
  if (isOldFormat) {
    // 旧2列フォーマットは 品目名 + エイリアス だったので、品目名だけを読む
  } else if (hasCategoryCol) {
    Object.assign(spec, {
      unit: 1, price: 2, category: 3, code: 5,
      categoryCode: 6, prevMonth: 7, lotSize: 8, axisA: axisAIdx, axisB: axisBIdx,
    })
  } else if (hasPriceCol) {
    Object.assign(spec, { unit: 1, price: 2 })
  } else {
    Object.assign(spec, { unit: 1 })
  }

  _collectRows({ records: records.slice(1), parsed, spec, headers, keepMeta, splitByCode })

  if (parsed.rows.length === 0) throw noValidRowsError(parsed)
  return parsed
}

/**
 * 任意CSVをフィールドマッピング指定で解析。
 * mapping = { name, unit, price, category, code, lotSize, prevMonth, axisA, axisB }（null=使用しない）
 *
 * @param {object} [opts]
 * @param {boolean} [opts.hasHeader=true] false なら1行目もデータ行として扱う（ヘッダ無しファイル）
 */
/**
 * このアプリが書き出した品目リストか（services/exportBuild.js の itemHeaders）。
 * そうなら列の対応を見出しの名前で返す（問いなしで取り込める）。違えば null。
 * 金額なしで書き出したもの（単価の列が無い）・非表示の列が無いものも当てる。
 * 並び替えの2列は「入数」の直後の2列（名前は店の軸名なので位置で決める）
 */
export const OWN_ITEM_HEADERS = ['品目名', '単位', 'カテゴリ', 'エイリアス', '商品コード', '分類コード', '前月実績', '入数', '発注点']
export function ownItemMapping(csvText: unknown): ItemMapping | null {
  const { rows, error } = tokenizeCSV(csvText)
  const first = rows[0]
  if (error || !first) return null
  const h = first.cols.map(c => String(c ?? '').trim())
  if (h[0] !== '品目名' || !OWN_ITEM_HEADERS.every(k => h.includes(k))) return null
  const at = (k: string): number | null => { const i = h.indexOf(k); return i >= 0 ? i : null }
  // 入数・発注点は上で有ると確かめた（at と同じ番号）
  const lot = h.indexOf('入数'), reorder = h.indexOf('発注点')
  const axisA = lot + 1 < reorder ? lot + 1 : null
  const axisB = lot + 2 < reorder ? lot + 2 : null
  return {
    name: 0, unit: at('単位'), price: at('単価'), category: at('カテゴリ'), code: at('商品コード'),
    categoryCode: at('分類コード'), prevMonth: at('前月実績'), lotSize: lot, axisA, axisB,
    reorderPoint: reorder, hidden: at('非表示'),
  }
}

export interface MappedCsvOpts {
  hasHeader?: boolean
  keepMeta?: boolean
  splitByCode?: boolean
  headerRow?: number
  headerNamed?: boolean
}

const _headerAt = (headers: readonly string[], at: number | null | undefined): string | null => (at != null ? (headers[at] ?? null) : null)

/** 列の指定のうち、選ばれた列（0以上）だけ。reorderPoint・categoryCode・hidden は、このアプリの品目リスト（ownItemMapping）から来たときだけ入る */
function _specOf(mapping: ItemMapping, nameCol: number): ItemSpec {
  const spec: ItemSpec = { name: nameCol }
  const keys: readonly ItemSpecKey[] = ['unit', 'price', 'category', 'code', 'lotSize', 'spec', 'prevMonth', 'axisA', 'axisB', 'reorderPoint', 'categoryCode', 'hidden']
  for (const k of keys) {
    const at = mapping[k]
    if (at != null && at >= 0) spec[k] = at
  }
  return spec
}

export function parseMappedCSV(csvText: unknown, mapping: ItemMapping = {}, opts: MappedCsvOpts = {}): ParsedImport {
  const nameCol = mapping.name
  if (nameCol === null || nameCol === undefined) throw new Error('品目名列を選択してください')

  const { hasHeader = true, keepMeta = false, splitByCode = false } = opts
  // 表がファイルの1行目から始まるとは限らない。実物の帳票は社名・発行日・空行が
  // 上に乗っていて、見出しは5行目だったりする。`hasHeader` の2択では
  // 「1行目が見出し」か「1行目からデータ」しか言えず、前置きのあるファイルは
  // どちらを選んでも先頭の数行がゴミとして混ざる。
  //   headerRow   … データが始まる直前の行（0始まり）。-1 = 1行目からデータ
  //   headerNamed … その行を列名として使うか（使わないなら前置きとして捨てるだけ）
  const headerRow   = opts.headerRow   ?? (hasHeader ? 0 : -1)
  const headerNamed = opts.headerNamed ?? hasHeader

  const { rows: records, error } = tokenizeCSV(csvText)
  if (error) throw Object.assign(new Error(error.message), { code: error.code, line: error.line })
  if (records.length <= headerRow + 1) throw new Error('データ行がありません')

  const named   = headerNamed && headerRow >= 0
  const headers = named ? records[headerRow]!.cols.map(h => h.trim()) : []   // headerRow + 1 行より多い
  const parsed  = _emptyParsed()
  parsed.headers     = headers
  parsed.axisHeaders = [_headerAt(headers, mapping.axisA), _headerAt(headers, mapping.axisB)]

  const spec = _specOf(mapping, nameCol)
  parsed.hasReorderColumn = spec.reorderPoint !== undefined
  parsed.hasHiddenColumn  = spec.hidden !== undefined

  _collectRows({
    records: records.slice(headerRow + 1),
    parsed, spec, keepMeta, splitByCode,
    // 見出し名が無いときは列数の基準も無いので、列数不一致の判定はしない
    headers,
  })

  if (parsed.rows.length === 0) throw noValidRowsError(parsed)
  return parsed
}
