// 90 度回した業者の帳票（PDF）から品目を読む。usePdfImporter から分けた（REF-001）
// 座標の意味（rotate=90 の場合）:
//   y座標 → 列の種類（商品名・単位など、各列ヘッダーのy≒データのy）
//   x座標 → 行（左セクションと右セクションで共通のx位置）
// 構造:
//   左セクション (y > 440): 商品名y≈539, 単位y≈647
//   右セクション (y < 440): 商品名y≈141, 単位y≈249
import type { GridToken } from './pdfGridTokens.js'

/** 回した帳票から読んだ1品目 */
export interface RotatedItem {
  name: string
  unit: string
  category: string
  categoryCode: string
  code: string
  packQty: string
  prevMonth: string
}

/** 日本語（CJK・全角）を含むか */
export function isCjk(s: string): boolean {
  return /[\u3000-\u9FFF\uFF00-\uFFEF]/.test(s)
}

const KNOWN_HEADERS = new Set([
  '商品名', '商品ｺｰﾄﾞ', '商品コード', '単位', '入数', '在庫数', '前月実績',
  '棚卸記入表', '棚 卸 記 入 表', '業態名', '店舗名', '棚卸月', '店舗番号',
])

const Y_TOL = 40  // ヘッダーy座標からの許容差（広めに取って候補を収集）
const X_TOL = 8   // 行x座標のマッチング許容差
const MIN_X = 130 // x<130 はページ下端のメタデータなので除外

// ── カテゴリ検出 ─────────────────────────────────────────────────────────
// 「分類」を含む行のうち、同じx座標に並ぶ日本語テキストがカテゴリ名
// x閾値を5に絞り、隣のヘッダー行（店舗名等）を誤検出しない
function findCategory(items: readonly GridToken[]): { category: string, categoryCode: string } {
  const bunrui = items.find((i) => i.text.includes('分類'))
  if (!bunrui) return { category: '', categoryCode: '' }
  // カテゴリ名（CJK文字列）
  const sameX = items.filter((i) =>
    Math.abs(i.x - bunrui.x) < 5 &&
    i !== bunrui &&
    i.text.length > 1 &&
    isCjk(i.text) &&
    !/^\d+$/.test(i.text) &&
    !/\d+[年月日]/.test(i.text) &&   // 日付（2026年4月など）を除外
    !KNOWN_HEADERS.has(i.text) &&
    !i.text.includes('ｺｰﾄﾞ') &&
    !i.text.includes('コード') &&
    !i.text.includes('分類'),
  )
  // 分類コード（bunruiと同じx付近にある小整数）
  const codeNums = items.filter((i) =>
    Math.abs(i.x - bunrui.x) < 5 &&
    /^\d+$/.test(i.text) &&
    parseInt(i.text, 10) >= 1 &&
    parseInt(i.text, 10) <= 999,
  )
  return { category: sameX[0]?.text ?? '', categoryCode: codeNums[0]?.text ?? '' }
}

// ── テーブルのx上限を行番号から動的検出 ───────────────────────────────────
// rotate=90では x = ページ縦方向位置（行位置）
// ページヘッダー（業態名・店舗名）は表の行より上（x が大きい）ため、
// 行番号 1-60 が存在するx範囲の最大値を上限として使う
function dataXMax(items: readonly GridToken[]): number {
  const rowNumXs = items
    .filter((i) => {
      const n = parseInt(i.text, 10)
      return !isNaN(n) && n >= 1 && n <= 60 && i.text.trim() === String(n)
    })
    .map((i) => i.x)
  return rowNumXs.length >= 3 ? Math.max(...rowNumXs) + 20 : Infinity
}

function nearestY(ys: readonly number[], target: number): number | null {
  const [first] = ys
  if (first === undefined) return null
  return ys.reduce((b, y) => Math.abs(y - target) < Math.abs(b - target) ? y : b, first)
}

// ── 特定列のデータを x位置マッチ＋y距離優先で1件返す ─────────────────────
// find()（最初の一致）ではなく、ヘッダーyに最も近い候補を優先することで
// 隣接列への溢れ込みを防ぐ
function pickNearest(pool: readonly GridToken[], refX: number, headerY: number): GridToken | undefined {
  return pool
    .filter((d) => Math.abs(d.x - refX) <= X_TOL)
    .sort((a, b) => Math.abs(a.y - headerY) - Math.abs(b.y - headerY))[0]
}

// ── 同一行（同じx）のテキストをマージ（分割された品目名を結合）─────────
// 例: "豆乳" と "２００ｍｌ" → "豆乳 ２００ｍｌ"
function mergeNames(raw: readonly GridToken[]): GridToken[] {
  const sorted = [...raw].sort((a, b) => a.x - b.x || a.y - b.y)
  const nameItems: GridToken[] = []
  for (const ni of sorted) {
    const last = nameItems[nameItems.length - 1]
    if (last && Math.abs(last.x - ni.x) <= X_TOL) {
      last.text += ' ' + ni.text  // 同一行なのでテキストを連結
    } else {
      nameItems.push({ ...ni })
    }
  }
  return nameItems
}

/** 1ページのトークンから品目を読む。「商品名」の見出しが無ければ空 */
export function parsePdfPageRotated(items: readonly GridToken[]): RotatedItem[] {
  const { category, categoryCode } = findCategory(items)

  // ── 各列ヘッダーのy座標を検出 ─────────────────────────────────────────────
  const ysOf = (pred: (t: string) => boolean): number[] => items.filter((i) => pred(i.text)).map((i) => i.y)
  const nameHeaderYs = ysOf((t) => t === '商品名')
  const unitHeaderYs = ysOf((t) => t === '単位')
  const codeHeaderYs = ysOf((t) => t === '商品ｺｰﾄﾞ' || t === '商品コード')
  const packHeaderYs = ysOf((t) => t === '入数')
  const prevHeaderYs = ysOf((t) => t === '前月実績')
  if (nameHeaderYs.length === 0) return []

  const xMax = dataXMax(items)
  const dataAt = (targetY: number | null): GridToken[] => targetY == null ? [] : items.filter((i) =>
    Math.abs(i.y - targetY) <= Y_TOL &&
    i.x >= MIN_X &&
    i.x <= xMax &&
    !KNOWN_HEADERS.has(i.text),
  )

  const products: RotatedItem[] = []

  for (const nameY of nameHeaderYs) {
    const rawNameItems = dataAt(nameY).filter((i) => isCjk(i.text))
    if (rawNameItems.length === 0) continue
    const nameItems = mergeNames(rawNameItems)

    const unitY = nearestY(unitHeaderYs, nameY)
    const codeY = nearestY(codeHeaderYs, nameY)
    const packY = nearestY(packHeaderYs, nameY)
    const prevY = nearestY(prevHeaderYs, nameY)

    const unitData = dataAt(unitY)
    // 商品コードは純粋な数値（行番号61以上）のみ対象とし、単位名等の誤混入を防ぐ
    const codeData = dataAt(codeY).filter((i) => /^\d+$/.test(i.text) && parseInt(i.text, 10) > 60)
    const packData = dataAt(packY)
    const prevData = dataAt(prevY)

    for (const ni of nameItems) {
      products.push({
        name:         ni.text,
        unit:         pickNearest(unitData, ni.x, unitY ?? nameY)?.text ?? '',
        category,
        categoryCode,
        code:         pickNearest(codeData, ni.x, codeY ?? nameY)?.text ?? '',
        packQty:      pickNearest(packData, ni.x, packY ?? nameY)?.text ?? '',
        prevMonth:    pickNearest(prevData, ni.x, prevY ?? nameY)?.text ?? '',
      })
    }
  }

  return products
}
