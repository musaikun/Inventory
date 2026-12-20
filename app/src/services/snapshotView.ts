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

/** スナップショットの品目1行（完了時に書いた形。古い記録では欠ける項目がある） */
export interface SnapshotItem {
  item: string
  category?: string | null
  unitPrice?: number | null
  code?: string | null
  tagA?: string | string[] | null
  tagB?: string | string[] | null
  qty?: number | null
  unit?: string
  flagged?: boolean
}

/** 並びを読む店舗設定（useConfig の config のうち、ここで読むところ） */
export interface OrderConfig {
  categories?: Record<string, string | null | undefined>
  categoryCodes?: Record<string, number | null | undefined>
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
  tagsA: Record<string, unknown[]>
  tagsB: Record<string, unknown[]>
  axisGroupsA: unknown[]
  axisGroupsB: unknown[]
}

// ホームの InventoryTable と同じ比べ方（分類コード順 → 五十音順）
function _byHomeCategoryOrder(codes: Record<string, number | null | undefined>) {
  return (a: string, b: string): number => {
    const ca = codes?.[a], cb = codes?.[b]
    if (ca != null && cb != null && ca !== cb) return ca - cb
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
  for (const c of Object.values(config?.categories ?? {})) if (c) cats.add(c)
  return [...cats].sort(_byHomeCategoryOrder(config?.categoryCodes ?? {}))
}

function _splitTags(v: unknown): unknown[] {
  if (Array.isArray(v)) return v.filter(Boolean)
  return String(v ?? '').split('|').map(s => s.trim()).filter(Boolean)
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
  const order: string[] = []
  const categories: Record<string, string> = {}, prices: Record<string, unknown> = {}, codes: Record<string, unknown> = {}
  const tagsA: Record<string, unknown[]> = {}, tagsB: Record<string, unknown[]> = {}
  const firstSeen: string[] = []
  for (const raw of items) {
    if (!isRecord(raw)) continue
    const item = nameOf(raw.item)
    if (!item) continue
    order.push(item)
    const category = nameOf(raw.category)
    if (category != null) {
      categories[item] = category
      if (!firstSeen.includes(category)) firstSeen.push(category)
    }
    if (withPrices && raw.unitPrice != null) prices[item] = raw.unitPrice
    if (raw.code) codes[item] = raw.code
    const a = _splitTags(raw.tagA), b = _splitTags(raw.tagB)
    if (a.length) tagsA[item] = a
    if (b.length) tagsB[item] = b
  }

  // ジャンルの並び → InventoryTable が読む categoryCodes（数値）へ
  const liveOrder = live ? categoryOrderOf(live) : []
  const saved = nameList(rec?.categoryOrder)
  const catOrder = liveOrder.length ? liveOrder : saved.length ? saved : firstSeen
  const categoryCodes: Record<string, number> = {}
  catOrder.forEach((c, i) => { categoryCodes[c] = i + 1 })
  // 並びに無いジャンル（あとから消した等）は、見た順で後ろへ
  let next = catOrder.length + 1
  for (const c of firstSeen) if (categoryCodes[c] == null) categoryCodes[c] = next++

  const pickGroups = (key: 'axisGroupsA' | 'axisGroupsB'): unknown[] => {
    const l = live?.[key]
    if (Array.isArray(l) && l.length) return [...l]
    const s = rec?.[key]
    return Array.isArray(s) ? [...s] : []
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
    categories?: Record<string, string | null | undefined>
    codes?: Record<string, unknown>
    categoryOrder?: string[]
  } = {},
): string[] {
  const rank = new Map<string, number>()
  for (const c of categoryOrder) if (c && !rank.has(c)) rank.set(c, rank.size)
  for (const n of names) {
    const c = categories?.[n]
    if (c && !rank.has(c)) rank.set(c, rank.size)
  }
  const catRank = (n: string): number => {
    const c = categories?.[n]
    return c && c !== 'その他' ? (rank.get(c) ?? Number.MAX_SAFE_INTEGER) : Number.MAX_SAFE_INTEGER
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
export function snapshotInventory(items: SnapshotItem[] | null | undefined): Record<string, { qty: number, unit: string }> {
  const inv: Record<string, { qty: number, unit: string }> = {}
  for (const it of items ?? []) {
    if (it.qty != null) inv[it.item] = { qty: it.qty, unit: it.unit ?? '' }
  }
  return inv
}

/** 「あとで数える」が付いた品目（InventoryTable の recountFlags）。無ければ null */
export function snapshotFlags(items: SnapshotItem[] | null | undefined): Record<string, true> | null {
  const f: Record<string, true> = {}
  for (const it of items ?? []) if (it.flagged) f[it.item] = true
  return Object.keys(f).length ? f : null
}

/** 数量が入った品目の数 */
export function snapshotFilledCount(items: SnapshotItem[] | null | undefined): number {
  return (items ?? []).filter(it => it.qty != null).length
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
