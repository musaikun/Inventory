// 品目の表の金額・発注数の出し方（InventoryTable から移した → REF-001）。
// 金額の列・合計・小計・発注した人の名前・発注数の単位。
import { computed, type Ref } from 'vue'
import { canSeeMoney } from './useAuth.js'
import { isRecord } from './configShape.js'
import type { ItemRow } from './useInventoryRows.js'

export interface TableMoneySource {
  inventory: Record<string, unknown>
  categoryScope: string
  preview: boolean
  hideAmount: boolean
  orderMode: boolean
  orderMap: Record<string, unknown> | null
}

function _field(v: unknown, key: string): unknown {
  return isRecord(v) ? v[key] : undefined
}

export function useTableMoney(props: TableMoneySource, prices: Ref<Record<string, unknown> | undefined>, isSupply: (item: string) => boolean) {
  const hasPrices = computed(() => !!prices.value && Object.keys(prices.value).length > 0)

  // preview では金額列は出さない（数値なしの確認用途）。アルバイトには金額を出さない（段 2-3）
  const showAmount = computed(() => hasPrices.value && !props.preview && !props.hideAmount && canSeeMoney.value)

  // 「誰が発注したか」は、2人以上が発注しているときだけ出す。
  // 1台で回している店ではどの行も同じ名前になり、狭い列で名前を削るだけの表示になる。
  const showOrderBy = computed(() => {
    if (!props.orderMode || !props.orderMap) return false
    const who = new Set<unknown>()
    for (const v of Object.values(props.orderMap)) {
      const by = _field(v, 'by')
      if (Number(_field(v, 'orderQty')) > 0 && by) who.add(by)
      if (who.size > 1) return true
    }
    return false
  })

  // 合計はスコープ対応（食材/資材・備品選択時はその範囲のみ集計）
  const grandTotal = computed(() => {
    if (!hasPrices.value) return null
    let total = 0
    let has = false
    for (const [item, entry] of Object.entries(props.inventory)) {
      if (props.categoryScope === 'food' && isSupply(item)) continue
      if (props.categoryScope === 'supply' && !isSupply(item)) continue
      const price = prices.value?.[item]
      if (price == null) continue
      total += Number(_field(entry, 'qty')) * Number(price)
      has = true
    }
    return has ? Math.round(total) : null
  })

  function subtotal(row: ItemRow): number | null {
    if (!row.entry || row.unitPrice == null) return null
    return Math.round(Number(_field(row.entry, 'qty')) * Number(row.unitPrice))
  }

  // 発注数の単位。入数が2以上なら「口」（まとめて頼む単位）、1なら棚卸の単位
  function orderUnit(row: ItemRow): string {
    const d = props.orderMap?.[row.item]
    const lot = Number(_field(d, 'lot')) || 1
    return lot > 1 ? '口' : String(_field(d, 'unit') || _field(row.entry, 'unit') || '')
  }

  return { hasPrices, showAmount, showOrderBy, grandTotal, subtotal, orderUnit }
}

export function fmtYen(n: number): string {
  return '¥' + Math.round(n).toLocaleString('ja-JP')
}
