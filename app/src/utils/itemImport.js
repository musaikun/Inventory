/**
 * 品目マスタ取込のロジック（状態を持たない純粋関数）。
 *
 * 取込は「解析 → 計画 → 適用」の3段に分かれる。
 *   parse*  … ファイルを行の中間表現へ。取り込めない行は行番号・列・理由を残す
 *   buildImportPlan … 現在の品目マスタ＋解析結果から「取込後の状態」と「差分」を組み立てる
 *   （適用は useConfig.js 側。ここでは何も書き換えない）
 *
 * 計画が状態を書き換えないので、取込前プレビューと実際の取込で必ず同じ結果になる。
 * プレビューで作った計画をそのまま適用する（同じ入力から2回組み立て直さない）。
 *
 * CSV の字句解析と数値の読み方は utils/csvParse.js に一本化してある。
 */

import { tokenizeCSV, readNumericCell, parseCSVLine as _parseCSVLine } from './csvParse.js'
import { normHeader, isMetaName, metaReason } from './importText.js'
import { IMPORT_MAX_REORDER_POINT, IMPORT_MAX_UNIT_PRICE } from './importLimits.js'
import { parsePackSpec } from '../services/packSpec.js'
const _halfNum = v => String(v ?? '').trim().replace(/[０-９．]/g, c => String.fromCharCode(c.charCodeAt(0) - 0xFEE0))

export const IMPORT_MODE_MERGE   = 'merge'    // 追加・更新（既定）。ファイルに無い既存品目は残す
export const IMPORT_MODE_REPLACE = 'replace'  // 全入れ替え。ファイルに無い既存品目は削除する

// エイリアス衝突の解決方法。既定は「既存を守る」＝黙って奪わない。
export const ALIAS_KEEP_EXISTING = 'keep'      // 既存品目のエイリアスをそのまま残す
export const ALIAS_TAKEOVER      = 'takeover'  // ファイルの指定を優先して付け替える

// 品目名の長さ上限（worker の MAX_INGREDIENT_LEN と揃える）
export const ITEM_NAME_MAX = 200

// 解析エラーのコード（UI が文言と次の操作を選ぶために使う）
export const IMPORT_ERROR_NO_HEADER     = 'no_header'
export const IMPORT_ERROR_NO_VALID_ROWS = 'no_valid_rows'

/**
 * 取り込める行が1件も無いときの例外。
 *
 * 「1件も取り込めなかった」だけを投げると、なぜ取り込めなかったのかが画面から消える。
 * 除外・エラーの明細を例外へ載せて、プレビューが行番号・列・理由を出せるようにする。
 */
function _noValidRowsError(parsed) {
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

// 差分表示の対象フィールド（label は画面表示、map は config のマップ名）
export const DIFF_FIELDS = [
  { key: 'unit',         label: '単位',       map: 'units' },
  { key: 'price',        label: '単価',       map: 'prices' },
  { key: 'category',     label: '分類',   map: 'categories' },
  { key: 'code',         label: '商品コード', map: 'codes' },
  { key: 'prevMonth',    label: '前月実績',   map: 'prevMonths' },
  { key: 'lotSize',      label: '入数',       map: 'lotSizes' },
  { key: 'reorderPoint', label: '発注点',     map: 'reorderPoints' },
]

// ヘッダ行の1列目に現れうる「品目名」列の呼び方。
// 先頭行がこのどれでもないファイルは、ヘッダ無しとして扱って列指定を促す
// （先頭行を黙ってヘッダ扱いにすると、1品目目が取り込まれずに消える）。
const NAME_HEADERS = ['品目名', '商品名', '品名', '名称', 'item', 'itemname', 'name']

/** 1行だけをセルへ分解する（csvParse の再公開。既存の呼び出し元との互換のため残す） */
export const parseCSVLine = _parseCSVLine

/** 先頭行がヘッダ行として使えるか（1列目が「品目名」相当か） */
export function looksLikeHeaderRow(cols) {
  return NAME_HEADERS.includes(normHeader(cols?.[0]))
}

function _cellAt(cols, idx) {
  if (idx === null || idx === undefined || idx < 0) return undefined
  const v = cols[idx]
  if (v === undefined || v === null) return undefined
  const s = String(v).trim()
  return s === '' ? undefined : s
}

function _tagList(cols, idx) {
  const s = _cellAt(cols, idx)
  if (s === undefined) return undefined
  const arr = s.split('|').map(x => x.trim()).filter(Boolean)
  return arr.length ? [...new Set(arr)] : undefined
}

function _emptyParsed() {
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
function _numCell(cols, idx, opts = {}) {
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
function _buildRow({ line, cols, spec, headers }) {
  const unreadable = []
  const label = (idx, fallback) => headers?.[idx]?.trim() || fallback

  const num = (idx, fallback, opts) => {
    const r = _numCell(cols, idx, { line, columnLabel: label(idx, fallback), ...opts })
    if (r.error) unreadable.push(r.error)
    return r
  }

  const row = { line, aliases: [] }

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
    if (r.value !== undefined) row.price = r.value
  }
  if (spec.categoryCode !== undefined) {
    // 分類コードは worker 側に数値契約が無いので、上限を勝手に足さない
    const r = num(spec.categoryCode, '分類コード')
    if (r.value !== undefined) row.categoryCode = r.value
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
    if (r.error) row.reorderPointUnreadable = true
    else row.reorderPoint = r.empty ? null : (r.value ?? null)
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
function _codeCollisions(records, spec) {
  if (spec.code === undefined) return new Set()
  const byName = new Map()
  for (const { cols } of records) {
    const n = _cellAt(cols, spec.name)
    const c = _cellAt(cols, spec.code)
    if (!n || !c) continue
    if (!byName.has(n)) byName.set(n, new Set())
    byName.get(n).add(c)
  }
  const out = new Set()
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
function _collectRows({ records, parsed, spec, headers, keepMeta = false, splitByCode = false }) {
  const seen = new Set()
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
    row.name = name
    parsed.rows.push(row)
  }
}

/** ファイル全体をレコードへ分解し、共通のエラー条件をここで throw する */
function _records(csvText) {
  const { rows, error } = tokenizeCSV(csvText)
  if (error) throw Object.assign(new Error(error.message), { code: error.code, line: error.line })
  if (rows.length < 2) throw new Error('データ行がありません')
  return rows
}

/**
 * 棚卸品目 CSV の解析（品目名,単位,単価,カテゴリ,エイリアス,…）。
 * 推奨フォーマット（exportConfigCSV の出力）に加え、旧2/3/4列フォーマットも受け付ける。
 *
 * 先頭行がヘッダでないファイルは throw する。黙ってヘッダ扱いにすると先頭の品目が消えるため、
 * 呼び出し側は列指定（parseMappedCSV）へ誘導する。
 */
export function parseItemCSV(csvText, { keepMeta = false, splitByCode = false } = {}) {
  const records = _records(csvText)

  const headers = records[0].cols.map(h => h.trim())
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
  const axisAIdx = (hasCategoryCol && headers[9]  && headers[9]  !== '発注点') ? 9  : -1
  const axisBIdx = (hasCategoryCol && headers[10] && headers[10] !== '発注点') ? 10 : -1

  const parsed = _emptyParsed()
  parsed.headers          = headers
  parsed.hasReorderColumn = reorderIdx >= 0
  parsed.axisHeaders      = [
    axisAIdx >= 0 ? headers[axisAIdx] : null,
    axisBIdx >= 0 ? headers[axisBIdx] : null,
  ]

  // 別名（エイリアス）は取り込まない。
  //
  // 列は位置で決めているのに、5列目が「エイリアス」かどうかを列名で確かめていなかった。
  // 5列目が別の意味を持つファイル（規格・旧品名など）では、その値が全行の別名として
  // 読まれ、1つの値を多数の品目が取り合う＝全件衝突になっていた（実データで1093件）。
  // 別名は voice 入力の名寄せにしか効かないのに、取込のたびに大量の選択を強いる。
  //
  // 既存の別名（config.dictionary）は消さない。ここでは「ファイルから増やさない」だけ。
  const spec = { name: 0, reorderPoint: reorderIdx }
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

  if (parsed.rows.length === 0) throw _noValidRowsError(parsed)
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
export function ownItemMapping(csvText) {
  const { rows, error } = tokenizeCSV(csvText)
  if (error || !rows.length) return null
  const h = rows[0].cols.map(c => String(c ?? '').trim())
  if (h[0] !== '品目名' || !OWN_ITEM_HEADERS.every(k => h.includes(k))) return null
  const at = k => { const i = h.indexOf(k); return i >= 0 ? i : null }
  const lot = at('入数'), reorder = at('発注点')
  const axisA = lot + 1 < reorder ? lot + 1 : null
  const axisB = lot + 2 < reorder ? lot + 2 : null
  return {
    name: 0, unit: at('単位'), price: at('単価'), category: at('カテゴリ'), code: at('商品コード'),
    categoryCode: at('分類コード'), prevMonth: at('前月実績'), lotSize: lot, axisA, axisB,
    reorderPoint: reorder, hidden: at('非表示'),
  }
}

export function parseMappedCSV(csvText, mapping = {}, opts = {}) {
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
  const headers = named ? records[headerRow].cols.map(h => h.trim()) : []
  const parsed  = _emptyParsed()
  parsed.headers     = headers
  parsed.axisHeaders = [
    mapping.axisA != null ? (headers[mapping.axisA] ?? null) : null,
    mapping.axisB != null ? (headers[mapping.axisB] ?? null) : null,
  ]

  const spec = { name: nameCol }
  // reorderPoint・categoryCode・hidden は、このアプリの品目リスト（ownItemMapping）から来たときだけ入る
  for (const k of ['unit', 'price', 'category', 'code', 'lotSize', 'spec', 'prevMonth', 'axisA', 'axisB', 'reorderPoint', 'categoryCode', 'hidden']) {
    if (mapping[k] != null && mapping[k] >= 0) spec[k] = mapping[k]
  }
  parsed.hasReorderColumn = spec.reorderPoint !== undefined
  parsed.hasHiddenColumn  = spec.hidden !== undefined

  _collectRows({
    records: records.slice(headerRow + 1),
    parsed, spec, keepMeta, splitByCode,
    // 見出し名が無いときは列数の基準も無いので、列数不一致の判定はしない
    headers,
  })

  if (parsed.rows.length === 0) throw _noValidRowsError(parsed)
  return parsed
}

// ── 割り当て（並び替え軸）の復元 ──────────────────────────────────────────────
// 優先度: ファイルの軸列 > 現在の割り当て > アーカイブ。返すだけで書き換えない。
function _planAssignments(order, current, fileTagsA, fileTagsB) {
  const a = {}, b = {}
  const restored = new Set()
  for (const nm of order) {
    const liveA = current.tagsA?.[nm],        liveB = current.tagsB?.[nm]
    const fA    = fileTagsA?.[nm],            fB    = fileTagsB?.[nm]
    const rA    = current.tagsArchiveA?.[nm], rB    = current.tagsArchiveB?.[nm]
    const av = fA !== undefined ? fA : liveA !== undefined ? liveA : rA
    const bv = fB !== undefined ? fB : liveB !== undefined ? liveB : rB
    if (av !== undefined) a[nm] = Array.isArray(av) ? [...av] : av
    if (bv !== undefined) b[nm] = Array.isArray(bv) ? [...bv] : bv
    if ((fA === undefined && liveA === undefined && rA !== undefined) ||
        (fB === undefined && liveB === undefined && rB !== undefined)) restored.add(nm)
  }
  return { tagsA: a, tagsB: b, restoredTags: restored.size }
}

// ── 差分 ──────────────────────────────────────────────────────────────────────
// dictionary は「別名 → 品目名」なので、品目名から別名を引く索引を1回だけ作る。
function _aliasIndex(dictionary) {
  const idx = new Map()
  for (const [alias, target] of Object.entries(dictionary ?? {})) {
    if (!idx.has(target)) idx.set(target, [])
    idx.get(target).push(alias)
  }
  for (const list of idx.values()) list.sort()
  return idx
}

function _fmt(v) {
  if (v === undefined || v === null || v === '') return ''
  if (Array.isArray(v)) return v.join('・')
  return String(v)
}

function _diffItem(name, current, next, beforeAliases, afterAliases) {
  const changes = []
  for (const f of DIFF_FIELDS) {
    const before = _fmt(current[f.map]?.[name])
    const after  = _fmt(next[f.map]?.[name])
    if (before !== after) changes.push({ field: f.label, before, after })
  }
  const ba = (beforeAliases.get(name) ?? []).join(',')
  const aa = (afterAliases.get(name)  ?? []).join(',')
  if (ba !== aa) changes.push({ field: 'エイリアス', before: ba, after: aa })
  for (const [key, label] of [['tagsA', '並び替え①'], ['tagsB', '並び替え②']]) {
    const before = _fmt(current[key]?.[name])
    const after  = _fmt(next[key]?.[name])
    if (before !== after) changes.push({ field: label, before, after })
  }
  return changes
}

/**
 * エイリアスの割り当てを決める。
 *
 * 既存の別名が別の品目を指している場合、取込側が黙って奪うと「別名で検索したら
 * 知らない品目が出る」状態になる。既定（ALIAS_KEEP_EXISTING）では奪わず、
 * 衝突として返して画面に出す。ALIAS_TAKEOVER が明示されたときだけ付け替える。
 *
 * 品目名そのものと同じ別名（既存品目を隠してしまう）も衝突として扱う。
 *
 * 現在、取込は別名を1件も持ち込まない（parseItemCSV が読まない）ため、この関数は
 * 既存の別名をそのまま次の状態へ引き継ぐだけになる。衝突解決の規則は、別名の取込を
 * 復活させるときのために残してある。
 *
 * 衝突は3種で、**どちらの選択でも「画面の文言どおり」の結果**にする。
 *   existing … 既存の別名が別品目を指す。keep=既存を維持 / takeover=ファイルへ付け替え
 *   item     … 別名が既存の品目名と同じ。keep=品目を隠さない / takeover=ファイルへ付け替え
 *   file     … ファイル内で2品目が同じ別名を取り合う。
 *              keep=ファイルの**先頭行**を維持 / takeover=**あとの行**へ付け替える
 *              （「ファイルの指定を優先する」を選んだのに先頭行だけが残ると、
 *                画面の説明と結果がずれるため、ファイル内衝突も同じ規則で動かす）
 */
function _planAliases({ rows, orderSet, baseDictionary, removedSet, policy }) {
  const dictionary = { ...baseDictionary }
  const conflicts  = []
  const claimed    = new Map()   // alias -> 今回のファイルで採用済みの品目
  const takeover   = policy === ALIAS_TAKEOVER

  for (const row of rows) {
    if (!orderSet.has(row.name)) continue
    for (const alias of row.aliases) {
      const currentOwner = baseDictionary[alias]
      const fileOwner    = claimed.get(alias)

      // 同じ別名をファイル内の2品目が取り合っている
      if (fileOwner && fileOwner !== row.name) {
        conflicts.push({ alias, from: fileOwner, to: row.name, line: row.line, kind: 'file' })
        if (!takeover) continue
      } else if (orderSet.has(alias) && alias !== row.name) {
        // 既存品目の名前を別名にすると、その品目が検索から隠れる
        conflicts.push({ alias, from: alias, to: row.name, line: row.line, kind: 'item' })
        if (!takeover) continue
      } else if (currentOwner && currentOwner !== row.name && !removedSet.has(currentOwner)) {
        // 既存の別名が別の品目を指している
        conflicts.push({ alias, from: currentOwner, to: row.name, line: row.line, kind: 'existing' })
        if (!takeover) continue
      }

      dictionary[alias] = row.name
      claimed.set(alias, row.name)
    }
  }

  return { dictionary, aliasConflicts: conflicts }
}

/**
 * 解析結果と現在の品目マスタから「取込後の状態」と「差分」を組み立てる。
 * current は useConfig の config と同じ形（この関数は current を書き換えない）。
 *
 * @param {object}  parsed   parseItemCSV / parseMappedCSV の返り値
 * @param {object}  current  現在の品目マスタ
 * @param {object}  opts     { mode, itemLimit, axisNameMax, aliasPolicy }
 * @returns {object} 適用に必要な全マップ＋summary（件数と差分）
 */
function _mergeOrder(existingOrder, incoming, acceptedNew) {
  const existingSet = new Set(existingOrder)
  const file = [...new Set(incoming)].filter(n => existingSet.has(n) || acceptedNew.has(n))
  const fileExisting = file.filter(n => existingSet.has(n))
  const fileExistingSet = new Set(fileExisting)
  // 1. 既存品目の並べ直し
  let k = 0
  const out = existingOrder.map(n => fileExistingSet.has(n) ? fileExisting[k++] : n)
  // 2. 新しい品目を差し込む
  for (let i = 0; i < file.length; i++) {
    const n = file[i]
    if (!acceptedNew.has(n)) continue
    if (i > 0) { out.splice(out.indexOf(file[i - 1]) + 1, 0, n); continue }
    const next = file.find(x => existingSet.has(x))
    if (next) out.splice(out.indexOf(next), 0, n)
    else out.push(n)
  }
  return out
}
/** @returns {import('./importPlan.js').ImportPlan} 取込計画（形は importPlan.ts） */
export function buildImportPlan(parsed, current, opts = {}) {
  const {
    mode        = IMPORT_MODE_MERGE,
    itemLimit   = Infinity,     // Free プランの品目上限（Pro は Infinity）
    axisNameMax = 10,
    aliasPolicy = ALIAS_KEEP_EXISTING,
    // 前に削除した品目（config.deletedItems）を入れ直すか。既定は入れない（User決定 2026-10-07）。
    // 削除は取込元ファイルとは別に決めたことなので、黙って復活させない。プレビューで選び直せる
    restoreDeleted = false,
  } = opts

  const isMerge = mode !== IMPORT_MODE_REPLACE
  const rows    = parsed.rows
  if (!rows.length) throw _noValidRowsError(parsed)

  const existingOrder = Array.isArray(current.order) ? [...current.order] : []
  const existingSet   = new Set(existingOrder)

  // 追加候補。マージでは既存に無い品目だけが「追加」になる。
  const deletedSet = new Set(Array.isArray(current.deletedItems) ? current.deletedItems : [])
  const deletedSkipped = restoreDeleted ? [] : rows.map(r => r.name).filter(n => deletedSet.has(n) && !existingSet.has(n))
  const skipSet = new Set(deletedSkipped)
  const incoming = rows.map(r => r.name).filter(n => !skipSet.has(n))
  const newNames = isMerge ? incoming.filter(n => !existingSet.has(n)) : incoming

  // Free 上限。マージでは既存品目を絶対に削らず、入り切らない分だけを truncated として返す。
  const room = Number.isFinite(itemLimit)
    ? Math.max(0, itemLimit - (isMerge ? existingOrder.length : 0))
    : Infinity
  const acceptedNew   = newNames.length > room ? newNames.slice(0, room) : newNames
  const truncated     = newNames.length > room ? newNames.slice(room)    : []

  // 並びは**ファイルの並びを再現する**（User指示 2026-10-02）。以前はマージで既存品目の位置を
  // 動かさず、最初に別の順で入った品目リストの並び（逆順など）がそのまま残っていた。
  //   1. ファイルにある既存品目は、いま居る位置の集合の中でファイルの順に並べ直す
  //   2. 新しい品目は、ファイルで直前にある品目のすぐ後ろへ（先頭なら次の既存品目の前、無ければ末尾）
  //   3. ファイルに無い既存品目は動かさない
  const order = isMerge ? _mergeOrder(existingOrder, incoming, new Set(acceptedNew)) : acceptedNew
  const orderSet = new Set(order)
  const removed  = isMerge ? [] : existingOrder.filter(n => !orderSet.has(n))

  // マージは既存値から始め、ファイルにある値だけを上書きする（空欄は既存を消さない）。
  // 全入れ替えは空から組み立て直すので、ファイルに無い品目の属性は残らない。
  const next = isMerge
    ? {
        units:         { ...current.units },
        prices:        { ...current.prices },
        categories:    { ...current.categories },
        codes:         { ...current.codes },
        categoryCodes: { ...current.categoryCodes },
        prevMonths:    { ...current.prevMonths },
        lotSizes:      { ...current.lotSizes },
        reorderPoints: { ...current.reorderPoints },
      }
    : {
        units: {}, prices: {}, categories: {}, codes: {}, categoryCodes: {},
        prevMonths: {}, lotSizes: {},
        // 発注点列を持たないファイルでは既存の発注点を消さない（非破壊）
        reorderPoints: parsed.hasReorderColumn ? {} : { ...current.reorderPoints },
      }

  // 全入れ替えでも、消える品目を指していた別名は落とす。残す別名を土台にして衝突を判定する。
  const baseDictionary = isMerge
    ? { ...current.dictionary }
    : Object.fromEntries(
        Object.entries(current.dictionary ?? {}).filter(([, target]) => orderSet.has(target)),
      )

  const fileTagsA = {}, fileTagsB = {}
  const packHints = []   // 規格から読んだ入数の候補（取り込みの確認画面で人が確かめる・D-050④）
  const categoryCodeChanges = []
  for (const row of rows) {
    if (!orderSet.has(row.name)) continue      // 上限を超えて入らなかった品目
    if (row.unit      !== undefined) next.units[row.name]      = row.unit
    if (row.price     !== undefined) next.prices[row.name]     = row.price
    if (row.category  !== undefined) next.categories[row.name] = row.category
    if (row.code      !== undefined) next.codes[row.name]      = row.code
    if (row.prevMonth !== undefined) next.prevMonths[row.name] = row.prevMonth
    // 入数の欄が「50×10」のような規格の書き方なら、数としては入れず候補にする（D-050④）
    if (row.lotSize   !== undefined && !(String(row.lotSize).trim() && !/^\d+(\.\d+)?$/.test(_halfNum(row.lotSize)) && parsePackSpec(row.lotSize))) next.lotSizes[row.name] = row.lotSize
    {
      const src = [row.spec, row.lotSize].find(v => v !== undefined && String(v).trim() && !/^\d+(\.\d+)?$/.test(_halfNum(v)) && parsePackSpec(v))
      const p = src !== undefined ? parsePackSpec(src) : null
      if (p) packHints.push({ name: row.name, text: String(src).trim(), ...p })
    }
    if (row.categoryCode !== undefined && row.category) next.categoryCodes[row.category] = row.categoryCode
    if (parsed.hasReorderColumn) {
      if (row.reorderPointUnreadable) {
        // 読めなかった欄は変えない。この列を持つファイルは発注点を置き直すので、
        // 何もしないと「読めなかった」が「解除」に化ける。
        const prev = current.reorderPoints?.[row.name]
        if (prev !== undefined) next.reorderPoints[row.name] = prev
      }
      else if (row.reorderPoint === null) delete next.reorderPoints[row.name]
      else if (row.reorderPoint !== undefined) next.reorderPoints[row.name] = row.reorderPoint
    }
    if (row.tagsA !== undefined) fileTagsA[row.name] = row.tagsA
    if (row.tagsB !== undefined) fileTagsB[row.name] = row.tagsB
  }

  // 非表示の列があるファイルだけ、非表示を置き直す（○ で非表示・空欄で表示。ファイルに無い品目はそのまま）
  const hiddenNow = new Set(current.hiddenItems ?? [])
  const hide = [], unhide = []
  if (parsed.hasHiddenColumn) {
    for (const row of rows) {
      if (!orderSet.has(row.name) || row.hidden === undefined) continue
      if (row.hidden && !hiddenNow.has(row.name)) hide.push(row.name)
      if (!row.hidden && hiddenNow.has(row.name)) unhide.push(row.name)
    }
  }

  // 分類コードはカテゴリ単位（品目単位の差分に出ないので、別立てで見せる）
  for (const [category, code] of Object.entries(next.categoryCodes)) {
    const before = current.categoryCodes?.[category]
    if (before !== code) categoryCodeChanges.push({ category, before: before ?? null, after: code })
  }
  for (const category of Object.keys(current.categoryCodes ?? {})) {
    if (!(category in next.categoryCodes)) {
      categoryCodeChanges.push({ category, before: current.categoryCodes[category], after: null })
    }
  }

  const { dictionary, aliasConflicts } = _planAliases({
    rows, orderSet, baseDictionary, removedSet: new Set(removed), policy: aliasPolicy,
  })
  next.dictionary = dictionary

  const { tagsA, tagsB, restoredTags } = _planAssignments(order, current, fileTagsA, fileTagsB)
  next.tagsA = tagsA
  next.tagsB = tagsB

  // 軸名が未設定なら、ファイルの列名を軸名に採用する
  const axisNames = [...(Array.isArray(current.axisNames) ? current.axisNames : ['', ''])]
  const axisNameChanges = []
  for (const i of [0, 1]) {
    const header = parsed.axisHeaders?.[i]
    if (header && !axisNames[i]) {
      const adopted = String(header).trim().slice(0, axisNameMax)
      axisNames[i] = adopted
      axisNameChanges.push({ index: i, before: '', after: adopted, source: String(header).trim() })
    }
  }

  // 差分。全入れ替えでも「取込後の値 vs 現在の値」で判定するので、
  // 値が消える品目も「更新」として現れる。
  const beforeAliases = _aliasIndex(current.dictionary)
  const afterAliases  = _aliasIndex(next.dictionary)
  const added = [], updated = [], unchanged = []
  for (const row of rows) {
    if (!orderSet.has(row.name)) continue
    if (!existingSet.has(row.name)) { added.push(row.name); continue }
    const changes = _diffItem(row.name, current, next, beforeAliases, afterAliases)
    if (changes.length) updated.push({ name: row.name, changes })
    else unchanged.push(row.name)
  }

  return {
    mode: isMerge ? IMPORT_MODE_MERGE : IMPORT_MODE_REPLACE,
    aliasPolicy,
    order,
    ...next,
    axisNames,
    restoredTags,
    manualItems: (current.manualItems ?? []).filter(n => orderSet.has(n)),
    hasReorderColumn: parsed.hasReorderColumn,
    hide, unhide,
    packHints,
    summary: {
      hiddenChanges: { hide: hide.length, unhide: unhide.length },
      added, updated, unchanged, removed, truncated,
      skipped:        parsed.skipped,
      errors:         parsed.errors ?? [],
      // 読めなくてその欄だけ触らなかったもの／列数が合わなかった行。
      // どちらも行は入っている。件数を出さないと「黙って」に戻る。
      unreadable:     parsed.unreadable ?? [],
      columnMismatch: parsed.columnMismatch ?? [],
      // 品目に見えないので外した行。件数だけでなく理由も渡す（戻す判断ができるように）
      metaRows:       parsed.metaRows ?? [],
      // 同名・別コード。「重複」に混ぜると、別商品が消えたことに気づけない
      codeCollisions: parsed.codeCollisions ?? [],
      // 前に削除したので入れなかった品目（restoreDeleted で入れ直せる）
      deletedSkipped,
      truncatedNames: parsed.truncatedNames ?? [],
      aliasConflicts,
      categoryCodeChanges,
      axisNameChanges,
      duplicates: parsed.duplicates,
      rows:       rows.length,
      total:      order.length,
      // 発注点列を持つファイルだけが発注点を書き換える。持たなければ既存を保持する。
      reorderPointsFromFile: parsed.hasReorderColumn,
      reorderPointsCleared:  parsed.hasReorderColumn
        ? rows.filter(r => orderSet.has(r.name) && r.reorderPoint === null
            && current.reorderPoints?.[r.name] !== undefined).map(r => r.name)
        : [],
    },
  }
}

/** プレビュー用に件数だけを取り出す（UIが毎回数え直さないため） */
export function summaryCounts(summary) {
  return {
    added:          summary.added.length,
    updated:        summary.updated.length,
    unchanged:      summary.unchanged.length,
    removed:        summary.removed.length,
    truncated:      summary.truncated.length,
    skipped:        summary.skipped.length,
    errors:         (summary.errors ?? []).length,
    unreadable:     (summary.unreadable ?? []).length,
    metaRows:       (summary.metaRows ?? []).length,
    codeCollisions: (summary.codeCollisions ?? []).length,
    columnMismatch: (summary.columnMismatch ?? []).length,
    aliasConflicts: (summary.aliasConflicts ?? []).length,
    truncatedNames: (summary.truncatedNames ?? []).length,
    duplicates:     summary.duplicates,
    total:          summary.total,
  }
}

export const IMPORT_EXCLUDED_MAX = 300
export const EXCLUDED_BY_LIMIT = '品目数の上限で入りませんでした'

/**
 * 取込で品目にならなかった行を、あとから一覧で確かめられる形にする（直近1回分だけ残す）。
 * 名前の無い行（空行）は数えない。見せても何の行か分からず、戻しようもない。
 * @returns {{ at:string, total:number, rows:Array<{name:string, reason:string}> }}
 */
export function importExcludedRecord(summary, at = new Date().toISOString()) {
  const rows = []
  const push = (name, reason) => { if (name) rows.push({ name: String(name), reason }) }
  for (const r of summary?.metaRows ?? [])       push(r.name, r.reason)
  for (const r of summary?.skipped ?? [])        push(r.name, r.reason)
  for (const r of summary?.codeCollisions ?? []) push(r.code ? `${r.name}（${r.code}）` : r.name, r.reason)
  for (const n of summary?.truncated ?? [])      push(n, EXCLUDED_BY_LIMIT)
  return { at, total: rows.length, rows: rows.slice(0, IMPORT_EXCLUDED_MAX) }
}
