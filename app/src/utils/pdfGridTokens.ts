// PDF を表に均す（pdfGrid）の土台: 読み方向へそろえたトークン、品目名の見出し、行のまとめ方、見出し帯。
// 紙の割り方は pdfGridLayout.ts、列と表は pdfGrid.ts（REF-001 で pdfGrid.js から分けた）
import { toReadingCoords } from './pdfTableParser.js'
import { normText } from './importText.js'

/** `parsePdfFile` が返すページの文字トークン（PDF の座標。幅・高さは無いことがある） */
export interface PdfRawToken { text?: unknown, x: number, y: number, w?: number, h?: number }
/** `parsePdfFile` が返すページ */
export interface PdfPage { tokens?: readonly PdfRawToken[] | null, rotate?: number | null }
/** 読み方向へそろえたトークン（y は上へ向かって増える） */
export interface GridToken { text: string, x: number, y: number, w: number, h: number }
/** 行の中のセル（左端・右端） */
export interface GridCell { text: string, left: number, right: number }

export const COL_GAP     = 3     // これ未満しか空いていない隣どうしは同じセル
export const SEC_SLACK   = 6     // 段の境界の許容差
export const WIDE_RATIO  = 0.4   // 段の幅のこれ以上を占めるセル（表題・注記）は列決めに使わない
export const DENSE_CELLS = 3     // 「表の行」とみなす最小セル数
export const MODAL_MIN   = 0.4   // 同じセル数の行がこれ以上を占めたら、番号で列にする
                          // （折り返した品目名の行は文字数が1つ多いので、過半数は求めない）
const CHAR_W      = 6     // 幅の無いトークンの見積り（テストや古い呼び出し向け）
export const CHAR_H      = 10    // 高さの無いトークンの見積り
export const ROW_FACTOR  = 0.5   // 行の高さ＝文字の高さ×これ。人が画面で上げ下げできる（レシピに残る）
const ROW_MIN     = 2

const NAME_HEADER_RE = /^(品目名|商品名|品名|名称)$/
const NUMERIC_RE = /^[-+]?[\d,]+(\.\d+)?$/
export const isNumberish = (v: unknown): boolean => NUMERIC_RE.test(String(v ?? '').trim()) && /\d/.test(String(v))
/** 行の同一性を見るための連結記号（本文に出ない文字） */
export const ROW_KEY = String.fromCharCode(1)

/**
 * 字間をベタ空けで組んだ文字列を戻す。
 *
 * 帳票の見出しや品目名は「カ ラ ー テ レ ビ」「東 京 都 港 区」のように、
 * **1文字ずつ離して**組まれていることがある（組版の字送りで、文字と文字のあいだに
 * 空白が入っているわけではない）。そのまま扱うと、品目名が「電 気 掃 除 機」になって
 * 辞書にも品目リストにも一致しない。
 *
 * 落とすのは**すべての区切りが1文字ずつのとき**だけ。「2003 年 12 月 21 日」のように
 * 2文字以上の塊があるものは触らない ── そこで詰めると、本当に離れている語
 * （`商品コード 商品名`）まで1語にしてしまう。
 */
function unspace(text: string): string {
  if (!text.includes(' ')) return text
  const parts = text.split(' ').filter(p => p !== '')
  if (parts.length < 2 || parts.some(p => [...p].length !== 1)) return text
  return parts.join('')
}

/**
 * ページのトークンを読み方向へそろえる（rotate=90 の帳票をここで吸収する）。
 *
 * ついでに**同じ位置に重なっている同じ文字**を1つにする。太字を「2回刷る」で作っている
 * 帳票があり（`売 売 上 上 伝 伝 票 票`）、そのままでは品目名や見出しが倍になる。
 */
export function readingTokens(page: PdfPage | null | undefined): GridToken[] {
  const rotate = page?.rotate ?? 0
  const out: GridToken[] = []
  const seen = new Set<string>()
  for (const t of page?.tokens ?? []) {
    const text = unspace(String(t?.text ?? '').trim())
    if (!text) continue
    const c = toReadingCoords(t.x, t.y, rotate)
    const key = `${text}@${Math.round(c.x)},${Math.round(c.y)}`
    if (seen.has(key)) continue
    seen.add(key)
    // Number.isFinite は数のときだけ真なので、typeof を足しても同じ
    const w = typeof t.w === 'number' && Number.isFinite(t.w) && t.w > 0 ? t.w : text.length * CHAR_W
    const h = typeof t.h === 'number' && Number.isFinite(t.h) && t.h > 0 ? t.h : CHAR_H
    out.push({ text, x: c.x, y: c.y, w, h })
  }
  return out
}

/**
 * 同じマスに入った文字をつなぐ。
 *
 * **1文字だけのトークンは空白を挟まずにつなぐ。** 字送りで1文字ずつ別のトークンに
 * なっている見出し（`商`｜`品`｜`名`）が、そのままでは `商 品 名` になり、
 * 「品目名の見出し」として認識できない ── 段組みの判定も見出し帯の切り離しも
 * ここに乗っているので、1か所の空白が取込ぜんぶに響く。
 * 2文字以上のトークン（折り返した品目名の続き `２００ｍｌ`）は空白で区切る。
 */
export function joinCell(prev: string, text: string): string {
  if (!prev) return text
  return [...text].length === 1 ? prev + text : `${prev} ${text}`
}

/**
 * 品目名の見出し。格子の基準になる（これが並んでいる数＝枚数）。
 *
 * **1文字ずつ離れて組まれた見出しも拾う。** 帳票の見出しは字送りで
 * `商`｜`品`｜`名` と別のトークンになっていることがあり、1トークンずつ見ていると
 * 「品目名の見出しが無い紙」に見える。そうなると段組みも見出し帯も判定できず、
 * 宛名や住所まで表の行として混ざる（実物の納品書がこれだった）。
 *
 * 字送りの隙間は一定ではない（同じ行で 15pt と 38pt が混ざる）ので、隙間の幅では
 * 決められない。**同じ行の並びをつないで見出しの語になるか**で見る。
 * 位置は先頭の文字の x ── そこが品目名の列の左端。
 */
export function anchorTokens(tokens: readonly GridToken[]): GridToken[] {
  const hit = (t: GridToken): boolean => NAME_HEADER_RE.test(normText(t.text))
  const out = tokens.filter(hit)

  // 行ごとに、隣り合う1文字のトークンをつないで見出しになるか試す。
  // 行にまとめる幅は紙ぜんぶの文字の高さから取る ── トークンごとの高さで割ると、
  // 大きな表題（h=24）と表の見出し（h=14）が同じ行に落ちて並び順が混ざる
  const singles = tokens.filter(t => [...t.text].length === 1)
  const tol = rowTolOf(tokens, ROW_FACTOR)
  const lines: { y: number, items: GridToken[] }[] = []
  let cur: { y: number, items: GridToken[] } | null = null
  for (const t of [...singles].sort((a, b) => b.y - a.y)) {
    if (!cur || Math.abs(cur.y - t.y) > tol) { cur = { y: t.y, items: [] }; lines.push(cur) }
    cur.items.push(t)
  }
  for (const { items: line } of lines) {
    line.sort((a, b) => a.x - b.x)
    for (let i = 0; i < line.length; i++) {
      let joined = ''
      for (let n = 0; n < 4 && i + n < line.length; n++) {
        // i + n < line.length なので、どの添字も行の中にある
        joined += line[i + n]!.text
        if (n === 0) continue
        if (NAME_HEADER_RE.test(normText(joined))) {
          const first = line[i]!, last = line[i + n]!
          out.push({ text: joined, x: first.x, y: first.y, w: last.x + last.w - first.x, h: first.h })
          i += n
          n = 4
        }
      }
    }
  }
  return out
}

/** 近い値をまとめて昇順に返す（同じ位置の見出しを1つに数える） */
export function distinct(values: readonly number[], tol: number): number[] {
  const out: number[] = []
  for (const v of [...values].sort((a, b) => a - b)) {
    if (!out.length || v - out[out.length - 1]! > tol) out.push(v)
  }
  return out
}

/**
 * y でクラスタリングして行を作る（上→下・行内は左→右）。
 *
 * ここで「近い文字どうしをセルにまとめる」ことはしない。隙間の大きさで決めてしまうと、
 * 列の詰まった帳票では**隣の列の見出しまで1つのセルになる**（`商品ｺｰﾄﾞ 商品名`）。
 * 折り返した品目名を1つに戻すのは、列が決まったあと（同じ列に入った文字を合流させる）。
 */
export function rowsOf(tokens: readonly GridToken[], rowTol: number): GridCell[][] {
  const sorted = [...tokens].sort((a, b) => b.y - a.y || a.x - b.x)
  const lines: { y: number, cells: GridCell[] }[] = []
  let cur: { y: number, cells: GridCell[] } | null = null
  for (const t of sorted) {
    if (!cur || Math.abs(cur.y - t.y) > rowTol) { cur = { y: t.y, cells: [] }; lines.push(cur) }
    cur.cells.push({ text: t.text, left: t.x, right: t.x + t.w })
  }
  for (const l of lines) l.cells.sort((a, b) => a.left - b.left)
  return lines.map(l => l.cells)
}

/**
 * 行としてまとめる y の許容差を、**その紙の文字の高さ**から決める。
 *
 * 固定値（4px）だと紙ごとに外れる。行間の広い帳票では1行が2行に割れて品目名と
 * 数量が別の行になり、詰まった紙では2行がくっつく。どちらも「表がめちゃくちゃ」に
 * 見える正体で、直すつまみはこの1つ。人が画面で上げ下げした値（factor）はレシピに残す。
 */
export function rowTolOf(tokens: readonly GridToken[], factor: number): number {
  const hs = tokens.map(t => t.h).filter(h => h > 0).sort((a, b) => a - b)
  const median = hs[Math.floor(hs.length / 2)] ?? CHAR_H   // 空なら CHAR_H（添字は長さ未満）
  return Math.max(ROW_MIN, median * (factor > 0 ? factor : ROW_FACTOR))
}

/**
 * 「表の1行目」の y。ここより上が**見出し帯**。
 *
 * 品目名の見出しがあればそこ。無ければ、上から見てセルが揃っている最初の行。
 */
function topTableY(tokens: readonly GridToken[], rowTol: number): number | null {
  const anchors = anchorTokens(tokens)
  if (anchors.length) return Math.max(...anchors.map(t => t.y))
  let cur: { y: number, n: number } | null = null
  for (const t of [...tokens].sort((a, b) => b.y - a.y)) {
    if (!cur || Math.abs(cur.y - t.y) > rowTol) cur = { y: t.y, n: 0 }
    cur.n++
    if (cur.n >= DENSE_CELLS) return cur.y
  }
  return null
}

/**
 * 見出し帯の語（上から下・左から右）。
 *
 * 帳票には「○○店　○月　冷凍」のように、**そのページの品目ぜんぶに効く情報が
 * 1ヵ所だけ**書かれていることがある。品目の行には無いので、表にしただけでは
 * 落ちてしまう。ここを拾って列に変えれば、以降はCSVとまったく同じに扱える。
 */
export function headTokensOf(tokens: readonly GridToken[], rowTol: number): GridToken[] {
  const topY = topTableY(tokens, rowTol)
  if (topY === null) return []
  return tokens.filter(t => t.y > topY + rowTol).sort((a, b) => b.y - a.y || a.x - b.x)
}

/**
 * 表として読む範囲のトークン。**見出し帯は落とす。**
 *
 * 「○○店　4月　冷凍」は表の行ではないのに、座標だけで組むと1行として混ざる
 * （列の数も合わないので、そこだけ列がずれて見える）。見出し帯は `pageHeads` から
 * 別に取れるので、表からは外す。
 *
 * 落とすのは**品目名の見出しが見つかったときだけ**。それが無い紙で当てずっぽうに
 * 切ると、本物の行が消える（消えたことには誰も気づけない）。
 */
export function tableBodyTokens(tokens: readonly GridToken[], rowTol: number): readonly GridToken[] {
  if (!anchorTokens(tokens).length) return tokens
  const topY = topTableY(tokens, rowTol)
  if (topY === null) return tokens
  return tokens.filter(t => t.y <= topY + rowTol)
}
