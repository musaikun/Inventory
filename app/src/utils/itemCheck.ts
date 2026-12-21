// 品目の点検。発注・金額の計算に効く欄が空の品目を拾う。純関数。
// 非表示の品目は数えない（棚卸にも発注にも出ないので、直しても何も変わらない）。
import { parseLot } from '../services/lot.js'
import { findLine } from './lineIndex.js'
import { isRecord } from '../composables/configShape.js'

export type ItemCheckKey = 'lot' | 'unit' | 'price' | 'genre' | 'stale'
export interface ItemCheck { key: ItemCheckKey; label: string; chip: string; why: string }
export interface ItemCheckRow { item: string; missing: ItemCheckKey[]; last?: string | null }
/** 点検に使う設定（品目ごとの表は外から来るので unknown で読む） */
export interface ItemCheckConfig {
  order?: readonly string[] | null
  hiddenItems?: readonly string[] | null
  lotSizes?: unknown; units?: unknown; prices?: unknown; categories?: unknown
}

const _at = (table: unknown, key: string): unknown => (isRecord(table) ? table[key] : undefined)
const _items = (snap: unknown): unknown[] => { const v = isRecord(snap) ? snap.items : null; return Array.isArray(v) ? v : [] }

export const STALE_WINDOW = 3   // 振り分け画面の「直近3回 未計測」と同じ窓

export const ITEM_CHECKS: readonly ItemCheck[] = [
  { key: 'lot',   label: '入数',     chip: '入数なし',     why: '空だと推奨発注数が1個単位で出ます' },
  { key: 'unit',  label: '単位',     chip: '単位なし',     why: '数量の意味が読めません' },
  { key: 'price', label: '単価',     chip: '単価なし',     why: '在庫金額に入りません' },
  { key: 'genre', label: '分類', chip: '分類なし', why: '一覧で「その他」にまとまります' },
  { key: 'stale', label: '未計測',   chip: 'しばらく数えていない',
    why: `直近${STALE_WINDOW}回の棚卸で一度も数量が入っていない品目です。使っていなければ非表示にすると棚卸が短くなります` },
]

/**
 * 直近 STALE_WINDOW 回の棚卸で一度も数えていない品目と、最後に数えた日。
 * 定義は振り分け画面（AxisAssignFocus の未計測）と同じ:
 *   ・直近の棚卸に1件も数量が無ければ（比べる相手が無いので）何も出さない
 *   ・前回の棚卸の時点でリストに無かった品目は「新規」なので出さない
 * snapshots は useHistory().getSnapshots()（新しい順）。戻り値は 品目 → 最後に数えた日（一度も無ければ null）
 */
export function staleItems(order: readonly string[] | null | undefined, snapshots: readonly unknown[] = []): Map<string, string | null> {
  const recent = snapshots.slice(0, STALE_WINDOW)
  const counted = new Set<unknown>()
  for (const s of recent) for (const it of _items(s)) if (isRecord(it) && it.qty != null) counted.add(it.item)
  const out = new Map<string, string | null>()
  if (!counted.size) return out
  const lastItems = new Set(_items(snapshots[0]).map(it => (isRecord(it) ? it.item : undefined)))
  for (const item of order ?? []) {
    if (counted.has(item) || !lastItems.has(item)) continue
    let last: string | null = null
    for (const s of snapshots) {
      if (findLine(_items(s), item, it => isRecord(it) && it.qty != null)) { last = String(isRecord(s) ? s.date : undefined).slice(0, 10); break }
    }
    out.set(item, last)
  }
  return out
}

export function missingFields(item: string, config: ItemCheckConfig): ItemCheckKey[] {
  const out: ItemCheckKey[] = []
  if (parseLot(_at(config.lotSizes, item)) == null) out.push('lot')
  if (!String(_at(config.units, item) ?? '').trim()) out.push('unit')
  if (!(Number(_at(config.prices, item)) > 0)) out.push('price')
  if (!String(_at(config.categories, item) ?? '').trim()) out.push('genre')
  return out
}

/**
 * 空欄のある品目・しばらく数えていない品目（リストの順）。missing に 'stale' が入ったものは last を持つ
 */
export function itemCheckRows(config: ItemCheckConfig, { snapshots = [] }: { snapshots?: readonly unknown[] } = {}): ItemCheckRow[] {
  const hidden = new Set(config.hiddenItems ?? [])
  const stale = staleItems(config.order, snapshots)
  const out: ItemCheckRow[] = []
  for (const item of config.order ?? []) {
    if (hidden.has(item)) continue
    const missing = missingFields(item, config)
    if (stale.has(item)) missing.push('stale')
    if (missing.length) out.push(stale.has(item) ? { item, missing, last: stale.get(item) } : { item, missing })
  }
  return out
}
