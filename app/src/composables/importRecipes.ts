/**
 * 取込の「レシピ」＝一度決めた読み方に名前を付けて保存し、次に同じ形の
 * ファイルを開いたら問いを飛ばして同じように読む。
 *
 * 同じ帳票は毎月同じ形で来る。2回目以降に人が答えることは本来1つも無いはずで、
 * 答えさせているうちは仕組みが仕事をしていない。
 *
 * 既に `pdfProfiles.js` が同じ役目を持っていたが、指紋が**トークンのx座標**なので
 * PDFにしか効かなかった。CSV/Excel には座標が無く、レシピを作ることも当てることも
 * できない。ここでは指紋を**見出しの名前の集合**（見出しの無い表は列の形）に置き換え、
 * 全経路で同じ仕組みを使う。一致判定のしきい値は pdfProfiles と同じ Jaccard 0.6 に
 * そろえてある ── 経路で当たり方が変わると、説明のつかない差になるため。
 *
 * 保存するのは「読み方」だけ。品目の中身は覚えないので、来月の数字はそのまま新しい方が入る。
 */
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { normHeader } from '../utils/importText.js'

/** 指紋。PDF は x の集合、表は列の数・見出し・列の形 */
export interface RecipeFingerprint {
  kind: string
  x?: number[]
  cols?: number
  headerRow?: number
  head?: string[]
  shape?: string[]
}
/** 列の対応。表は列番号と見出しの名前、PDF は x */
export interface RecipeColumn { field: string, col?: number, head?: string, x?: number }

/** 保存する前の読み方（id と作った日は保存するときに付ける）。知らない項目も消さずに持ち回る */
export interface NewRecipe {
  id?: string
  name: string
  kind?: string
  createdAt?: string
  fp?: RecipeFingerprint
  columns?: RecipeColumn[]
  fromY?: number
  grid?: unknown      // 表の作り方（PdfGridSetup が決める。ここでは運ぶだけ）
  pdfFp?: unknown     // 表の作り方と組になる紙の指紋（読むのは matchPdfGridRecipe だけ）
  [key: string]: unknown
}

/** 保存した読み方（保存先は端末の中で、版が混ざる） */
export interface ImportRecipe extends NewRecipe { id: string }

const isObj = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v)
const isNum = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)
const strOr = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)
const nums = (v: unknown): number[] | undefined => (Array.isArray(v) ? v.filter(isNum) : undefined)
const strs = (v: unknown): string[] | undefined => (Array.isArray(v) ? v.map(x => String(x ?? '')) : undefined)

function toFingerprint(v: unknown): RecipeFingerprint | undefined {
  if (!isObj(v)) return undefined
  return {
    kind: strOr(v.kind) ?? '',   // 種類の無い指紋はどれにも当たらない（列の数などは見せるので残す）
    ...(v.x !== undefined ? { x: nums(v.x) ?? [] } : {}),
    ...(isNum(v.cols) ? { cols: v.cols } : {}),
    ...(isNum(v.headerRow) ? { headerRow: v.headerRow } : {}),
    ...(v.head !== undefined ? { head: strs(v.head) ?? [] } : {}),
    ...(v.shape !== undefined ? { shape: strs(v.shape) ?? [] } : {}),
  }
}

function toColumns(v: unknown): RecipeColumn[] | undefined {
  if (!Array.isArray(v)) return undefined
  return v.flatMap((c: unknown): RecipeColumn[] => {
    if (!isObj(c) || typeof c.field !== 'string') return []
    return [{
      ...c,
      field: c.field,
      col: isNum(c.col) ? c.col : undefined,
      head: strOr(c.head),
      x: isNum(c.x) ? c.x : undefined,
    }]
  })
}

/** 保存先の1件を、読める形にする（読めない値の項目だけ外す） */
function toRecipe(o: Record<string, unknown>): ImportRecipe {
  return {
    ...o,
    id: strOr(o.id) ?? '',
    name: strOr(o.name) ?? '',
    kind: strOr(o.kind),
    createdAt: strOr(o.createdAt),
    fp: toFingerprint(o.fp),
    columns: toColumns(o.columns),
    fromY: isNum(o.fromY) ? o.fromY : undefined,
  }
}

const MATCH_MIN = 0.6   // 一致とみなす Jaccard しきい値（pdfProfiles と同じ値）
const FP_TOP    = 60    // PDF の指紋に使う上部トークン数
const FP_ROUND  = 4     // PDF の指紋で x を丸める粒度(px)

function _load(): ImportRecipe[] {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.importRecipes)
    if (raw === null) return _migrateFromPdfProfiles()
    const arr: unknown = JSON.parse(raw)
    return Array.isArray(arr) ? arr.filter(isObj).map(toRecipe) : []
  } catch { return [] }
}

/**
 * 旧 `pdfProfiles` に保存済みのレシピを引き継ぐ。
 * ここを飛ばすと、いま毎月のPDFをレシピで読んでいる人が、更新した瞬間に
 * 「レシピが消えた」状態になる。移行は1回だけで、旧キーは消さない（戻せるように）。
 */
function _migrateFromPdfProfiles(): ImportRecipe[] {
  let old: unknown = []
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.pdfProfiles)
    old = raw ? JSON.parse(raw) : []
    if (!Array.isArray(old)) old = []
  } catch { return [] }
  const moved: ImportRecipe[] = (Array.isArray(old) ? old : []).filter(isObj).map(p => toRecipe({
    id: p.id, name: p.name, createdAt: p.createdAt, kind: 'pdf',
    fp: { kind: 'pdf', x: p.fingerprint ?? [] },
    columns: (Array.isArray(p.columns) ? p.columns : []).filter(isObj).map(c => ({ field: c.field, x: c.x })),
    fromY: p.fromY,
  }))
  _save(moved)
  return moved
}
function _save(list: readonly ImportRecipe[]): void {
  try { localStorage.setItem(STORAGE_KEYS.importRecipes, JSON.stringify(list)) } catch { /* 端末に保存できない・読めないときは諦める */ }
}
function _uid(): string { return 'rc_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 5) }

function _jaccard<T>(a: readonly T[], b: readonly T[]): number {
  const sa = new Set(a), sb = new Set(b)
  if (!sa.size || !sb.size) return 0
  let inter = 0
  for (const v of sa) if (sb.has(v)) inter++
  return inter / (sa.size + sb.size - inter)
}

/** PDFトークン（{text,x,y}）から列位置の指紋を作る（pdfProfiles と同じ作り方） */
export function fingerprintTokens(items: readonly { x: number, y: number }[] | null | undefined): number[] {
  if (!Array.isArray(items) || items.length === 0) return []
  const top = [...items].sort((a, b) => b.y - a.y).slice(0, FP_TOP)
  const set = new Set<number>()
  for (const it of top) set.add(Math.round(it.x / FP_ROUND) * FP_ROUND)
  return [...set].sort((a, b) => a - b)
}

/**
 * 表（records = tokenizeCSV の rows）の指紋。
 *
 * @param records 行の配列（{ cols }）
 * @param headerRow 見出しの行（-1 = 見出し無し）
 */
export function fingerprintTable(
  records: readonly { cols?: readonly unknown[] | null }[],
  headerRow: number,
): Required<Omit<RecipeFingerprint, 'x'>> {
  const cols = records.reduce((n, r) => Math.max(n, r.cols?.length ?? 0), 0)
  const head = headerRow >= 0
    ? (records[headerRow]?.cols ?? []).map(normHeader).filter(Boolean)
    : []
  // 見出しが無いファイルには名前が無いので、列の形（文字／数字／空）で見る。
  // 名前で当てるより弱い根拠なので、点も割り引く（下の _score）。
  const shape = headerRow >= 0 ? [] : (records[headerRow + 1]?.cols ?? []).map(c => {
    const v = normHeader(c)
    return !v ? '-' : /^[-0-9.,¥￥]+$/.test(v) ? 'n' : 't'
  })
  return { kind: 'table', cols, headerRow, head, shape }
}

/** PDF用の指紋 */
export function fingerprintPdf(items: readonly { x: number, y: number }[] | null | undefined): { kind: 'pdf', x: number[] } {
  return { kind: 'pdf', x: fingerprintTokens(items) }
}

function _score(recipe: ImportRecipe | null | undefined, fp: RecipeFingerprint | null | undefined): number {
  const a = recipe?.fp
  if (!a || !fp || a.kind !== fp.kind) return 0
  if (fp.kind === 'pdf') return _jaccard(a.x ?? [], fp.x ?? [])
  if (a.cols !== fp.cols) return 0                       // 列数が違えば別の帳票
  const aHead = a.head ?? [], aShape = a.shape ?? [], bShape = fp.shape ?? []
  if (aHead.length) return _jaccard(aHead, fp.head ?? [])
  if (!aShape.length || !bShape.length) return 0
  const n = Math.max(aShape.length, bShape.length)
  let same = 0
  for (let i = 0; i < n; i++) if (aShape[i] === bShape[i]) same++
  return (same / n) * 0.9
}

export function listRecipes(): ImportRecipe[] { return _load() }

/**
 * いまの読み方を1枚にして保存する。
 * `columns` は列番号だけでなく見出しの名前も控える ── 来月そのファイルの列が
 * 1本増えても、名前が同じならそこへ付け直せる。
 */
export function saveRecipe(rec: NewRecipe): ImportRecipe {
  const list = _load()
  const saved: ImportRecipe = { ...rec, id: rec.id || _uid(), createdAt: new Date().toISOString() }
  // 同じ紙のレシピは置き換える。2枚あると、どちらが当たったのかを人が確かめられない。
  const i = list.findIndex(p => _score(p, saved.fp) >= 0.95)
  if (i >= 0) list.splice(i, 1, saved)
  else list.push(saved)
  _save(list)
  return saved
}

export function deleteRecipe(id: string): void { _save(_load().filter(p => p.id !== id)) }

/**
 * PDFの指紋で、**表の作り方（段の数・行の高さ・列の境界）まで覚えている**レシピを探す。
 *
 * 専用の解析を持たない帳票は、一度で正しく組み上がらない。人が画面で直した読み方を
 * ここに残しておけば、翌月の同じ紙では問いが1つも出ない ── 直しと列の対応づけが
 * 1枚のレシピに入っているため。
 */
export function matchPdfGridRecipe(fp: RecipeFingerprint | null | undefined): ImportRecipe | null {
  let best: ImportRecipe | null = null, bestScore = 0
  for (const r of _load()) {
    if (!r?.grid || !r?.pdfFp) continue
    const s = _jaccard(isObj(r.pdfFp) ? nums(r.pdfFp.x) ?? [] : [], fp?.x ?? [])
    if (s > bestScore) { best = r; bestScore = s }
  }
  return bestScore >= MATCH_MIN ? best : null
}

/** 指紋に最も近い保存済みレシピ（しきい値未満は null） */
export function matchRecipe(fp: RecipeFingerprint | null | undefined): ImportRecipe | null {
  let best: ImportRecipe | null = null, bestScore = 0
  for (const p of _load()) {
    const s = _score(p, fp)
    if (s > bestScore) { best = p; bestScore = s }
  }
  return bestScore >= MATCH_MIN ? best : null
}

/**
 * 保存されたレシピを、いまのファイルの列へ当てはめる。
 * 見出しの名前で探し、無ければ列番号にする。
 */
export function applyRecipeColumns(
  recipe: ImportRecipe | null | undefined,
  headerCols: readonly unknown[] | null | undefined,
): Record<string, number> {
  const head = (headerCols ?? []).map(normHeader)
  const mapping: Record<string, number> = {}
  const n = head.length
  for (const c of (recipe?.columns ?? [])) {
    let i: number | undefined = c.head ? head.indexOf(c.head) : -1
    if (i < 0) i = c.col
    if (typeof i !== 'number' || i < 0 || (n > 0 && i >= n)) continue
    mapping[c.field] = i
  }
  return mapping
}

/** ファイル名から名前の見当を作る（拡張子と、月ごとに変わる数字を落とす） */
export function suggestRecipeName(filename: unknown): string {
  let n = String(filename ?? '').replace(/\.[a-z0-9]+$/i, '')
  n = n.replace(/(19|20)[0-9]{2}[-_/年]?[0-9]{1,2}([-_/月]?[0-9]{1,2})?[日]?/g, '')
  n = n.replace(/(19|20)[0-9]{2}/g, '')
  n = n.replace(/[_\-\s]{2,}/g, '_').replace(/^[_\-\s]+|[_\-\s]+$/g, '')
  return n || String(filename ?? '').replace(/\.[a-z0-9]+$/i, '') || '無題のレシピ'
}
