/**
 * 変更履歴（操作ログ）から、参加者別の集計と品目ごとの履歴を作る。
 *
 * ## 数え方
 *
 * 「それぞれの参加者が何品目登録したか」は **操作単位で数える（重複あり）**。
 * 品目Aを登録したあと別の担当者が同じ品目Aを変更したら、**それぞれ1件**として数える。
 * 見たいのは「誰がどれだけ手を動かしたか」なので、最終的な担当者だけを数えない。
 *
 * 金額は逆に重複させられない（同じ品目を2人ぶん足すと合計が実態と合わない）。
 * そのため金額だけは **最後に入力した人の担当**として1回だけ計上する。
 *
 * ## 正本
 *
 * 集計元は `snapshot.auditLog`。0.83.0 で 200件上限を外したので、
 * 品目数を大きく上回る操作数でも全件残る。
 * 上限があった頃のスナップショットや過去データ取込には auditLog が無い／欠けるため、
 * その場合は保存済みの `snapshot.participants`（品目ごとに最終入力者1人）へ落とす。
 */

import { isRecord } from '../composables/configShape.js'

type Rec = Record<string, unknown>
const recOf = (v: unknown): Rec | null => isRecord(v) ? v : null
const logOf = (snapshot: unknown): unknown[] => { const l = recOf(snapshot)?.auditLog; return Array.isArray(l) ? l : [] }
const listOf = (v: unknown): unknown[] => Array.isArray(v) ? v : []
/** 数量は数か文字（端末の記録・取込の記録）だけ読む。ほかは無いものとする */
const qtyOf = (v: unknown): number | string | null => (typeof v === 'number' || typeof v === 'string') ? v : null
const unitOf = (v: unknown): string => (v == null ? '' : String(v))

/** 参加者の1件（時系列） */
export interface ParticipantEntry { item: string; qty: number | string | null; unit: string; action: string | null; at: number | null; shared: boolean }
/** 参加者1人分の集計 */
export interface ParticipantStat {
  id: string; name: string; count: number; itemCount: number; sharedCount: number
  activeMs: number | null; totalValue: number | null; entries: ParticipantEntry[]; approximate?: boolean
}
/** 1品目の変更履歴の1件 */
export interface ItemHistoryEntry { id: unknown; action: unknown; qty: number | string | null; delta: unknown; unit: string; by: string; byId: string; at: number | null }

/** 数量を変える操作（品目名のある操作ログ） */
interface QtyOp extends Rec { action: string; ingredient: string }

// 数量を変える操作だけを「登録・変更」として数える。
// フラグ（あとで数える）や発注は棚卸の登録件数ではない。
const QTY_ACTIONS = new Set(['new', 'add', 'overwrite', 'remove', 'set'])

export function isQtyAction(action: unknown): action is string {
  return typeof action === 'string' && QTY_ACTIONS.has(action)
}

/**
 * 監査エントリの時刻を epoch ms へ揃える。
 * server を経由すると数値が文字列（"1700000000000"）で返ることがあり、
 * `new Date(その文字列)` は Invalid Date になる。ISO 文字列も受ける。
 */
export function toEpochMs(ts: unknown): number | null {
  if (typeof ts === 'number') return Number.isFinite(ts) ? ts : null
  if (typeof ts !== 'string' || ts === '') return null
  if (/^\d+$/.test(ts)) return Number(ts)
  const t = new Date(ts).getTime()
  return Number.isNaN(t) ? null : t
}

// 担当のキー・名前は文字にして読む（数の ID も同じ人として揃う）
const _key   = (e: Rec | null): string => e?.enteredById ? String(e.enteredById) : `name:${String(e?.enteredBy || '')}`
const _name  = (e: Rec | null): string => String(e?.enteredBy || '名前未設定')
const _isOp  = (e: unknown): e is QtyOp => isRecord(e) && isQtyAction(e.action) && typeof e.ingredient === 'string' && e.ingredient !== ''

/** 品目 → その品目を触った担当キーの集合 */
function _touchedBy(log: unknown[]): Map<unknown, Set<string>> {
  const map = new Map<unknown, Set<string>>()
  for (const raw of log) {
    const e = recOf(raw)
    if (!e || !isQtyAction(e.action)) continue
    let set = map.get(e.ingredient)
    if (!set) { set = new Set(); map.set(e.ingredient, set) }
    set.add(_key(e))
  }
  return map
}

/**
 * 参加者別の集計。件数の多い順。
 *
 * @returns [{ id, name, count, itemCount, sharedCount, activeMs, totalValue, entries }]
 *   count       … 登録・変更の操作件数（重複あり）
 *   itemCount   … 触った品目の数（重複なし）
 *   sharedCount … そのうち他の担当者も触った品目の数
 *   entries     … 時系列（古い順）。shared = 他の担当者も触った品目
 */
export function participantStats(snapshot: unknown): ParticipantStat[] {
  const log = logOf(snapshot)
  const ops = log.filter(_isOp)
  if (ops.length === 0) return _fromStoredParticipants(snapshot)

  const shared = _touchedBy(log)
  const priceOf = _priceMap(snapshot)
  const lastOwner = new Map<string, string>()   // 品目 → 最後に入力した担当キー
  for (const e of ops) lastOwner.set(e.ingredient, _key(e))

  interface Person { id: string; name: string; entries: ParticipantEntry[]; items: Set<string>; sharedItems: Set<string> }
  const byPerson = new Map<string, Person>()
  for (const e of ops) {
    const id = _key(e)
    let p = byPerson.get(id)
    if (!p) {
      p = { id, name: _name(e), entries: [], items: new Set(), sharedItems: new Set() }
      byPerson.set(id, p)
    }
    p.name = _name(e)   // 名前が途中で変わった場合は新しい方を採る
    const isShared = (shared.get(e.ingredient)?.size ?? 0) > 1
    p.entries.push({
      item:   e.ingredient,
      qty:    qtyOf(e.totalQty),
      unit:   unitOf(e.unit),
      action: e.action,
      at:     toEpochMs(e.timestamp),
      shared: isShared,
    })
    p.items.add(e.ingredient)
    if (isShared) p.sharedItems.add(e.ingredient)
  }

  const out: ParticipantStat[] = []
  for (const p of byPerson.values()) {
    p.entries.sort((a, b) => (a.at ?? 0) - (b.at ?? 0))
    const times = p.entries.map(e => e.at).filter((t): t is number => typeof t === 'number' && t > 0)
    let totalValue: number | null = null
    for (const item of p.items) {
      if (lastOwner.get(item) !== p.id) continue      // 金額は最終担当ぶんだけ
      const v = priceOf.get(item)
      if (v != null) totalValue = (totalValue ?? 0) + v
    }
    out.push({
      id: p.id,
      name: p.name,
      count: p.entries.length,
      itemCount: p.items.size,
      sharedCount: p.sharedItems.size,
      activeMs: times.length >= 2 ? Math.max(...times) - Math.min(...times) : null,
      totalValue,
      entries: p.entries,
    })
  }
  return out.sort((a, b) => b.count - a.count || a.name.localeCompare(b.name, 'ja'))
}

/** 品目 → 小計（金額の無い棚卸では空） */
function _priceMap(snapshot: unknown): Map<unknown, number> {
  const m = new Map<unknown, number>()
  for (const raw of listOf(recOf(snapshot)?.items)) {
    const it = recOf(raw)
    if (it?.subtotal != null) m.set(it.item, Number(it.subtotal))
  }
  return m
}

/** auditLog が無い古い履歴・過去データ取込用の落としどころ */
function _fromStoredParticipants(snapshot: unknown): ParticipantStat[] {
  return listOf(recOf(snapshot)?.participants).map((raw, i) => {
    const p = recOf(raw) ?? {}
    const entries: ParticipantEntry[] = listOf(p.items).map((itRaw) => {
      const it = recOf(itRaw) ?? {}
      return {
        item: String(it.item ?? ''), qty: qtyOf(it.qty), unit: unitOf(it.unit),
        action: null, at: toEpochMs(it.at), shared: false,
      }
    })
    const times = entries.map(e => e.at).filter((t): t is number => typeof t === 'number' && t > 0)
    return {
      id: `stored-${i}`,
      name: String(p.name || '名前未設定'),
      count: entries.length,
      itemCount: entries.length,
      sharedCount: 0,
      activeMs: times.length >= 2 ? Math.max(...times) - Math.min(...times) : null,
      totalValue: p.totalValue == null ? null : Number(p.totalValue),
      entries,
      approximate: true,   // 操作単位ではなく品目単位（重複を数えられていない）
    }
  })
}

/**
 * 1品目の変更履歴（新しい順）。品目一覧から選んだときに出す。
 * タイムスタンプでのベタ書きでは追いにくい「この品目に何が起きたか」を1画面にする。
 */
export function itemHistory(snapshot: unknown, item: unknown): ItemHistoryEntry[] {
  return logOf(snapshot)
    .map(recOf)
    .filter((e): e is Rec => e !== null && e.ingredient === item)
    .map(e => ({
      id: e.id,
      action: e.action,
      qty: qtyOf(e.totalQty),
      delta: e.delta ?? null,
      unit: unitOf(e.unit),
      by: _name(e),
      byId: _key(e),
      at: toEpochMs(e.timestamp),
    }))
    .sort((a, b) => (b.at ?? 0) - (a.at ?? 0))
}

/** 品目 → 触った担当者数。一覧で「複数人が触った品目」を色分けするのに使う */
export function sharedItemCounts(snapshot: unknown): Record<string, number> {
  const out: Record<string, number> = {}
  for (const [item, people] of _touchedBy(logOf(snapshot))) out[String(item)] = people.size
  return out
}
