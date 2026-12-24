// AI が足す品目の確かめと、設定（品目リスト）への足し方（docs/mcp-server.md）。純関数。
// 足すだけで、今ある品目は変えない・消さない（User 2026-12-15「品目の新規登録、インポート」・方針「消す・直すは渡さない」）。
// 名前のゆれ（ひらがな・カタカナ・全角半角）で同じ品目は「もうある」にする。
import { MAX_INGREDIENT_LEN, MAX_UNIT_LEN, MAX_UNIT_PRICE, MAX_ORDER_QTY } from './constants.js'
import { itemIdFor, isItemId } from './itemId.js'
import { foldName, hasControl, _obj, _str, _list } from './mcpToolKit.js'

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
/** 入れられない理由（AI が直して送り直せる形: どの欄が・何を期待し・何が来たか） */
export interface FieldError {
  field: keyof ItemIn
  expected: string
  got?: unknown
}
/** 1行ごとの結果（AI へそのまま返す） */
export interface ItemPlanRow {
  /** 送られた items の中の位置（0から） */
  index: number
  name: string
  result: ItemResult
  /** exists: 今ある品目の名前（ゆれを吸収して同じと見た名前） */
  existing?: string
  hidden?: boolean
  /** invalid・duplicate: 人が読む理由 */
  reason?: string
  /** invalid: 直す欄と期待する形 */
  error?: FieldError
  /** 表記のゆれだけ違う今ある分類・単位にそろえた（[送られた値, そろえた値]） */
  aligned?: { category?: [string, string], unit?: [string, string] }
  /** 店にまだ無い分類（新しく作る）。categoryCandidates は似た今ある分類 */
  newCategory?: boolean
  categoryCandidates?: string[]
  /** 店でまだ使っていない単位。unitCandidates は似た今ある単位 */
  newUnit?: boolean
  unitCandidates?: string[]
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
type Bad = { reason: string, error: FieldError }

const _bad = (field: keyof ItemIn, reason: string, expected: string, got: unknown): Bad => ({ reason, error: { field, expected, ...(got === undefined ? {} : { got }) } })
const _text = (v: unknown, max: number, field: keyof ItemIn, label: string): string | undefined | Bad => {
  if (v === undefined || v === null || v === '') return undefined
  const want = `${max}字までの文字（改行なし）`
  if (typeof v !== 'string') return _bad(field, `${label}は文字で入れてください`, want, v)
  const t = v.trim()
  if (hasControl(t)) return _bad(field, `${label}に改行などの制御文字は入れられません`, `${want}。改行は空白に置き換える`, t)
  if (t.length > max) return _bad(field, `${label}は${max}字までです`, `${want}。長ければ詰める`, t.slice(0, 40) + '…')
  return t || undefined
}
const _num = (v: unknown, field: keyof ItemIn, label: string, [min, max, int = false]: [number, number, boolean?]): number | undefined | Bad => {
  if (v === undefined || v === null || v === '') return undefined
  if (typeof v !== 'number' || !Number.isFinite(v) || v < min || v > max || (int && !Number.isInteger(v))) {
    const kind = int ? '整数' : '数'
    const tip = typeof v === 'string' ? '。文字ではなく数で（「1,200円」なら 1200）' : ''
    return _bad(field, `${label}は${min}〜${max}の${kind}で入れてください`, `${min}〜${max}の${kind}${tip}。分からなければ欄ごと省く`, v)
  }
  return v
}
const _isBad = (v: unknown): v is Bad => !!v && typeof v === 'object' && 'error' in v

/** 1行を確かめる。合わなければ理由と直す欄を返す */
export function checkItem(raw: unknown): ItemIn | Bad {
  const r = _obj(raw)
  const name = _text(r.name, MAX_INGREDIENT_LEN, 'name', '品目名')
  if (_isBad(name)) return name
  if (!name) return _bad('name', '品目名がありません', '品目名（必須）。合計・小計・見出しの行なら items から外す', r.name)
  if (name === '__proto__') return _bad('name', 'この名前は使えません', '別の品目名', name)
  const out: ItemIn = { name }
  const fields: [keyof ItemIn, string | number | undefined | Bad][] = [
    ['unit', _text(r.unit, MAX_UNIT_LEN, 'unit', '単位')],
    ['category', _text(r.category, MAX_UNIT_LEN, 'category', '分類')],
    ['code', _text(r.code, MAX_UNIT_LEN, 'code', '商品コード')],
    ['price', _num(r.price, 'price', '単価', [0.01, MAX_UNIT_PRICE])],
    ['caseSize', _num(r.caseSize, 'caseSize', 'ケース入数', [1, MAX_ORDER_QTY, true])],
    ['reorderPoint', _num(r.reorderPoint, 'reorderPoint', '発注点', [0, MAX_ORDER_QTY])],
  ]
  for (const [k, v] of fields) {
    if (_isBad(v)) return v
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

/** 似ている名前（片方がもう片方を含む・3件まで）。同じかどうかは決めない */
function _similar(fold: string, byFold: Map<string, string>, minLen = 2): string[] {
  if (fold.length < minLen) return []
  const hits: string[] = []
  for (const [f, n] of byFold) if (f !== fold && f.length >= minLen && (f.includes(fold) || fold.includes(f))) hits.push(n)
  return hits.slice(0, 3)
}

/** 分類・単位: 表記のゆれだけ違う今あるものにそろえる。無ければ「新しい」と似た候補を付ける */
function _alignTo(it: ItemIn, row: ItemPlanRow, field: 'category' | 'unit', known: Map<string, string>): void {
  const v = it[field]
  if (!v) return
  const hit = known.get(foldName(v))
  if (hit !== undefined) {
    if (hit !== v) { it[field] = hit; row.aligned = { ...row.aligned, [field]: [v, hit] } }
    return
  }
  const cands = _similar(foldName(v), known, 1)
  if (field === 'category') { row.newCategory = true; if (cands.length) row.categoryCandidates = cands }
  else { row.newUnit = true; if (cands.length) row.unitCandidates = cands }
}

const _foldMap = (vals: string[]) => new Map(vals.map(v => [foldName(v), v]))

/** 何を足し、何を足さないかを決める（設定は変えない）。money が無ければ単価は入れない */
export function planItems(cfg: Obj, input: unknown[], { money }: { money: boolean }): ItemPlan {
  const cur = _current(cfg)
  const byFold = new Map([...cur.keys()].map(n => [foldName(n), n]))
  const categories = _vals(cfg.categories), units = _vals(cfg.units)
  const knownCat = _foldMap(categories), knownUnit = _foldMap(units)
  const seen = new Set<string>()
  const rows: ItemPlanRow[] = [], add: ItemIn[] = []
  input.forEach((raw, index) => {
    const it = checkItem(raw)
    if (_isBad(it)) { rows.push({ index, name: _str(_obj(raw).name).slice(0, MAX_INGREDIENT_LEN), result: 'invalid', ...it }); return }
    const fold = foldName(it.name)
    const existing = byFold.get(fold)
    if (existing !== undefined) { rows.push({ index, name: it.name, result: 'exists', existing, hidden: cur.get(existing) === true }); return }
    if (seen.has(fold)) { rows.push({ index, name: it.name, result: 'duplicate', reason: '同じ名前がこの中に先にあります' }); return }
    seen.add(fold)
    const row: ItemPlanRow = { index, name: it.name, result: 'add' }
    if (it.price !== undefined && !money) { delete it.price; row.priceSkipped = true }
    _alignTo(it, row, 'category', knownCat)
    _alignTo(it, row, 'unit', knownUnit)
    const sim = _similar(fold, byFold)
    if (sim.length) row.similar = sim
    rows.push(row)
    add.push(it)
  })
  return { rows, add, categories, units }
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
/** MAPS の鍵（Object.entries は鍵の型を string に広げるので、並びを型付きで持つ。並びは MAPS と同じ） */
const MAP_FIELDS = ['unit', 'category', 'price', 'code', 'reorderPoint'] as const satisfies ReadonlyArray<keyof typeof MAPS>

/** 設定に品目を足した新しい設定（prev は変えない） */
export function addItemsToConfig(prev: Obj, add: ItemIn[], { shop, nowIso }: { shop: string, nowIso: string }): Obj {
  const next: Obj = { ...prev }
  const order = _list(prev.order).map(_str)
  const maps: Record<string, Obj> = {}
  for (const k of [...Object.values(MAPS), 'lotSizes', 'itemAdded']) maps[k] = { ..._obj(prev[k]) }
  const names = add.map(it => it.name)
  for (const it of add) {
    for (const field of MAP_FIELDS) {
      const v = it[field]
      if (v !== undefined) maps[MAPS[field]]![it.name] = v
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
