// 棚卸の記録を CSV に（純粋な関数。REF-001 で composables/useHistory.js から分けた）。
// 記録は画面から Record<string, unknown> のまま渡ってくるので、ここで形を確かめて読む
import { sortByCategoryAndCode } from './snapshotView'
import { isRecord } from '../composables/configShape'

// CSVフォーミュラインジェクション対策
function csvSafe(val: unknown): unknown {
  if (typeof val !== 'string' || val === '') return val
  return /^[=+\-@|]/.test(val) ? `'${val}` : val
}
const str = (v: unknown) => String(v ?? '')
const strList = (v: unknown): string[] => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : [])

/**
 * スナップショットをCSV文字列に変換
 * TOP画面のexportCSVと同一フォーマット:
 * 日付,商品コード,品目名,単位,数量,単価,在庫金額
 * 並びはジャンル順 → 商品コード順（sortByCategoryAndCode）。ジャンルの順は opts.categoryOrder
 * （ホームの並び）→ 完了時に残した並び。
 */
/** 品目1行（文字の列は式に読まれないよう csvSafe を通す） */
function _itemRow(date: string, it: Record<string, unknown>): string {
  const code     = str(csvSafe(it.code ?? ''))
  const safeItem = str(csvSafe(it.item))
  const category = str(csvSafe(it.category ?? ''))
  const unit     = str(csvSafe(it.unit ?? ''))
  const lot      = str(csvSafe(it.lotSize ?? ''))
  const prev     = str(csvSafe(it.prevMonth ?? ''))
  const qty      = it.qty !== null && it.qty !== undefined ? str(it.qty) : ''
  return `"${date}","${code}","${safeItem}","${category}","${unit}","${lot}","${prev}",${qty},${str(it.unitPrice)},${str(it.subtotal)}`
}

export function exportSnapshotCSV(snapshot: unknown, { categoryOrder }: { categoryOrder?: string[] } = {}): string {
  // 読み込んだ情報を全て出力（復元で往復できるフラット形式）
  const header = '日付,商品コード,品目名,カテゴリ,単位,入数,前月実績,数量,単価,在庫金額'
  const rows = [header]
  if (!isRecord(snapshot)) return header
  const date = str(snapshot.date)

  const byName = new Map<string, Record<string, unknown>>(), categories: Record<string, unknown> = {}, codes: Record<string, unknown> = {}
  for (const it of Array.isArray(snapshot.items) ? snapshot.items : []) {
    if (!isRecord(it) || typeof it.item !== 'string' || !it.item || byName.has(it.item)) continue
    byName.set(it.item, it)
    if (it.category) categories[it.item] = it.category
    if (it.code) codes[it.item] = it.code
  }
  const order = sortByCategoryAndCode([...byName.keys()], {
    categories, codes,
    categoryOrder: categoryOrder?.length ? categoryOrder : strList(snapshot.categoryOrder),
  })
  for (const name of order) {
    const it = byName.get(name)
    if (it) rows.push(_itemRow(date, it))
  }

  if (snapshot.totalValue != null) {
    rows.push(`"${date}","","【合計】","","","","",,,${str(snapshot.totalValue)}`)
  }
  return rows.join('\r\n')
}
