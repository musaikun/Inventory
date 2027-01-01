import { serverNow, serverIso } from '../utils/clock.js'
import { reactive, computed, ref } from 'vue'
import { useConfig } from './useConfig.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { localDateKey } from '../utils/localDate.js'
import { sortByCategoryAndCode, categoryOrderOf } from '../services/snapshotView'
import { utcDateKey } from '../../../shared/dateKey.js'
import { isRecord } from './configShape.js'
import { mergeTabInventory } from './inventoryTabs.js'
import { TAB_ID } from '../utils/tabId.js'

// ── モジュールスコープ シングルトン ────────────────────────────────────────────
// 1品目の記録 { qty, unit, enteredBy, updatedAt, localEntry? }。端末・D1・ルームから来た値をそのまま持つので中身は unknown
//（数として使うところで Number で読む。JS の * と同じ読み方）
export type InventoryEntry = Record<string, unknown>
const inventory   = reactive<Record<string, InventoryEntry>>({})
const recountFlags = reactive<Record<string, unknown>>({})  // { [item]: { by, at } } 「あとで数える」フラグ（未入力品目にも立つ）
const entryLog    = reactive<string[]>([])   // 今日の入力順（初入力の順番を記録）
const completedAt = ref<string | null>(null)      // null=進行中, ISO文字列=完了済み
// 「未入力に戻した」品目と時刻 { [item]: ms }。D1 で別のブラウザの在庫と品目ごとに合わせるとき、
// 消した品目が他方の記録から生き返らないように一緒に送る
const removedAt   = reactive<Record<string, unknown>>({})
// 品目ごとの備考 { [item]: { text, by, at } }（User決定 2026-11-02）。棚卸・発注とも、そのセッションの中だけ。
// 「期限が近いので多めに」「奥にもう1箱あるかも」のような、数字にならないその回の事情を書く
// 中身は { text, by, at }。端末・D1・ルームから来るので unknown のまま持ち、読むところで絞る
const itemNotes   = reactive<Record<string, Record<string, unknown>>>({})
export const NOTE_MAX = 200

// ── 在庫ロード / セーブ ──────────────────────────────────────────────────────
// 同じブラウザの別のタブも同じ場所へ丸ごと書く。書く前に、別のタブの書いた分を取り込む（composables/inventoryTabs.ts）
let _openSession: () => unknown = () => null   // いま画面で開いている棚卸の ID（useInventoryPersist が渡す。無ければ取り込まない）
let _seenStamp = ''                            // 最後に読んだ・書いた版の印
let _writes = 0
export function setOpenSession(fn: () => unknown): void { _openSession = fn }

/** 在庫を端末へ書く。whole = 始め直し・完了。別のタブの分を取り込まず、別のタブにも取り込ませない */
function _save(whole = false): void {
  if (!whole) _absorb(_stored())
  _write(whole ? null : _openSession() ?? null)
}

function _stored(): string | null {
  try { return localStorage.getItem(STORAGE_KEYS.inventory) } catch { return null }
}

/** 別のタブが書いた在庫を取り込む。戻り値 = このタブの方に、そこに無い分があるか */
function _absorb(raw: string | null): boolean {
  const open = _openSession()
  if (!raw || !open || completedAt.value) return false
  let saved: unknown
  try { saved = JSON.parse(raw) } catch { return false }
  if (!isRecord(saved) || typeof saved['stamp'] !== 'string' || saved['stamp'] === _seenStamp) return false
  if (saved['sessionId'] !== open || saved['completedAt']) return false
  _seenStamp = saved['stamp']
  return mergeTabInventory({ data: inventory, recountFlags, removedAt, notes: itemNotes, entryLog }, saved)
}

/** 別のタブの書き込みを知ったとき・画面に戻ったとき・完了の直前に呼ぶ。raw = 届いた中身（無ければ端末から読む） */
export function absorbOtherTab(raw: string | null = _stored()): void {
  if (_absorb(raw)) _write(_openSession() ?? null)
}

function _write(sessionId: unknown): void {
  const stamp = `${TAB_ID}:${++_writes}`
  try {
    localStorage.setItem(STORAGE_KEYS.inventory, JSON.stringify({
      date:         localDateKey(),   // UTC だと日本時間の朝9時に日付が変わり、数えかけが捨てられる
      data:         { ...inventory },
      recountFlags: { ...recountFlags },
      entryLog:     [...entryLog],
      completedAt:  completedAt.value,
      removedAt:    { ...removedAt },
      notes:        { ...itemNotes },
      sessionId,
      stamp,
      savedAt:      serverNow(),
    }))
    _seenStamp = stamp
  } catch { /* 端末に保存できない・読めないときは諦める */ }
}

// 端末に残った在庫を読む。値の入れ物が崩れていたら（記録でない品目・文字でない入力順）その分だけ読まない
function _records(v: unknown): Record<string, Record<string, unknown>> {
  const out: Record<string, Record<string, unknown>> = {}
  if (isRecord(v)) for (const [k, x] of Object.entries(v)) if (isRecord(x)) out[k] = x
  return out
}
function _load(): void {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.inventory)
    if (!raw) return
    const parsed: unknown = JSON.parse(raw)
    if (!isRecord(parsed)) return
    const saved = parsed
    // 完了済みセッションは日付をまたいでも保持
    // 未完了かつ日付変更 → 当日分として再開しない（破棄）
    // 以前の版は UTC の日付で保存していたので、それも当日として読む
    const today = [localDateKey(), utcDateKey(Date.now())]
    if (!saved['completedAt'] && !today.includes(String(saved['date']))) return

    Object.assign(inventory, _records(saved['data']))
    if (isRecord(saved['recountFlags'])) Object.assign(recountFlags, saved['recountFlags'])
    const log = saved['entryLog']
    if (Array.isArray(log) && log.length > 0) {
      entryLog.splice(0, entryLog.length, ...log.filter((x): x is string => typeof x === 'string'))
    }
    const done = saved['completedAt']
    completedAt.value = typeof done === 'string' ? done : null
    if (isRecord(saved['removedAt'])) Object.assign(removedAt, saved['removedAt'])
    Object.assign(itemNotes, _records(saved['notes']))
    if (typeof saved['stamp'] === 'string') _seenStamp = saved['stamp']
  } catch { /* 端末に保存できない・読めないときは諦める */ }
}

_load()

/** 未入力に戻した品目と時刻（D1 へ送る用） */
export function getRemovedAt(): Record<string, unknown> { return { ...removedAt } }

/** 品目の備考の一覧（読み取り用のリアクティブ。text が空のものは消した備考。画面は useInventory() の itemNotes で読む。テストが中身を確かめる） */
export const itemNotesState = itemNotes

/**
 * 備考を入れる。空なら消す。at は書いた時刻（別の端末・D1 と合わせるとき新しい方を採る）。
 * 戻り値 = 変わったか
 */
export function applyNote(item: string, text: unknown, by: unknown = '', at: unknown = serverNow()): boolean {
  if (completedAt.value || !item) return false
  const t = String(text ?? '').trim().slice(0, NOTE_MAX)
  const cur = itemNotes[item]
  if (cur && Number(cur['at'] ?? 0) > Number(at)) return false
  if (!t && !cur?.['text']) return false
  if (cur?.['text'] === t) return false
  // 消した備考は空文字で残す。D1 で別のブラウザの古い備考と合わせたとき生き返らないように
  itemNotes[item] = { text: t, by, at }
  _save()
  return true
}

/** 備考をまとめて合わせる（D1・ルーム・下書きから）。品目ごとに新しい方 */
export function mergeNotes(notes: unknown): void {
  if (completedAt.value || !isRecord(notes)) return
  let changed = false
  for (const [item, n] of Object.entries(notes)) {
    if (!isRecord(n) || typeof n['text'] !== 'string') continue
    const cur = itemNotes[item]
    if (cur && Number(cur['at'] ?? 0) >= Number(n['at'] ?? 0)) continue
    itemNotes[item] = { text: n['text'].slice(0, NOTE_MAX), by: n['by'] ?? '', at: n['at'] ?? serverNow() }
    changed = true
  }
  if (changed) _save()
}

// ── リモート同期用（useSync から呼ばれる）────────────────────────────────────
/**
 * 他デバイスからの品目更新を適用（ブロードキャストしない・entryLog に追加しない）
 * useSync.js が setInventoryCallbacks 経由で登録し呼び出す
 */
export function applyRemoteUpdate(ingredient: string, qty: unknown, unit: unknown, enteredBy: unknown = '', updatedAt: unknown = serverNow()): void {
  if (completedAt.value) return  // 完了済みはリモート更新を受け付けない
  inventory[ingredient] = { qty, unit: unit ?? '', enteredBy, updatedAt }
  delete removedAt[ingredient]
  _save()
}

/**
 * 他デバイスからの品目削除を適用（ブロードキャストしない）
 */
export function applyRemoteRemove(ingredient: string, at: unknown = serverNow()): void {
  if (completedAt.value) return  // 完了済みはリモート削除を受け付けない
  delete inventory[ingredient]
  removedAt[ingredient] = at
  _save()
}

/**
 * D1 に永続化された進行中在庫を一括適用（端末復旧用）。
 * ローカルを D1 の内容で置き換える。完了済みセッションには適用しない。
 */
export function applyPersistedInventory(inv: unknown, flags: unknown): void {
  if (completedAt.value) return
  const rows = _records(inv)
  for (const k of Object.keys(inventory))    delete inventory[k]
  Object.assign(inventory, rows)
  for (const k of Object.keys(recountFlags)) delete recountFlags[k]
  if (isRecord(flags)) Object.assign(recountFlags, flags)
  entryLog.splice(0, entryLog.length, ...Object.keys(rows))
  for (const k of Object.keys(removedAt)) delete removedAt[k]
  _save()
}

/**
 * 他デバイスからの「あとで数える」フラグ更新を適用（ブロードキャストしない）
 */
export function applyRemoteRecountFlag(item: string, on: unknown, by: unknown = '', at: unknown = serverNow()): void {
  if (completedAt.value) return
  if (on) recountFlags[item] = { by, at }
  else    delete recountFlags[item]
  _save()
}

// アカウント切替時のローカル全消去（当日の棚卸データ）。
export function resetLocalData(): void {
  for (const k of Object.keys(inventory))    delete inventory[k]
  for (const k of Object.keys(recountFlags)) delete recountFlags[k]
  entryLog.splice(0, entryLog.length)
  completedAt.value = null
  for (const k of Object.keys(removedAt)) delete removedAt[k]
  for (const k of Object.keys(itemNotes)) delete itemNotes[k]
  try { localStorage.removeItem(STORAGE_KEYS.inventory) } catch { /* 端末に保存できない・読めないときは諦める */ }
}

// ── Public API ────────────────────────────────────────────────────────────────
/** 状態と、使う他の composable */
function _inventorySetup() {
  const { config } = useConfig()

  const isCompleted = computed(() => completedAt.value !== null)
  const filledCount = computed(() => Object.keys(inventory).length)

  const totalValue = computed(() => {
    if (!config.prices || Object.keys(config.prices).length === 0) return null
    let total = 0
    let hasPrices = false
    for (const [item, entry] of Object.entries(inventory)) {
      const price = config.prices[item]
      if (price != null) {
        total += Number(entry['qty']) * Number(price)
        hasPrices = true
      }
    }
    return hasPrices ? Math.round(total) : null
  })
  return {
    config, isCompleted, filledCount, totalValue,
  }
}
type InventoryAx = ReturnType<typeof _inventorySetup>

function setItem(ingredient: string, qty: number, unit: unknown, add = false, enteredBy: unknown = ''): void {
  const existing = inventory[ingredient]
  const isNew    = !existing
  const rawQty   = add && existing ? Number(existing['qty']) + qty : qty
  const finalQty = Math.round(rawQty * 10000) / 10000
  inventory[ingredient] = { qty: finalQty, unit, enteredBy, updatedAt: serverNow(), localEntry: true }
  delete removedAt[ingredient]
  if (isNew) entryLog.push(ingredient)
  _save()
}

function updateQty(ax: InventoryAx, ingredient: string, qty: unknown, unit: unknown, enteredBy: unknown = ''): void {
  const cur = inventory[ingredient]
  if (cur) {
    cur['qty']       = qty
    cur['updatedAt'] = serverNow()
    if (enteredBy) cur['enteredBy'] = enteredBy
  } else {
    inventory[ingredient] = { qty, unit: unit || ax.config.units?.[ingredient] || '', enteredBy, updatedAt: serverNow() }
    entryLog.push(ingredient)
  }
  delete removedAt[ingredient]
  _save()
}

function removeItem(ingredient: string): void {
  delete inventory[ingredient]
  removedAt[ingredient] = serverNow()
  _save()
}

/** 「あとで数える」フラグを立てる/外す。未入力品目にも立てられる。 */
function setRecountFlag(item: string, on: unknown, by: unknown = ''): void {
  if (completedAt.value) return
  if (on) recountFlags[item] = { by, at: serverNow() }
  else    delete recountFlags[item]
  _save()
}

/** 棚卸を完了としてマーク。読み取り専用になる。スナップショット保存は呼び出し元（App.vue）で行う。 */
function completeSession(): void {
  completedAt.value = serverIso()
  _save(true)
}

// 完了マークを外して入力可能へ戻す関数（reopenSession）は廃止した（DATA-001 / 第2セッション §1）。
// 完了済みを端末側で「進行中」へ戻すと、次にホームを押したときに markActive() が
// `status:'active'` をサーバーへ送り、確定済みの completed を巻き戻す。
// 完了に失敗した場合は完了マークを付けないので、そもそも戻す必要が無い。

/** 新規棚卸を開始（現セッションをクリア） */
function reset(): void {
  Object.keys(inventory).forEach(k => delete inventory[k])
  Object.keys(recountFlags).forEach(k => delete recountFlags[k])
  entryLog.splice(0, entryLog.length)
  completedAt.value = null
  Object.keys(removedAt).forEach(k => delete removedAt[k])
  Object.keys(itemNotes).forEach(k => delete itemNotes[k])
  _save(true)
}

function exportCSV(ax: InventoryAx): string {
  // CSVフォーミュラインジェクション対策
  function csvSafe(val: unknown): unknown {
    if (typeof val !== 'string' || val === '') return val
    return /^[=+\-@|]/.test(val) ? `'${val}` : val
  }

  const date   = localDateKey()
  // 読み込んだ情報を全て出力（復元で往復できるフラット形式）
  const header = '日付,商品コード,品目名,カテゴリ,単位,入数,前月実績,数量,単価,在庫金額'
  const rows = [header]

  // ジャンル順（ホームと同じ）→ 商品コード順（User指示 2026-10-02）
  const orderedItems = sortByCategoryAndCode([
    ...ax.config.order,
    ...Object.keys(inventory).filter(k => !ax.config.order.includes(k)),
  ], { categories: ax.config.categories, codes: ax.config.codes, categoryOrder: categoryOrderOf(ax.config) })

  let grandTotal  = 0
  let hasAnyPrice = false

  orderedItems.forEach(item => {
    const e         = inventory[item] ?? null
    const unit      = csvSafe(e?.['unit'] ?? ax.config.units?.[item] ?? '')
    const code      = csvSafe(ax.config.codes?.[item] ?? '')
    const category  = csvSafe(ax.config.categories?.[item] ?? '')
    const lot       = csvSafe(ax.config.lotSizes?.[item] ?? '')
    const prev      = csvSafe(ax.config.prevMonths?.[item] ?? '')
    const safeItem  = csvSafe(item)
    const unitPrice = ax.config.prices?.[item]
    const subtotal  = (e && unitPrice != null) ? Math.round(Number(e['qty']) * Number(unitPrice)) : ''
    if (typeof subtotal === 'number') { grandTotal += subtotal; hasAnyPrice = true }
    const qty = e != null ? e['qty'] : ''
    rows.push(`"${date}","${code}","${safeItem}","${category}","${unit}","${lot}","${prev}",${qty},${unitPrice ?? ''},${subtotal}`)
  })

  if (hasAnyPrice) {
    rows.push(`"${date}","","【合計】","","","","",,,${grandTotal}`)
  }

  return rows.join('\r\n')
}

export function useInventory() {
  const ax = _inventorySetup()
  const bind = <A extends unknown[], R>(f: (ax: InventoryAx, ...a: A) => R) => (...a: A): R => f(ax, ...a)
  return {
    inventory, recountFlags, filledCount: ax.filledCount, totalValue: ax.totalValue, itemNotes, isCompleted: ax.isCompleted, completedAt,
    entryLog, setItem, updateQty: bind(updateQty), removeItem, setRecountFlag, reset, exportCSV: bind(exportCSV), completeSession,
  }
}
