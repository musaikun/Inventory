// PDF を表に均す（pdfGrid）: 1枚の紙に並ぶ表の割り方（横の段 × 縦の積み）を紙に訊く。
// 土台のトークン・見出し・行は pdfGridTokens.ts（REF-001 で pdfGrid.js から分けた）
import {
  COL_GAP, SEC_SLACK, CHAR_H, ROW_FACTOR, readingTokens, anchorTokens, distinct, rowTolOf, tableBodyTokens,
} from './pdfGridTokens.js'
import type { GridToken, PdfPage } from './pdfGridTokens.js'

/** 軸に沿った占有区間 */
interface Span { lo: number, hi: number }
/** 紙の割り方（横の段の数 × 縦の積みの数） */
export interface GridLayout { cols: number, rows: number }
/** 割り方の候補と、その採点 */
export interface LayoutCandidate extends GridLayout { fit: number, worst: number, clear: number }
/** 帯（1枚の表の範囲）と、その x の原点 */
export interface GridBand { xMin: number, xMax: number, yMin: number, yMax: number, origin: number }
/** 呼ぶ側が持っている割り方（古いレシピは sections だけ） */
export interface LayoutOpts { sections?: number | null, layout?: { cols?: number | null, rows?: number | null } | null }


/**
 * 紙を「格子」に割る（横の段 × 縦の積み）。
 *
 * 段組み（同じ形の表が1枚の紙に横に並ぶ帳票）だけでなく、**縦に積まれた表**も
 * 帯として明示的に割る。縦は割らなくても行が上から下へ続くので表にはなるが、
 * 帯にすると2つ得がある ── 帯ごとに x の原点を持てるので**下の表が横にずれている紙でも
 * 列が揃い**、帯ごとに見出しの再掲を扱えるようになる。
 *
 * 人に訊くのは**枚数だけ**。それを横×縦のどう割るかは紙に訊く（`planLayout`）。
 * 縦か横かを人に選ばせると、3枚が縦並びの紙・4枚が2×2の紙で必ず迷う。
 */

/** 1枚の紙に並ぶ表の上限。実物で9枚（3×3）まで見ている */
export const GRID_MAX = 9

/**
 * 軸に沿った占有区間（重なりを潰して昇順）。切れ目を探す土台。
 *
 * 横は**文字の幅**で測る（字を割ってはいけない）。縦は**baseline だけ**で測る ──
 * 行は `rowsOf` が baseline を束ねて決めるので、字の高さぶんを占有とみなすと、
 * 行のすぐ上を切る正しい切れ目が「字の上を切っている」ことになってしまう。
 */
function spansOf(tokens: readonly GridToken[], axis: 'x' | 'y'): Span[] {
  const raw = tokens
    .map(t => (axis === 'x' ? { lo: t.x, hi: t.x + t.w } : { lo: t.y, hi: t.y }))
    .sort((a, b) => a.lo - b.lo)
  const out: Span[] = []
  for (const s of raw) {
    const last = out[out.length - 1]
    if (last && s.lo <= last.hi) last.hi = Math.max(last.hi, s.hi)
    else out.push({ ...s })
  }
  return out
}

/**
 * `at` の近くの空白へ切れ目を寄せる。
 *
 * 等分した位置でそのまま切ると文字を貫く。紙の上で本当に何も刷られていない帯へ
 * 寄せれば、右（下）の表の行が左（上）の表に混ざらない。横も縦も同じ理屈なので1つで済ます。
 */
function snapToGap(spans: readonly Span[], at: number, reach: number): number {
  let bestAt: number | null = null, bestGap = 0
  for (let i = 0; i + 1 < spans.length; i++) {
    // i + 1 < spans.length なので、どちらも区間の中
    const a = spans[i]!, b = spans[i + 1]!
    const gap = b.lo - a.hi
    if (gap < SEC_SLACK) continue
    const mid = (a.hi + b.lo) / 2
    if (Math.abs(mid - at) > reach) continue
    if (gap > bestGap) { bestGap = gap; bestAt = mid }
  }
  return bestAt ?? at
}

/** 軸を n 等分して、それぞれの切れ目を空白へ寄せる（昇順の n-1 本） */
function axisCuts(tokens: readonly GridToken[], axis: 'x' | 'y', n: number): number[] {
  if (n <= 1) return []
  const spans = spansOf(tokens, axis)
  if (spans.length < 2) return []
  const min = spans[0]!.lo, max = spans[spans.length - 1]!.hi   // 区間は2つ以上
  const pitch = (max - min) / n
  const cuts: number[] = []
  for (let i = 1; i < n; i++) cuts.push(snapToGap(spans, min + pitch * i, pitch * 0.45))
  return cuts
}

/**
 * 段の切れ目（表と表のあいだの空白）を、見出しの少し左から探す。
 *
 * 「品目名の見出しから左へ一定距離」で切ると、段の左端の列（行番号など）の位置が
 * 段ごとに少しずれている紙で、**右の表の行番号が左の表の行に混ざる**。
 * 紙の上で本当に何も刷られていない帯を切れ目にすれば、その取り違えが起きない。
 */
function gutterBefore(tokens: readonly GridToken[], anchor: number, pitch: number, lead: number): number {
  const winL = anchor - pitch * 0.45
  const inWin = tokens.filter(t => t.x + t.w > winL && t.x < anchor).sort((a, b) => a.x - b.x)
  const first = inWin[0]
  if (!first) return anchor - lead - SEC_SLACK
  let cur = first.x + first.w, bestGap = 0, bestAt: number | null = null
  for (const t of inWin.slice(1)) {
    if (t.x > cur) {
      const gap = t.x - cur
      if (gap > bestGap) { bestGap = gap; bestAt = (cur + t.x) / 2 }
    }
    cur = Math.max(cur, t.x + t.w)
  }
  if (bestAt !== null && bestGap >= SEC_SLACK) return bestAt
  return anchor - lead - SEC_SLACK    // 空白が見つからない紙は、見出しからの距離で切る
}

/**
 * 縦の切れ目を、見出しのすぐ上の空白から探す（`gutterBefore` の縦版）。
 *
 * 下の表の見出しより上は上の表なので、見出しの行と、その上の行のあいだで切る。
 * y は上へ向かって増える（`toReadingCoords` で読み方向へそろえた座標）。
 */
function gutterAbove(tokens: readonly GridToken[], anchor: number, pitch: number): number {
  const winT = anchor + pitch * 0.45
  const inWin = tokens.filter(t => t.y + t.h > anchor && t.y < winT).sort((a, b) => a.y - b.y)
  let cur = anchor, bestGap = 0, bestAt: number | null = null
  for (const t of inWin) {
    if (t.y > cur) {
      const gap = t.y - cur
      if (gap > bestGap) { bestGap = gap; bestAt = (cur + t.y) / 2 }
    }
    cur = Math.max(cur, t.y + t.h)
  }
  if (bestAt !== null && bestGap >= SEC_SLACK) return bestAt
  return anchor + SEC_SLACK
}

/**
 * 横 `cols` × 縦 `rows` に割るときの切れ目。
 *
 * 見出しの数が枚数と合っていればその手前の空白で切り（いちばん外れない）、
 * 合わなければ等分から空白へ寄せる。**採点も実際の割りも同じここを通す**ので、
 * 「良いと採点した割り方」と「実際に割った結果」が食い違わない。
 */
function cutsOf(tokens: readonly GridToken[], cols: number, rows: number): { xCuts: number[], yCuts: number[], anchors: GridToken[] } {
  const anchors = anchorTokens(tokens)
  const ax = distinct(anchors.map(t => t.x), COL_GAP * 4)
  const ay = distinct(anchors.map(t => t.y), CHAR_H)

  let xCuts: number[]
  if (cols > 1 && ax.length === cols) {
    const minX = Math.min(...tokens.map(t => t.x))
    const lead = ax[0]! - minX          // 表の左端から品目名の列までの距離（ax は cols（2以上）個）
    xCuts = ax.slice(1).map((s, i) => gutterBefore(tokens, s, s - ax[i]!, lead))
  } else {
    xCuts = axisCuts(tokens, 'x', cols)
  }

  let yCuts: number[]
  if (rows > 1 && ay.length === rows) {
    // ay は昇順（下→上）。切れ目は、下の表の見出しのすぐ上（i + 1 は ay の中）
    yCuts = ay.slice(0, -1).map((s, i) => gutterAbove(tokens, s, ay[i + 1]! - s))
  } else {
    yCuts = axisCuts(tokens, 'y', rows)
  }
  return { xCuts, yCuts, anchors }
}

/** 切れ目の並びを区間の並びにする（昇順・両端は無限） */
function rangesFromCuts(cuts: readonly number[]): Span[] {
  const out: Span[] = []
  let lo = -Infinity
  for (const c of cuts) { out.push({ lo, hi: c }); lo = c }
  out.push({ lo, hi: Infinity })
  return out
}

/**
 * 帯の並びと、帯ごとの x の原点。
 *
 * 並びは **左の段を下まで使ってから次の段へ**（新聞の段組みと同じ）。
 * 行の順番がそのまま品目の並び順になるので、ここを変えると棚卸カードの並びが崩れる。
 *
 * 原点は「1つ目の帯の取り方は今までと同じ、残りの帯は自分の見出しが1つ目と同じ相対位置に
 * 来るようにずらす」。こうすると保存済みレシピの `edges` の座標系が変わらないまま、
 * 下の表が横にずれている紙でも列が揃う。
 */
export function bandsOf(tokens: readonly GridToken[], cols: number, rows: number): GridBand[] {
  if (cols <= 1 && rows <= 1) {
    return [{ xMin: -Infinity, xMax: Infinity, yMin: -Infinity, yMax: Infinity, origin: 0 }]
  }
  const { xCuts, yCuts, anchors } = cutsOf(tokens, cols, rows)
  const xs = rangesFromCuts(xCuts)
  const ys = rangesFromCuts(yCuts).reverse()      // 上から下へ
  const minX = tokens.length ? Math.min(...tokens.map(t => t.x)) : 0

  const out: GridBand[] = []
  for (const xr of xs) {
    const colAnchors = anchors.filter(t => t.x >= xr.lo && t.x < xr.hi)
    const anchorIn = (yr: Span): number | null => {
      const own = colAnchors.filter(t => t.y >= yr.lo && t.y < yr.hi)
      return own.length ? Math.min(...own.map(t => t.x)) : null
    }
    // 段の基準は、その段のいちばん上の帯の見出し
    let ref: number | null = null
    for (const yr of ys) { ref = anchorIn(yr); if (ref !== null) break }
    const colOrigin = cols > 1
      ? (ref ?? (Number.isFinite(xr.lo) ? xr.lo : minX))
      : 0
    for (const yr of ys) {
      const own = anchorIn(yr)
      out.push({
        xMin: xr.lo, xMax: xr.hi, yMin: yr.lo, yMax: yr.hi,
        origin: colOrigin + (own !== null && ref !== null ? own - ref : 0),
      })
    }
  }
  return out
}

/**
 * 切れ目が乗っている空白の広さ。**広い空白に乗っているほど、そこが表の切れ目**。
 *
 * 「いちばん近い文字までの距離」では測れない。正しい切れ目でも、見出しのすぐ手前に
 * 寄せてあれば近い文字はすぐ隣にある。乗っている空白の帯そのものの広さで見る。
 *
 * 字の上を切っているとき、帯が空になる位置（内容の外）のときは 0。
 */
function cutGap(spans: readonly Span[], cut: number): number {
  const first = spans[0], last = spans[spans.length - 1]
  if (!first || !last) return 0
  if (cut <= first.lo || cut >= last.hi) return 0
  let prev = first.hi
  for (const sp of spans.slice(1)) {
    if (cut < sp.lo) return cut > prev ? sp.lo - prev : 0
    prev = sp.hi
  }
  return 0
}

/**
 * 割り方を見るためのページのトークン。
 *
 * **品目名の見出しがある最初のページ**を使う。1ページ目が送付状や表紙で、表は
 * 2ページ目から始まる帳票が実在する（FAX送付状＋売上伝票）。1ページ目だけを見ると
 * 「見出しの無い紙」と判断して、段組みも見出し帯も分からなくなる。
 * どのページにも見出しが無ければ、最初の文字のあるページ。
 */
function firstPageTokens(pages: readonly PdfPage[] | null | undefined): GridToken[] {
  let fallback: GridToken[] | null = null
  for (const p of pages ?? []) {
    const tokens = readingTokens(p)
    if (!tokens.length) continue
    if (anchorTokens(tokens).length) return tokens
    if (!fallback) fallback = tokens
  }
  return fallback ?? []
}

/**
 * 「N枚」を横×縦にどう割るのが自然か、**紙に訊く**。
 *
 * N の約数の組み合わせ（4枚なら 4×1 / 2×2 / 1×4）を全部試し、切れ目が
 * **文字を貫かない**・**空白に余裕がある**ものを上にする。人が答えるのは枚数だけで、
 * 縦か横かは紙が決める ── 縦横を人に選ばせると、3枚が縦並びの紙で必ず迷う。
 *
 * 自動が外したときは画面で候補を切り替えられるように、順番をつけた一覧で返す。
 *
 */
export function planLayout(pages: readonly PdfPage[] | null | undefined, count: number): { best: GridLayout, candidates: LayoutCandidate[] } {
  const n = Math.max(1, Math.min(GRID_MAX, Math.round(count) || 1))
  const raw = firstPageTokens(pages)
  // 見出し帯は紙いっぱいに広がるので、入れたままだと切れ目の見え方を狂わせる
  const tokens = raw.length ? tableBodyTokens(raw, rowTolOf(raw, ROW_FACTOR)) : raw
  const anchors = anchorTokens(tokens)
  const ax = distinct(anchors.map(t => t.x), COL_GAP * 4).length
  const ay = distinct(anchors.map(t => t.y), CHAR_H).length
  const spansX = spansOf(tokens, 'x')
  const spansY = spansOf(tokens, 'y')

  const candidates: LayoutCandidate[] = []
  for (let cols = 1; cols <= n; cols++) {
    if (n % cols) continue
    const rows = n / cols
    const gaps: number[] = []
    if (tokens.length && (cols > 1 || rows > 1)) {
      const { xCuts, yCuts } = cutsOf(tokens, cols, rows)
      for (const c of xCuts) gaps.push(cutGap(spansX, c))
      for (const c of yCuts) gaps.push(cutGap(spansY, c))
    }
    candidates.push({
      cols, rows,
      // 品目名の見出しの並びと合っているか。これがいちばん強い手がかりで、
      // 空白の広さだけで決めると**列のあいだの空白を表の切れ目と見間違える**
      // （縦に積まれた紙が「横2枚」に化ける）。
      // 横を重く見るのは、**下に続く表は見出しを繰り返さないことがある**ため。
      // 「見出しが1つのyにしか無い」は縦1枚の証拠として弱いが、
      // 「見出しが2つのxに並んでいる」は横2枚の証拠として強い。
      fit:   (anchors.length ? (ax === cols ? 2 : 0) + (ay === rows ? 1 : 0) : 0),
      worst: gaps.length ? Math.min(...gaps) : Infinity,
      clear: gaps.length ? gaps.reduce((a, b) => a + b, 0) / gaps.length : Infinity,
    })
  }
  candidates.sort((a, b) => b.fit - a.fit || b.worst - a.worst || b.clear - a.clear)
  const top = candidates[0]
  return { best: { cols: top?.cols ?? 1, rows: top?.rows ?? 1 }, candidates }
}

/**
 * 紙から枚数と割り方を見当てる。**9枚を目で数えさせたら負け**なので、ここを当てにいく。
 *
 * 品目名の見出しが x にいくつ散っているかで横の数、y にいくつ散っているかで縦の数。
 * 見出しが無い紙は分からないので null（人が枚数を選ぶ）。
 *
 */
export function detectLayout(pages: readonly PdfPage[] | null | undefined): { cols: number, rows: number, count: number } | null {
  const tokens = firstPageTokens(pages)
  if (!tokens.length) return null
  const anchors = anchorTokens(tokens)
  if (!anchors.length) return null
  const cols = distinct(anchors.map(t => t.x), COL_GAP * 4).length
  const rows = distinct(anchors.map(t => t.y), CHAR_H).length
  const count = cols * rows
  if (count < 1 || count > GRID_MAX) return null
  return { cols, rows, count }
}

/** 呼び出し側が持っている値（古いレシピは `sections` だけ）を格子に正す */
export function normLayout({ sections, layout }: LayoutOpts = {}): GridLayout {
  const cols = Math.round(layout?.cols ?? sections ?? 1) || 1
  const rows = Math.round(layout?.rows ?? 1) || 1
  return {
    cols: Math.max(1, Math.min(GRID_MAX, cols)),
    rows: Math.max(1, Math.min(GRID_MAX, rows)),
  }
}
