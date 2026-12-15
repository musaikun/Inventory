// AI が足す品目の確かめと、設定（品目リスト）への足し方（docs/mcp-server.md）。純関数。
// 足すだけで、今ある品目は変えない・消さない（User 2026-12-15「品目の新規登録、インポート」・方針「消す・直すは渡さない」）。
// 名前のゆれ（ひらがな・カタカナ・全角半角）で同じ品目は「もうある」にする。
import { MAX_INGREDIENT_LEN, MAX_UNIT_LEN, MAX_UNIT_PRICE, MAX_ORDER_QTY } from './constants.js'
import { itemIdFor, isItemId } from './itemId.js'
import { foldName, _obj, _str, _list } from './mcpToolKit.js'

type Obj = Record<string, unknown>
/** 確かめた1品目（AI 向けの形。空の欄は持たない） */
export interface ItemIn {
  name: string
  unit?: string
  category?: string
  price?: number
  code?: string
  caseSize?: number
  reorderPoint?: number
}
export type ItemResult = 'add' | 'exists' | 'duplicate' | 'invalid'
/** 1行ごとの結果（AI へそのまま返す） */
export interface ItemPlanRow {
  name: string
  result: ItemResult
  /** exists: 今ある品目の名前（ゆれを吸収して同じと見た名前） */
  existing?: string
  hidden?: boolean
  reason?: string
  /** 店にまだ無い分類（新しく作る） */
  newCategory?: boolean
  /** 名前が似ている今ある品目（別の品目かもしれないので、足す前に確かめる材料） */
  similar?: string[]
  priceSkipped?: boolean
}
export interface ItemPlan {
  rows: ItemPlanRow[]
  add: ItemIn[]
  categories: string[]
  units: string[]
}

const BAD_CHARS = /[\u0000-\u001f\u007f]/
const _text = (v: unknown, max: number, label: string): string | undefined | Error => {
  if (v === undefined || v === null || v === '') return undefined
  if (typeof v !== 'string') return new Error(`${label}は文字で入れてください`)
  const t = v.trim()
  if (BAD_CHARS.test(t)) return new Error(`${label}に改行などの制御文字は入れられません`)
  if (t.length > max) return new Error(`${label}は${max}字までです`)
  return t || undefined
}
const _num = (v: unknown, label: string, min: number, max: number, int = false): number | undefined | Error => {
  if (v === undefined || v === null || v === '') return undefined
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max || (int && !Number.isInteger(v))) {
    return new Error(`${label}は${min}〜${max}の${int ? '整数' : '数'}で入れてください`)
  }
  return v
}

/** 1行を確かめる。合わなければ理由（文字）を返す */
export function checkItem(raw: unknown): ItemIn | string {
  const r = _obj(raw)
  const name = _text(r.name, MAX_INGREDIENT_LEN, '品目名')
  if (name instanceof Error) return name.message
  if (!name) return '品目名がありません'
  if (name === '__proto__') return 'この名前は使えません'
  const out: ItemIn = { name }
  const fields: [keyof ItemIn, string | number | undefined | Error][] = [
    ['unit', _text(r.unit, MAX_UNIT_LEN, '単位')],
    ['category', _text(r.category, MAX_UNIT_LEN, '分類')],
    ['code', _text(r.code, MAX_UNIT_LEN, '商品コード')],
    ['price', _num(r.price, '単価', 0.01, MAX_UNIT_PRICE)],
    ['caseSize', _num(r.caseSize, 'ケース入数', 1, MAX_ORDER_QTY, true)],
    ['reorderPoint', _num(r.reorderPoint, '発注点', 0, MAX_ORDER_QTY)],
  ]
  for (const [k, v] of fields) {
    if (v instanceof Error) return v.message
    if (v !== undefined) Object.assign(out, { [k]: v })
  }
  return out
}

/** 今の品目（並び・非表示）。名前 → 非表示か */
function _current(cfg: Obj): Map<string, boolean> {
  const hidden = new Set(_list(cfg.hiddenItems).map(_str))
  const names = [..._list(cfg.order).map(_str), ...hidden].filter(Boolean)
  return new Map(names.map(n => [n, hidden.has(n)]))
}
const _vals = (m: unknown): string[] => [...new Set(Object.values(_obj(m)).map(_str).filter(Boolean))].sort((a, b) => a.localeCompare(b, 'ja'))

/** 似ている名前（片方がもう片方を含む・3件まで）。同じ品目かどうかは決めない */
function _similar(fold: string, byFold: Map<string, string>): string[] {
  if (fold.length < 2) return []
  const hits: string[] = []
  for (const [f, n] of byFold) if (f !== fold && f.length >= 2 && (f.includes(fold) || fold.includes(f))) hits.push(n)
  return hits.slice(0, 3)
}

/** 何を足し、何を足さないかを決める（設定は変えない）。money が無ければ単価は入れない */
export function planItems(cfg: Obj, input: unknown[], { money }: { money: boolean }): ItemPlan {
  const cur = _current(cfg)
  const byFold = new Map([...cur.keys()].map(n => [foldName(n), n]))
  const cats = new Set(_vals(cfg.categories))
  const seen = new Set<string>()
  const rows: ItemPlanRow[] = [], add: ItemIn[] = []
  for (const raw of input) {
    const it = checkItem(raw)
    if (typeof it === 'string') { rows.push({ name: _str(_obj(raw).name).slice(0, MAX_INGREDIENT_LEN), result: 'invalid', reason: it }); continue }
    const fold = foldName(it.name)
    const existing = byFold.get(fold)
    if (existing !== undefined) { rows.push({ name: it.name, result: 'exists', existing, hidden: cur.get(existing) === true }); continue }
    if (seen.has(fold)) { rows.push({ name: it.name, result: 'duplicate', reason: '同じ名前がこの中に先にあります' }); continue }
    seen.add(fold)
    const row: ItemPlanRow = { name: it.name, result: 'add' }
    if (it.price !== undefined && !money) { delete it.price; row.priceSkipped = true }
    if (it.category && !cats.has(it.category)) row.newCategory = true
    const sim = _similar(fold, byFold)
    if (sim.length) row.similar = sim
    rows.push(row)
    add.push(it)
  }
  return { rows, add, categories: [...cats].sort((a, b) => a.localeCompare(b, 'ja')), units: _vals(cfg.units) }
}

/** 並びの中の置き場所: 同じ分類の最後の品目のすぐ後。無ければ最後 */
function _insert(order: string[], cats: Obj, it: ItemIn): void {
  let at = -1
  if (it.category) for (let i = order.length - 1; i >= 0; i--) if (_str(cats[order[i]!]) === it.category) { at = i; break }
  if (at < 0) order.push(it.name)
  else order.splice(at + 1, 0, it.name)
}

/** 名前 → ID の表に、新しい品目の ID を足す（今ある対応は変えない。使用中の ID と重なれば番号を足す） */
function _ids(prev: unknown, names: string[], shop: string): Obj {
  const map = new Map(Object.entries(_obj(prev)).filter(([, id]) => isItemId(id)))
  const used = new Set(map.values())
  for (const n of names) {
    if (map.has(n)) continue
    let id = itemIdFor(shop, n)
    for (let k = 1; used.has(id); k++) id = itemIdFor(shop, `${n}#${k}`)
    map.set(n, id); used.add(id)
  }
  return Object.fromEntries(map)
}

const MAPS = { unit: 'units', category: 'categories', price: 'prices', code: 'codes', reorderPoint: 'reorderPoints' } as const

/** 設定に品目を足した新しい設定（prev は変えない） */
export function addItemsToConfig(prev: Obj, add: ItemIn[], { shop, nowIso }: { shop: string, nowIso: string }): Obj {
  const next: Obj = { ...prev }
  const order = _list(prev.order).map(_str)
  const maps: Record<string, Obj> = {}
  for (const k of [...Object.values(MAPS), 'lotSizes', 'itemAdded']) maps[k] = { ..._obj(prev[k]) }
  const names = add.map(it => it.name)
  for (const it of add) {
    for (const [field, key] of Object.entries(MAPS)) {
      const v = it[field as keyof typeof MAPS]
      if (v !== undefined) maps[key]![it.name] = v
    }
    if (it.caseSize !== undefined) maps.lotSizes![it.name] = String(it.caseSize)
    maps.itemAdded![it.name] = { at: nowIso }
    _insert(order, maps.categories!, it)
  }
  Object.assign(next, maps, { order })
  const added = new Set(names)
  next.manualItems = [...new Set([..._list(prev.manualItems).map(_str).filter(Boolean), ...names])]
  if (Array.isArray(prev.deletedItems)) next.deletedItems = prev.deletedItems.filter(n => !added.has(_str(n)))
  next.itemIds = _ids(prev.itemIds, names, shop)
  return next
}
