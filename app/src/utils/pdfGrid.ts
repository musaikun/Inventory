/**
 * PDFのトークンを「行×列の表」に組み直す。
 *
 * PDFの列指定だけが、他の取込と**違う操作**だった。CSV・Excel は
 * 「見出しの行はどれ？ → どの列が品目名？」と表の上で答えるのに、PDFだけは
 * 紙の上の文字をタップして列を作る別の画面で、覚えたことが経路をまたいで効かない。
 * ここで紙を先に表へ均しておけば、そのあとは `ImportMapper` ── CSV・Excel と
 * 同じ画面 ── にそのまま流せる。紙の上で直接指定する画面は、この道に一本化して廃止した。
 *
 * 段組み（同じ形の表が1枚の紙に横に並ぶ帳票）は、**この変換の中で解く**。
 * 右段を左段の下へ縦に積んでしまえば表は1枚になり、「1列＝1項目」という
 * `ImportMapper` の前提に触れずに済む。段の数は人に訊く ── 少なく答えると
 * 右半分がまるごと落ちるが、読んだ後では「無いこと」に気づけないため。
 *
 * 列の決め方は2段構え。
 *
 *   ① 行ごとに、隣り合う文字を**セル**へまとめる（区間が触れていれば同じセル）。
 *      折り返した品目名（`豆乳` / `２００ｍｌ`）はここで1つになる。
 *   ② セルの数がそろっている行が多数なら、**何番目のセルか**で列にする。
 *
 * ②が肝で、x座標だけで列を作ると**見出しと数字がずれる**。帳票の見出しは左寄せ、
 * 数量・単価は右寄せで刷られるため、`単価` の見出しは価格の少し左、`数量` の見出しは
 * 価格に重なる位置に来る。x で束ねると「単価の列は全行空、価格は数量の列」という
 * 表ができあがり、列指定の画面では見出しの名前と中身が食い違ったまま人が選ぶことになる。
 * セルの数がそろわない行（帳票の表題・欠けのある行）だけ、位置から当てる。
 */
import { toCSVRow } from './csvParse.js'
import {
  COL_GAP, WIDE_RATIO, DENSE_CELLS, MODAL_MIN, ROW_FACTOR, isNumberish, ROW_KEY,
  readingTokens, joinCell, rowsOf, rowTolOf, headTokensOf, tableBodyTokens,
} from './pdfGridTokens.js'
import type { GridCell, GridToken, PdfPage } from './pdfGridTokens.js'
import { bandsOf, normLayout } from './pdfGridLayout.js'
import type { GridLayout, LayoutOpts } from './pdfGridLayout.js'
// 紙の割り方は pdfGridLayout.ts、土台のトークン・見出し・行は pdfGridTokens.ts（REF-001）。画面はここから読む
export { GRID_MAX, planLayout, detectLayout } from './pdfGridLayout.js'

/** 見出し帯から足す列の位置（値ではなく位置を覚える。レシピに残る） */
export interface GridHead { x: number, y: number }
/** 列の範囲 */
interface ColRange { left: number, right: number }
/** 段ごと・行ごとのセルと、その行のページ */
interface PageRow { cells: GridCell[], page: number }
/** 表の作り方（画面で直した結果をそのままレシピに保存できる数値） */
export interface TableOpts extends LayoutOpts {
  rowFactor?: number
  edges?: readonly number[] | null
  heads?: readonly GridHead[] | null
}
/** 組み上がった表と、その作り方 */
export interface GridTable {
  rows: string[][]
  edges: readonly number[]
  rowFactor: number
  sections: number
  layout: GridLayout
  heads: GridHead[]
}


/** ページごとの見出し帯の語。画面は1ページ目を出し、値はページごとに読む */
export function pageHeads(pages: readonly PdfPage[] | null | undefined, { rowFactor = ROW_FACTOR }: { rowFactor?: number } = {}): GridToken[][] {
  const out: GridToken[][] = []
  for (const page of pages ?? []) {
    const tokens = readingTokens(page)
    out.push(tokens.length ? headTokensOf(tokens, rowTolOf(tokens, rowFactor)) : [])
  }
  return out
}

/** 覚えた位置からこれだけ離れていたら、別のものと見なす（翌月の紙で取り違えない） */
const HEAD_SNAP = 30

/**
 * 覚えた位置から、そのページの見出しの語を読む。
 *
 * **値は固定しない。** 「○月」は翌月変わるので、覚えるのは位置のほう。
 * ページごとに読むので、1ページ目=冷凍 / 2ページ目=乾物 のように**分類が混ざらない**
 * （ファイル単位の固定値にすると、ここで使えなくなる）。
 */
function headValuesOf(pages: readonly PdfPage[] | null | undefined, heads: readonly GridHead[], rowFactor: number): string[][] {
  const perPage = pageHeads(pages, { rowFactor })
  return perPage.map(tokens => heads.map(h => {
    let best: GridToken | null = null, bestD = Infinity
    for (const t of tokens) {
      const d = Math.hypot(t.x - h.x, t.y - h.y)
      if (d < bestD) { bestD = d; best = t }
    }
    return best && bestD <= HEAD_SNAP ? best.text : ''
  }))
}

const median = (xs: readonly number[]): number => {
  if (!xs.length) return 0
  const a = [...xs].sort((p, q) => p - q)
  const i = a.length >> 1
  // 空でないので a[i] はある。偶数個なら i は1以上
  return a.length % 2 ? a[i]! : (a[i - 1]! + a[i]!) / 2
}

/**
 * セル数がそろっている行が多数派なら、その並びから列の位置を決める。
 *
 * 位置を **min/max ではなく中央値** で取るのがここの肝。min/max は**たった1行の
 * 壊れた行で列が広がる** ── 品目名に空白があって2つに割れた行があると、その右半分が
 * 「2列目」の一員として数えられ、2列目の範囲が名前のところまで伸びる。そうなると
 * 位置で入れ直しても直らない（境界がもう動いてしまっている）。
 * 中央値なら、そういう行が数行あっても列の位置は紙に刷られたとおりに出る。
 *
 * 並び順ではなく位置で決めるのは、x座標だけで束ねると**見出しと数字がずれる**ため。
 * 帳票の見出しは左寄せ、数量・単価は右寄せで刷られるので、`単価` の見出しは価格の
 * 少し左に来る。そろっている行から「何番目のセルか」で列を作れば、見出しも数字も
 * 同じ列に入る。
 */
function ordinalColumns(dense: readonly GridCell[][]): { cols: ColRange[], modal: number } | null {
  const count = new Map<number, number>()
  for (const cells of dense) count.set(cells.length, (count.get(cells.length) ?? 0) + 1)
  let modal = 0, modalN = 0
  for (const [len, n] of count) if (n > modalN || (n === modalN && len > modal)) { modal = len; modalN = n }
  if (!modal || modalN < Math.max(2, dense.length * MODAL_MIN)) return null

  const lefts: number[][]  = Array.from({ length: modal }, () => [])
  const rights: number[][] = Array.from({ length: modal }, () => [])
  for (const cells of dense) {
    if (cells.length !== modal) continue
    // セルの数は modal なので、どの i も lefts・rights の中
    cells.forEach((c, i) => { lefts[i]!.push(c.left); rights[i]!.push(c.right) })
  }
  const cols = lefts.map((ls, i) => {
    const l = median(ls), r = median(rights[i]!)
    return { left: l, right: Math.max(l, r) }
  })
  return { cols, modal }
}

/** 位置だけで列を作る（セル数がそろわない紙の受け皿）。区間が触れていれば同じ列 */
function geometricColumns(cells: readonly GridCell[], secWidth: number): ColRange[] {
  const usable = secWidth > 0 ? cells.filter(c => c.right - c.left <= secWidth * WIDE_RATIO) : cells
  const cols: ColRange[] = []
  for (const c of [...usable].sort((a, b) => a.left - b.left)) {
    const last = cols[cols.length - 1]
    if (last && c.left <= last.right + COL_GAP) last.right = Math.max(last.right, c.right)
    else cols.push({ left: c.left, right: c.right })
  }
  return cols
}

/**
 * 自動で決めた列を、**人が直せる形**＝境界線の並びに落とす。
 *
 * 「この列とこの列を合わせる」「ここで分ける」は、境界を1本消す・足すだけで表せる。
 * 値そのものを書き換える直し方と違って、**同じ紙なら翌月も同じように効く**ので
 * レシピに残せる（`edges`）。列の区間が重なっていても、中間で切れば右寄せの数字と
 * 左寄せの見出しは同じ側に落ちる。
 */
export function edgesOfColumns(cols: readonly ColRange[]): number[] {
  const out: number[] = []
  for (let i = 0; i + 1 < cols.length; i++) {
    const at = (cols[i]!.right + cols[i + 1]!.left) / 2   // i + 1 < cols.length
    // 必ず左から右へ。列の範囲が重なっている紙で境界が前後すると、
    // `columnAtEdges` の走査が破綻して列がまるごと空になる
    const last = out[out.length - 1]
    out.push(last !== undefined && at <= last ? last : at)
  }
  return out
}

/** 境界の並びからセルの入る列番号を出す（境界方式。人が直したときはこちらを使う） */
function columnAtEdges(edges: readonly number[], cell: ColRange): number {
  const mid = (cell.left + cell.right) / 2
  let i = 0
  while (i < edges.length && mid >= edges[i]!) i++
  return i
}

/**
 * PDFの全ページを1枚の表にする。
 *
 * @param {Array<{tokens: Array<{text,x,y,w}>, rotate: number}>} pages `parsePdfFile` が返すページ
 * @param {{layout?: {cols,rows}, sections?: number}} opts 紙の割り方
 * @returns {string[][]} 行の配列。ページ順 → 段順（左の段を下まで → 次の段）に縦へ積む
 */
/**
 * ページのトークンを、段ごと・行ごとのセルに集める（列を決める前の段階）。
 * 表を組むときと、画面で「ここで分ける」と言われたときの両方から呼ぶ。
 */
function collectCells(pages: readonly PdfPage[] | null | undefined, layout: GridLayout, rowFactor: number): { all: PageRow[], secWidth: number } {
  const all: PageRow[] = []
  let secWidth = 0

  for (let pi = 0; pi < (pages?.length ?? 0); pi++) {
    const raw = readingTokens(pages?.[pi])
    if (!raw.length) continue
    const rowTol = rowTolOf(raw, rowFactor)
    const tokens = tableBodyTokens(raw, rowTol)
    if (!tokens.length) continue
    for (const band of bandsOf(tokens, layout.cols, layout.rows)) {
      const raw2: GridToken[] = []
      for (const t of tokens) {
        if (t.x < band.xMin || t.x >= band.xMax) continue
        if (t.y < band.yMin || t.y >= band.yMax) continue
        raw2.push(t)
      }
      // 帯ごとにも見出し帯を落とす。1枚の紙に「正」と「控」が縦に並ぶ帳票では、
      // 2つめの帯が自分の宛名・住所・表題を持っている（紙ぜんぶで1回だけ削っても残る）
      const inBand = tableBodyTokens(raw2, rowTol)
        .map(t => ({ text: t.text, x: t.x - band.origin, y: t.y, w: t.w, h: t.h }))
      if (!inBand.length) continue
      const left  = Math.min(...inBand.map(c => c.x))
      const right = Math.max(...inBand.map(c => c.x + c.w))
      secWidth = Math.max(secWidth, right - left)
      // 見出しから足す列はページごとに値が変わるので、行がどのページ由来かを持って回る
      for (const cells of rowsOf(inBand, rowTol)) all.push({ cells, page: pi })
    }
  }
  return { all, secWidth }
}

/**
 * 「この列をここで分ける」と言われたときの切りどころ。
 *
 * その列に入っている文字の区間をつないで、**いちばん広く空いているところ**を返す。
 * 位置を人に指定させるより、紙の上の空白に合わせたほうが速くて外れない。
 * 分けられる空白が無ければ null（画面はボタンを出さない）。
 */
export function suggestEdge(
  pages: readonly PdfPage[] | null | undefined,
  opts: LayoutOpts & { rowFactor?: number, edges?: readonly number[] } = {},
  colIndex = 0,
): number | null {
  const { rowFactor = ROW_FACTOR, edges = [] } = opts
  const { all } = collectCells(pages, normLayout(opts), rowFactor)
  const inCol: GridCell[] = []
  for (const { cells } of all) {
    for (const c of cells) if (columnAtEdges(edges, c) === colIndex) inCol.push(c)
  }
  if (inCol.length < 2) return null
  inCol.sort((a, b) => a.left - b.left)
  let cur = inCol[0]!.right, bestGap = 0, bestAt: number | null = null   // 2つ以上ある
  for (const c of inCol.slice(1)) {
    if (c.left > cur) {
      const gap = c.left - cur
      if (gap > bestGap) { bestGap = gap; bestAt = (cur + c.left) / 2 }
    }
    cur = Math.max(cur, c.right)
  }
  return bestGap >= COL_GAP ? bestAt : null
}

/** PDF のページを1回で表にする（画面は段ごとに組むので使わない。テストが組み方をまとめて見る入口） */
export function pdfPagesToRows(pages: readonly PdfPage[] | null | undefined, opts?: TableOpts): string[][] {
  return pdfPagesToTable(pages, opts).rows
}

/**
 * PDFの全ページを1枚の表にする。**組み上がった表と、その作り方**を返す。
 *
 * 作り方（`sections` / `rowFactor` / `edges`）はすべて数値なので、画面で直した結果を
 * そのままレシピに保存できる。専用の解析を持たない見知らぬ帳票では、一度で正しく
 * 組み上がる前提を置かない ── 人が画面で直し、その直し方が次回に効くことを前提にする。
 *
 * pages = `parsePdfFile` が返すページ
 * opts:
 *   layout    = 紙の割り方（横×縦）。人が答えた枚数から `planLayout` が決める
 *   sections  = 横の段の数（`layout` の無い古いレシピ向け。横だけを意味する）
 *   rowFactor = 行としてまとめる高さ（文字の高さに対する倍率）
 *   edges     = 列の境界（段の原点からの相対x）。人が直したときだけ入る
 *   heads     = 見出し帯から足す列の**位置**（値ではなく位置を覚える）
 */
export function pdfPagesToTable(pages: readonly PdfPage[] | null | undefined, opts: TableOpts = {}): GridTable {
  const { rowFactor = ROW_FACTOR, edges = null } = opts
  const layout = normLayout(opts)
  const heads: readonly GridHead[] = Array.isArray(opts.heads) ? opts.heads : []
  const { all, secWidth } = collectCells(pages, layout, rowFactor)

  // 見出しから足す列は、紙の列をぜんぶ決めたあとで右端に足す。
  // ページごとに値が違うので、行ごとに由来のページを見て入れる。
  const headVals = heads.length ? headValuesOf(pages, heads, rowFactor) : []
  const withHeads = (rows: string[][], rowPages: readonly number[]): string[][] => {
    if (!heads.length) return rows
    const blank = heads.map(() => '')
    return rows.map((r, i) => [...r, ...(headVals[rowPages[i]!] ?? blank)])   // 行とページは同じ数
  }
  const made = (rows: string[][], rowPages: readonly number[], eg: readonly number[]): GridTable => ({
    rows: withHeads(rows, rowPages), edges: eg,
    rowFactor, sections: layout.cols, layout, heads: heads.map(h => ({ ...h })),
  })
  const empty = made([], [], edges ?? [])
  if (!all.length) return empty

  // 人が境界を直していればそれが正。直していなければ自動で列を決める
  if (Array.isArray(edges) && edges.length) {
    // 空の列も残す ── 人が引いた線を黙って消すと、直した手応えと画面が食い違う
    const { rows, pages: rowPages } = _fill(all, edges.length + 1, cells => cells.map(c => columnAtEdges(edges, c)))
    return made(rows, rowPages, [...edges])
  }

  const dense = all.filter(r => r.cells.length >= DENSE_CELLS).map(r => r.cells)
  const byOrdinal = ordinalColumns(dense)
  const cols = byOrdinal ? byOrdinal.cols : geometricColumns(all.flatMap(r => r.cells), secWidth)
  if (!cols.length) return empty

  /**
   * セルは**紙の上の位置**で列へ入れる。左から順に詰めない。
   *
   * 順に詰めると、セルの数が多数派とずれた行だけが横にずれる ── 品目名に空白があって
   * 2つに割れた行、値の欠けた行がそれで、**その行だけ1列分ずれる**形で出てくる。
   * しかも他の行は正しいので、先頭を見ただけでは気づけない。何ページもある紙では
   * 最後まで分からない。位置で入れれば、どの行も紙に刷られているところへ入り、
   * 欠けたところは空のまま残る。
   *
   * 列の位置そのものは `ordinalColumns`（そろっている行の何番目か＋中央値）で決めるので、
   * 左寄せの見出しと右寄せの数字は同じ列に入る。位置で入れることと両立する。
   */
  const posEdges = edgesOfColumns(cols)

  /**
   * **見出しの行だけは並び順で入れる。**
   *
   * 帳票の見出しは左寄せ、数量・単価は右寄せで刷られる。`数量` の見出しは自分の列の
   * ずっと左に来るので、位置で入れると `単価` と同じマスに落ち、右の列が全行空になる。
   * 見出しはセルの数がそろっているので、何番目かで入れれば必ず正しい列に入る。
   *
   * 見出しは**数字を1つも持たない最初の行**とその同じ並びの行（段組みの再掲）。
   * 「数字の無い行はぜんぶ見出し」にはしない ── 数字が隣へ押し出された壊れた行まで
   * 並び順で入れてしまい、直したかったずれがそのまま残る。
   */
  const first = all.find(({ cells }) => cells.length && !cells.some(c => isNumberish(c.text)))
  const headerKey = first ? first.cells.map(c => c.text).join(ROW_KEY) : null
  const { rows: out, pages: outPages } = _fill(all, cols.length, cells => {
    const isHeaderRow = headerKey !== null && cells.length === cols.length &&
      cells.map(c => c.text).join(ROW_KEY) === headerKey
    return isHeaderRow ? cells.map((_, i) => i) : cells.map(c => columnAtEdges(posEdges, c))
  })

  // 空の列を落とし、残った列から境界を作る（この境界が画面での直しの出発点になる）
  const keep: number[] = []
  for (let i = 0; i < cols.length; i++) if (out.some(r => r[i] !== '')) keep.push(i)
  // keep の番号はどれも列の中（行は列の数で作ってある）
  const rows = keep.length === cols.length ? out : out.map(r => keep.map(i => r[i]!))
  return made(rows, outPages, edgesOfColumns(keep.map(i => cols[i]!)))
}

/**
 * 行ごとにセルを列へ入れる（at はセルごとの列の番号・width の中）。空の行は落とす。
 * 同じ列に入ったセルはつなぐ
 */
function _fill(all: readonly PageRow[], width: number, at: (cells: readonly GridCell[]) => number[]): { rows: string[][], pages: number[] } {
  const rows: string[][] = [], pages: number[] = []
  for (const { cells, page } of all) {
    const row = new Array<string>(width).fill('')
    const ks = at(cells)
    cells.forEach((c, i) => {
      const k = ks[i]!   // ks はセルと同じ数
      row[k] = joinCell(row[k] ?? '', c.text)
    })
    if (row.some(v => v !== '')) { rows.push(row); pages.push(page) }
  }
  return { rows, pages }
}

/** 0 でない数のうち、いちばん多く出る数（同じ回数なら大きい方）。無ければ 0 */
function _modalCount(ns: readonly number[]): number {
  const count = new Map<number, number>()
  for (const n of ns) if (n) count.set(n, (count.get(n) ?? 0) + 1)
  let modal = 0, modalN = 0
  for (const [n, k] of count) if (k > modalN || (k === modalN && n > modal)) { modal = n; modalN = k }
  return modal
}

/**
 * そろっていない行（＝ずれている可能性が高い行）の番号。
 *
 * **ずれは目で探させない。** 1000行の表を上から見て「この行だけ1列ずれている」を
 * 見つけるのは人の仕事ではない。しかも先頭だけ見て安心すると、後ろのページで
 * ずれていても気づけない。
 *
 * 見ているのは2つ。
 *   ① 値の入っているセルの数が多数派と違う
 *      品目名に空白があって2つに割れた行（1つ多い）、値の欠けた行（1つ少ない）。
 *      これが「1行だけ1列分ずれる」の正体。見出しの行は多数派と同じ数なので出ない。
 *   ② いつも数字が入っている列に、数字でない値が入っている
 *      ①をすり抜けるずれ（多い側と少ない側が同じ行で起きたとき）を拾う。
 *
 * 見出しの行だけは対象外にする（当てると見出しがぜんぶ「あやしい」になり、印が
 * 意味を失う）。見出しは**数字を1つも持たない最初の行**とその同じ並びの行 ── 段組みの
 * 紙では同じ見出しが何度も出るため。「数字を持たない行はぜんぶ見出し」にはしない。
 * 数字がまるごと隣へ押し出された行こそが、いちばん見つけたいずれだから。
 *
 * ignoreRight = 右端から見ない列の数（見出しから足した列）。返すのは行番号（0始まり）
 */
export function oddRowIndexes(rows: readonly (readonly unknown[])[] | null | undefined, { ignoreRight = 0 }: { ignoreRight?: number } = {}): number[] {
  const list = rows ?? []
  if (list.length < 3) return []
  const width = Math.max(0, list.reduce((n, r) => Math.max(n, r.length), 0) - ignoreRight)
  if (width < 2) return []

  const body = list.map(r => r.slice(0, width))
  const filledOf = (r: readonly unknown[]): number => r.filter(v => v !== '' && v != null).length

  // 値の入っているセルの数の多数派。見出しの行も同じ数なので一緒に数えてよい
  const modal = _modalCount(body.map(filledOf))

  // いつも数字の列。そろっている行のうち、数字を持つ行（＝データの行）だけで見る
  const dataRows = body.filter(r => filledOf(r) === modal && r.some(isNumberish))
  const numericCol: boolean[] = []
  for (let c = 0; c < width; c++) {
    let filled = 0, num = 0
    for (const r of dataRows) {
      if (r[c] === '' || r[c] == null) continue
      filled++
      if (isNumberish(r[c])) num++
    }
    numericCol.push(filled >= 3 && num / filled >= 0.8)
  }

  // 見出しの行。数字を1つも持たない最初の行と、それと同じ並びの行（段組みの再掲）
  const KEY = ROW_KEY
  let headerKey: string | null = null
  for (const r of body) {
    if (filledOf(r) > 0 && !r.some(isNumberish)) { headerKey = r.join(KEY); break }
  }

  const out: number[] = []
  body.forEach((r, i) => {
    const n = filledOf(r)
    if (!n) return
    if (headerKey !== null && r.join(KEY) === headerKey) return
    if (modal > 0 && n !== modal) { out.push(i); return }   // 多数派がある（値の入った行がある）とき
    if (r.some((v, c) => numericCol[c] && v !== '' && v != null && !isNumberish(v))) out.push(i)
  })
  return out
}

/** 組み直した表をCSVテキストにする。以降は CSV・Excel とまったく同じ経路を通る。 */
export function rowsToCsv(rows: readonly (readonly unknown[])[] | null | undefined): string {
  return (rows ?? []).map(r => toCSVRow(r)).join('\r\n')
}

