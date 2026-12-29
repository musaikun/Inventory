// 棚卸の記録（スナップショット）の組み立て。完了時の組み立てと、過去の棚卸の取込の行。
// 純粋な関数（端末へは書かない）。保管は composables/useHistory.js（REF-001 で分けた）
import { serverIso } from '../utils/clock.js'
import { localDateKey } from '../utils/localDate.js'
import { isRecord } from '../composables/configShape.js'

/** 変更履歴の1件（action・ingredient・enteredBy だけ読む。値は確かめない） */
export type AuditEntry = Record<string, unknown>
export interface SnapItem {
  item: string; qty: number | null; at?: number | null; unit: string; unitPrice: number | null; subtotal: number | null; code: string
  flagged: boolean; category: string | null; lotSize: string; prevMonth: string; tagA: string; tagB: string
}
/**
 * 完了時に組み立てる明細の行。在庫と設定の値は**確かめずにそのまま写す**（記録の中身を組み立てで変えない）。
 * 在庫・設定は端末・D1・ルームから来るので、形は読む側で確かめる
 */
export interface CountItem {
  item: string; qty: unknown; at?: unknown; unit: unknown; unitPrice: unknown; subtotal: number | null; code: unknown
  flagged: boolean; category: unknown; lotSize: unknown; prevMonth: unknown; tagA: unknown; tagB: unknown
}
export interface Participant { name: unknown; items: CountItem[]; totalValue: number | null }
export interface SnapLayout { categoryOrder?: unknown; axisGroupsA?: unknown; axisGroupsB?: unknown }
/** config の品目ごとの表（値は確かめない） */
type Map_ = Record<string, unknown> | null | undefined
/** 完了時に写す config の表（品目ごと・値は確かめない）と並び */
export interface SnapTables {
  prices: Map_; order: string[]; codes: Map_; categories?: Map_; lotSizes?: Map_; prevMonths?: Map_
  tagsA?: Map_; tagsB?: Map_; axisNames?: unknown; layout?: SnapLayout | null
}
/** この回の情報（入力の順・変更履歴・数え直しの印・セッション・かかった時間・始めた日） */
export interface SnapOptions {
  entryLog?: string[] | null; auditLog?: readonly AuditEntry[] | null; recountFlags?: Map_
  sessionId?: string | number | null; activeMs?: unknown; takenDate?: string | null
}
/** 在庫の1件（数・単位・数えた時刻・入れた人だけ読む）。形の崩れた値は空として読む */
const entryOf = (v: unknown): Record<string, unknown> => (isRecord(v) ? v : {})

const _of = (table: Map_, key: string): unknown => table?.[key] ?? ''
const tagOf = (v: unknown): unknown => (Array.isArray(v) ? v.join('|') : (v ?? ''))
const copyList = (v: unknown): unknown[] => (Array.isArray(v) ? [...v] : [])

/**
 * 棚卸完了時のスナップショットを**メモリ上で組み立てる**（端末へは書かない）。
 *
 * かつては組み立てと保存が一体で、完了APIを呼ぶ前に localStorage へ書いていた。
 * そのため完了が失敗した端末にも「完了済みの履歴」が残り、
 *   - 一覧（サーバー）には active、履歴（端末）には完了、と食い違う
 *   - まだ進行中のセッションのスナップショットをバックフィルが送ってしまう
 * という状態を作れた。組み立てと確定を分け、**サーバーが完了を受け付けた後に
 * だけ** commitSnapshot() で端末へ確定する。
 *
 * inventory = reactive inventory／tables = config の各表（prices・codes・categories など）と order = config.order／
 * opts.entryLog = 入力順ログ（学習ソート用）／opts.auditLog = 変更履歴（参加者別集計の予備）
 */
export function buildSnapshot(inventory: Record<string, unknown>, tables: SnapTables, opts: SnapOptions = {}) {
  if (Object.keys(inventory).length === 0) return null
  const { entryLog, auditLog, recountFlags = null, sessionId = null, activeMs = null, takenDate = null } = opts
  const { order, axisNames = null, layout = null } = tables

  const today = _takenDay(takenDate)

  // config.order 順全件 → カスタム品目（config.orderに含まれないもの）
  const allKeys = [
    ...order,
    ...Object.keys(inventory).filter(k => !order.includes(k)),
  ]
  const items: CountItem[] = allKeys.map(item => _countItem(item, inventory[item] ?? null, tables, recountFlags))
  const priced = items.filter(it => it.subtotal != null)
  const totalValue = priced.reduce((n, it) => n + (it.subtotal ?? 0), 0)

  return {
    date:         today,
    savedAt:      serverIso(),
    items,
    totalValue:   priced.length ? totalValue : null,
    entryLog:     copyList(entryLog),
    participants: participantsOf(items, inventory, auditLog),
    flaggedItems: Object.keys(recountFlags ?? {}),
    sessionId:    sessionId ? String(sessionId) : null,
    auditLog:     [...(auditLog ?? [])],
    activeMs:     typeof activeMs === 'number' ? activeMs : null,
    axisNames:    Array.isArray(axisNames) ? [...axisNames] : ['', ''],
    // ホームと同じ並びで見せるための順（ジャンル・振り分けのグループ）。services/snapshotView.ts
    categoryOrder: copyList(layout?.categoryOrder),
    axisGroupsA:   copyList(layout?.axisGroupsA),
    axisGroupsB:   copyList(layout?.axisGroupsB),
  }
}

/**
 * 棚卸日。日をまたいだ棚卸は**始めた日**（月末に始めた棚卸をその月に入れる・User決定 2026-11-05）。
 * 呼び出し側が始めた日を渡す。無ければ端末の地域の今日（UTC だと日本時間 0〜9時が前日になる）
 */
function _takenDay(takenDate: string | null): string {
  const today = localDateKey()
  return takenDate != null && /^\d{4}-\d{2}-\d{2}$/.test(takenDate) && takenDate <= today ? takenDate : today
}

/** 明細の1行。raw は在庫の1件（null = 未入力） */
function _countItem(item: string, raw: unknown, t: SnapTables, recountFlags: Map_): CountItem {
  const entry     = raw == null ? null : entryOf(raw)
  const unitPrice = t.prices?.[item] ?? null
  // 掛け算は値を数として読む（JS の * と同じ）
  const subtotal  = (raw && entry && unitPrice != null) ? Math.round(Number(entry.qty) * Number(unitPrice)) : null
  return {
    item,
    qty:       entry != null ? entry.qty : null,  // null = 未入力
    // 数えた時刻（ms）。日をまたいだ棚卸で、在庫の見込み・使用量をこの時刻から数える（services/theoreticalStock.js）
    at:        entry?.updatedAt ?? null,
    unit:      entry?.unit ?? '',
    unitPrice,
    subtotal,
    code:      _of(t.codes, item),
    flagged:   !!recountFlags?.[item],            // 「あとで数える」フラグ
    category:  t.categories?.[item] ?? null,
    lotSize:   _of(t.lotSizes, item),             // 入数
    prevMonth: _of(t.prevMonths, item),           // 前月実績
    tagA:      tagOf(t.tagsA?.[item]),            // 軸1（複数は | 区切り）
    tagB:      tagOf(t.tagsB?.[item]),            // 軸2
  }
}

/**
 * 参加者別集計: 品目ごとの「最終入力者」で割り当てる。
 *
 * 担当は **在庫データが品目ごとに持つ enteredBy / updatedAt を正**とする。
 * 以前は auditLog（操作の履歴）から逆算していたが、auditLog は 200件で古い方から
 * 捨てられるため、品目数がそれを超えると古い品目の担当者が消え、参加者別から
 * まるごと抜け落ちていた（530品目なら330品目ぶんが不明になる）。
 * 在庫側は品目ごとに1件なので、品目数がいくつでも必ず全件に担当が付く。
 *
 * auditLog は enteredBy を持たない古い下書き（0.78.1 以前）のための予備に残す。
 */
function participantsOf(items: CountItem[], inventory: Record<string, unknown>, auditLog: readonly AuditEntry[] | null | undefined): Participant[] | null {
  const lastAuthor = new Map<unknown, unknown>() // ingredient -> name
  if (auditLog && auditLog.length > 0) {
    const qtyAction = (a: unknown) => a && a !== 'remove' && a !== 'flag_recount' && a !== 'unflag_recount'
    for (const entry of auditLog) {
      if (qtyAction(entry.action)) lastAuthor.set(entry.ingredient, entry.enteredBy || '')
    }
  }

  // 同名の端末は1人として束ねる（保存する参加者は name だけを持つため）
  const authorMap = new Map<unknown, CountItem[]>() // name -> items
  for (const it of items) {
    if (it.qty === null) continue  // 未入力は除外
    const raw   = inventory[it.item]
    const entry = raw == null ? null : entryOf(raw)
    const name  = entry?.enteredBy || lastAuthor.get(it.item) || ''
    if (!name) continue            // 誰が入れたか分からないものは割り当てない
    const list = authorMap.get(name) ?? []
    authorMap.set(name, list)
    // at = その品目を最後に入力した時刻（「誰が何をいつ」の“いつ”）
    list.push({ ...it, at: entry?.updatedAt ?? null })
  }
  if (authorMap.size === 0) return null
  return [...authorMap].map(([name, pItems]) => {
    let pTotal    = 0
    let pHasPrice = false
    for (const it of pItems) {
      if (it.subtotal != null) { pTotal += it.subtotal; pHasPrice = true }
    }
    return { name, items: pItems, totalValue: pHasPrice ? pTotal : null }
  })
}

export interface ImportRow {
  item?: string; name?: string; qty?: number | string | null; unit?: string; unitPrice?: number | null; price?: number | null
  code?: string; category?: string | null; lotSize?: string; prevMonth?: string
}

/** 過去の棚卸の取込の行（名前の無い行は外す）と合計 */
export function importItems(rows: ImportRow[]): { items: SnapItem[]; totalValue: number | null } {
  let totalValue = 0
  let hasPrices  = false
  const built: SnapItem[] = []
  for (const it of rows) {
    const name = (it.item ?? it.name ?? '').trim()
    if (!name) continue
    const qty       = (it.qty == null || it.qty === '') ? null : Number(it.qty)
    const unitPrice = it.unitPrice ?? it.price ?? null
    const subtotal  = (qty != null && unitPrice != null) ? Math.round(qty * unitPrice) : null
    if (subtotal != null) { totalValue += subtotal; hasPrices = true }
    built.push({
      item:      name,
      qty:       qty != null && Number.isFinite(qty) ? qty : null,
      unit:      it.unit ?? '',
      unitPrice,
      subtotal,
      code:      it.code ?? '',
      flagged:   false,
      category:  it.category ?? null,
      lotSize:   it.lotSize ?? '',
      prevMonth: it.prevMonth ?? '',
      tagA:      '',
      tagB:      '',
    })
  }
  return { items: built, totalValue: hasPrices ? totalValue : null }
}
