/**
 * 完了した棚卸（スナップショット）を InventoryTable で見せるための config を組む。
 * 詳細画面（ホスト）と共有URLの閲覧画面（ゲスト）の共通部品。
 *
 * **並びはホームに揃える**（User指示 2026-09-30）。ホームはジャンルを分類コード順、
 * 振り分けは振り分けページで決めたグループ順に並べる。スナップショットにはコードそのものが
 * 無かったため、閲覧画面ではジャンルが五十音順になり、ホームと並びが違っていた。
 *
 * 並びの決め方（上ほど優先）:
 *   1. live（この端末の店舗設定。ログイン中の詳細画面で渡す）
 *   2. スナップショットに保存した並び（categoryOrder / axisGroupsA / axisGroupsB）
 *   3. 品目の並び（config.order 順）で最初に出てきた順（古い記録の代わり）
 */
import { isRecord, names as nameList, slotNames } from '../composables/configShape'

/** 並びを読む店舗設定（useConfig の config のうち、ここで読むところ） */
export interface OrderConfig {
  categories?: Record<string, unknown>
  categoryCodes?: Record<string, unknown>
  axisGroupsA?: unknown
  axisGroupsB?: unknown
}

/** InventoryTable へ渡す config */
export interface SnapshotViewConfig {
  order: string[]
  categories: Record<string, string>
  prices: Record<string, unknown>
  codes: Record<string, unknown>
  categoryCodes: Record<string, number>
  prevMonths: Record<string, never>
  lotSizes: Record<string, never>
  units: Record<string, never>
  axisNames: [string, string]
  tagsA: Record<string, string[]>
  tagsB: Record<string, string[]>
  axisGroupsA: string[]
  axisGroupsB: string[]
}

// ホームの InventoryTable と同じ比べ方（分類コード順 → 五十音順）
function _byHomeCategoryOrder(codes: Record<string, unknown>) {
  return (a: string, b: string): number => {
    const ca = codes?.[a], cb = codes?.[b]
    if (ca != null && cb != null && ca !== cb) return Number(ca) - Number(cb)
    if (ca != null && cb == null) return -1
    if (cb != null && ca == null) return  1
    return a.localeCompare(b, 'ja')
  }
}

/**
 * 店舗設定から、ホームと同じ並びのジャンル名一覧を作る（完了時にスナップショットへ残す）。
 * @param config useConfig の config
 */
export function categoryOrderOf(config: OrderConfig | null | undefined): string[] {
  const cats = new Set<string>()
  for (const c of Object.values(config?.categories ?? {})) if (typeof c === 'string' && c) cats.add(c)
  return [...cats].sort(_byHomeCategoryOrder(config?.categoryCodes ?? {}))
}

function _splitTags(v: unknown): string[] {
  if (Array.isArray(v)) return nameList(v).filter(Boolean)
  return String(v ?? '').split('|').map(s => s.trim()).filter(Boolean)
}

interface ReadItems {
  order: string[]; categories: Record<string, string>; prices: Record<string, unknown>; codes: Record<string, unknown>
  tagsA: Record<string, string[]>; tagsB: Record<string, string[]>; firstSeen: string[]
}
/** 明細の行から品目の並び・ジャンル・単価・コード・振り分けを読む（firstSeen はジャンルを見た順） */
function _readItems(items: readonly unknown[], withPrices: boolean): ReadItems {
  const r: ReadItems = { order: [], categories: {}, prices: {}, codes: {}, tagsA: {}, tagsB: {}, firstSeen: [] }
  for (const raw of items) {
    if (!isRecord(raw)) continue
    const item = nameOf(raw.item)
    if (!item) continue
    r.order.push(item)
    const category = nameOf(raw.category)
    if (category != null) {
      r.categories[item] = category
      if (!r.firstSeen.includes(category)) r.firstSeen.push(category)
    }
    if (withPrices && raw.unitPrice != null) r.prices[item] = raw.unitPrice
    if (raw.code) r.codes[item] = raw.code
    const a = _splitTags(raw.tagA), b = _splitTags(raw.tagB)
    if (a.length) r.tagsA[item] = a
    if (b.length) r.tagsB[item] = b
  }
  return r
}

/** ジャンルの並び: 店の設定 → 記録に残した並び → 見た順 */
function _catOrder(live: OrderConfig | null, rec: Record<string, unknown> | null, firstSeen: string[]): string[] {
  const liveOrder = live ? categoryOrderOf(live) : []
  if (liveOrder.length) return liveOrder
  const saved = nameList(rec?.categoryOrder)
  return saved.length ? saved : firstSeen
}

/** ジャンルの並び → InventoryTable が読む categoryCodes（数値）。並びに無いジャンル（あとから消した等）は、見た順で後ろへ */
function _categoryCodes(catOrder: readonly string[], firstSeen: readonly string[]): Record<string, number> {
  const categoryCodes: Record<string, number> = {}
  catOrder.forEach((c, i) => { categoryCodes[c] = i + 1 })
  let next = catOrder.length + 1
  for (const c of firstSeen) if (categoryCodes[c] == null) categoryCodes[c] = next++
  return categoryCodes
}

/**
 * @param snap  スナップショット、または共有URLの結果（items / axisNames / categoryOrder ...）
 * @param opts.live        店舗設定（ログイン中のみ）
 * @param opts.withPrices  単価を載せる（ホストの詳細だけ）
 */
export function snapshotViewConfig(
  snap: unknown,
  { live = null, withPrices = false }: { live?: OrderConfig | null, withPrices?: boolean } = {},
): SnapshotViewConfig {
  const rec = isRecord(snap) ? snap : null
  const items: unknown[] = Array.isArray(rec?.items) ? rec.items : []
  const { order, categories, prices, codes, tagsA, tagsB, firstSeen } = _readItems(items, withPrices)

  const catOrder = _catOrder(live, rec, firstSeen)
  const categoryCodes = _categoryCodes(catOrder, firstSeen)

  const pickGroups = (key: 'axisGroupsA' | 'axisGroupsB'): string[] => {
    const l = nameList(live?.[key])
    return l.length ? l : nameList(rec?.[key])
  }
  const names = slotNames(rec?.axisNames, ['', ''])
  return {
    // ジャンルの中は商品コード順（InventoryTable はジャンル内を order の順で出す）
    order: sortByCategoryAndCode(order, { categories, codes, categoryOrder: catOrder }), categories, prices, codes, categoryCodes,
    prevMonths: {}, lotSizes: {}, units: {},
    // 振り分け（セッションで使ったもの）。名前が無い軸は出さない（InventoryTable の sortOpts）
    axisNames: [names[0] || '', names[1] || ''],
    tagsA, tagsB,
    axisGroupsA: pickGroups('axisGroupsA'),
    axisGroupsB: pickGroups('axisGroupsB'),
  }
}

// 商品コードの比べ方。数字だけのコードは数として（"9" < "10"）、それ以外は文字として。
function _cmpCode(a: unknown, b: unknown): number {
  return String(a).localeCompare(String(b), 'ja', { numeric: true })
}

/**
 * 品目名を「ジャンル順 → 商品コード順」に並べる（CSV出力・閲覧画面・完了済みの詳細で共通）。
 * User指示 2026-10-02: CSV の並びがバラバラ。ジャンル別、商品コードがあれば商品コード順にする。
 *
 * - ジャンルは categoryOrder の順（ホームと同じ並び）。並びに無いジャンルは見た順で後ろ、ジャンル無しは最後
 * - 同じジャンルの中は、コードのある品目をコード順 → コードの無い品目を元の順
 * @returns 新しい配列
 */
export function sortByCategoryAndCode(
  names: string[],
  { categories = {}, codes = {}, categoryOrder = [] }: {
    categories?: Record<string, unknown>
    codes?: Record<string, unknown>
    categoryOrder?: string[]
  } = {},
): string[] {
  const rank = new Map<string, number>()
  for (const c of categoryOrder) if (c && !rank.has(c)) rank.set(c, rank.size)
  for (const n of names) {
    const c = categories?.[n]
    if (typeof c === 'string' && c && !rank.has(c)) rank.set(c, rank.size)
  }
  const catRank = (n: string): number => {
    const c = categories?.[n]
    return typeof c === 'string' && c && c !== 'その他' ? (rank.get(c) ?? Number.MAX_SAFE_INTEGER) : Number.MAX_SAFE_INTEGER
  }
  const idx = new Map(names.map((n, i) => [n, i]))
  return [...names].sort((a, b) => {
    const r = catRank(a) - catRank(b)
    if (r) return r
    const ca = codes?.[a], cb = codes?.[b]
    const ha = ca != null && ca !== '', hb = cb != null && cb !== ''
    if (ha && hb) { const c = _cmpCode(ca, cb); if (c) return c }
    else if (ha) return -1
    else if (hb) return 1
    return (idx.get(a) ?? 0) - (idx.get(b) ?? 0)
  })
}

/**
 * スナップショットの品目を InventoryTable の inventory（{ 品目: { qty, unit } }）へ。数量の無い品目は入れない。
 */
export function snapshotInventory(items: readonly unknown[] | null | undefined): Record<string, { qty: unknown, unit: unknown }> {
  const inv: Record<string, { qty: unknown, unit: unknown }> = {}
  for (const it of items ?? []) {
    if (!isRecord(it) || it.qty == null) continue
    const item = nameOf(it.item)
    if (item != null) inv[item] = { qty: it.qty, unit: it.unit ?? '' }
  }
  return inv
}

/** 「あとで数える」が付いた品目（InventoryTable の recountFlags）。無ければ null */
export function snapshotFlags(items: readonly unknown[] | null | undefined): Record<string, true> | null {
  const f: Record<string, true> = {}
  for (const it of items ?? []) {
    const item = isRecord(it) && it.flagged ? nameOf(it.item) : null
    if (item != null) f[item] = true
  }
  return Object.keys(f).length ? f : null
}

/** 数量が入った品目の数 */
export function snapshotFilledCount(items: readonly unknown[] | null | undefined): number {
  return (items ?? []).filter(it => isRecord(it) && it.qty != null).length
}

/** 変更履歴を新しい順に（元の配列は変えない） */
export function snapshotAuditLog(snapshot: unknown): unknown[] {
  const log = isRecord(snapshot) ? snapshot.auditLog : undefined
  return Array.isArray(log) ? [...log].reverse() : []
}

/** 棚卸の日付（例: 2026年12月6日(日)） */
export function fmtSnapshotDate(dateStr: string | null | undefined): string {
  if (!dateStr) return ''
  const d = new Date(dateStr + 'T00:00:00')
  return d.toLocaleDateString('ja-JP', { year: 'numeric', month: 'long', day: 'numeric', weekday: 'short' })
}

// 品目名・ジャンル名として読む（文字はそのまま・数は文字に。表の鍵と同じ形 → configShape.names）
function nameOf(v: unknown): string | null {
  if (typeof v === 'string') return v
  if (typeof v === 'number' && Number.isFinite(v)) return String(v)
  return null
}
