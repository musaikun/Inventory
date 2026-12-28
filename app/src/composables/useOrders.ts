import { serverIso } from '../utils/clock.js'
import { localDateKey } from '../utils/localDate.js'
import { reactive, ref, toRaw } from 'vue'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { postOrderStock } from '../services/orderLearning.js'
import { effectiveLot } from '../services/lot.js'
import { itemIdOf } from './useConfig.js'
import { isRecord } from './configShape.js'

// 発注レコード（フロー）。棚卸スナップショット（残高）とは別倉庫。
// 1レコード = { id, date, supplier, axis, sessionId, savedAt, lines:[{ item, qty, unit, stock, lot, postStock, excluded }] }
// stock=発注時の現在在庫 / lot=入数(数値) / postStock=発注後在庫（学習対象）/ excluded=学習除外。
// supplier/axis は「仕入先」や「場所」など、グルーピングに使った軸の値と名前。
// 持っている記録は端末・D1 から来た値もそのまま持つ（中身は unknown。読むところで絞る）
export type OrderRecord = Record<string, unknown>
/** 発注の1行の入力（画面・下書きから） */
export interface OrderLineInput { item?: unknown, itemId?: unknown, qty?: unknown, unit?: unknown, stock?: unknown, lot?: unknown, excluded?: unknown }
/** 記録する1行（_cleanLines が作る） */
export interface OrderLine {
  item: string
  itemId?: unknown
  qty: number
  unit: unknown
  stock: number | null
  lot: ReturnType<typeof effectiveLot>
  postStock: number | null
  excluded: boolean
}
/** 発注を記録するときに渡すもの */
export interface OrderInput { id?: string, supplier?: string, axis?: string, date?: string | null, sessionId?: unknown, lines?: readonly OrderLineInput[] }

const _data = reactive<{ list: OrderRecord[] }>({ list: [] })
const _str = (v: unknown): string => (typeof v === 'string' ? v : '')
// 読み出しは素のデータ（toRaw）で返し、変更の検知は _rev（版数）で行う。
// 分析・仕入れの計算は全品目×全記録を読むので、リアクティブの Proxy 越しだと約20倍遅い
// （品目357×棚卸40回で 仕入れの発注基準 2〜5秒 → 0.1〜0.2秒）。
// 書き換えは必ず _persist（またはリセット）を通るので、そこで _rev を進める。
const _rev = ref(0)

// 端末に残った記録。記録（オブジェクト）でないものは読まない
const _records = (v: unknown[]): OrderRecord[] => v.filter(isRecord)
function _load(): void {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.orders)
    if (raw) {
      const parsed: unknown = JSON.parse(raw)
      if (Array.isArray(parsed)) _data.list = _records(parsed)
      else if (isRecord(parsed) && Array.isArray(parsed['list'])) _data.list = _records(parsed['list'])
    }
  } catch { /* 端末に保存できない・読めないときは諦める */ }
}

function _persist(): void {
  _rev.value++
  try { localStorage.setItem(STORAGE_KEYS.orders, JSON.stringify(_data.list)) } catch { /* 端末に保存できない・読めないときは諦める */ }
}

_load()

// アカウント切替時のローカル全消去（発注レコード）。
export function resetLocalData(): void {
  _data.list = []
  _rev.value++
  try { localStorage.removeItem(STORAGE_KEYS.orders) } catch { /* 端末に保存できない・読めないときは諦める */ }
}

function _today(): string { return localDateKey() }   // UTC だと日本時間の朝9時まで前日になる
function _uid(): string { return 'o_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7) }

// 品目名が文字で、数が 0 より大きい行だけ残す（品目名が無い行は前も落としていた）
function _cleanLines(lines: readonly OrderLineInput[] | null | undefined): OrderLine[] {
  const out: OrderLine[] = []
  for (const l of lines || []) {
    const item = l.item
    const qty   = Number(l.qty)
    if (typeof item !== 'string' || !item || !Number.isFinite(qty) || qty <= 0) continue
    const stock = (l.stock == null || l.stock === '') ? null : Number(l.stock)
    const lot   = effectiveLot(l.lot)
    out.push({
      item,
      itemId: l.itemId || itemIdOf(item),   // 品目の変わらない ID（ITEM-001 I-2）
      qty,
      unit:      l.unit || '',
      stock:     stock !== null && Number.isFinite(stock) ? stock : null,
      lot,
      postStock: stock == null ? null : postOrderStock(stock, qty, lot),
      excluded:  !!l.excluded,
    })
  }
  return out
}

export function useOrders() {
  /**
   * 発注を記録する。qty>0 の行だけ保存。
   * 戻り値は保存したレコード（有効行が無ければ null）
   */
  function saveOrder({ supplier = '', axis = '', date = null, sessionId = null, lines = [] }: OrderInput = {}) {
    const cleanLines = _cleanLines(lines)
    if (cleanLines.length === 0) return null
    const rec = {
      id:        _uid(),
      date:      date || _today(),
      supplier:  supplier || '',
      axis:      axis || '',
      sessionId: sessionId || null,
      savedAt:   serverIso(),
      lines:     cleanLines,
    }
    _data.list.push(rec)
    _persist()
    return rec
  }

  /**
   * 指定 id の発注レコードを差し替え（無ければ追加）。進行中発注をセッション単位で
   * 1 レコードに集約する用途。有効行が 0 になったら削除する。
   */
  function upsertOrder({ id, supplier = '', axis = '', date = null, sessionId = null, lines = [] }: OrderInput = {}) {
    if (!id) return null
    const cleanLines = _cleanLines(lines)
    const i = _data.list.findIndex(o => o['id'] === id)
    if (cleanLines.length === 0) {
      if (i >= 0) { _data.list.splice(i, 1); _persist() }
      return null
    }
    const rec = {
      id,
      date:      date || _today(),
      supplier:  supplier || '',
      axis:      axis || '',
      sessionId: sessionId || null,
      savedAt:   serverIso(),
      lines:     cleanLines,
    }
    if (i >= 0) _data.list.splice(i, 1, rec)
    else        _data.list.push(rec)
    _persist()
    return rec
  }

  /** 全発注を新しい順（date desc, savedAt desc）で返す */
  function getOrders(): OrderRecord[] {
    void _rev.value
    return [...toRaw(_data.list)].sort((a, b) =>
      _str(b['date']).localeCompare(_str(a['date'])) || _str(b['savedAt']).localeCompare(_str(a['savedAt']))
    )
  }

  /** 指定月（YYYY-MM）の発注 */
  function getOrdersByMonth(monthKey: string): OrderRecord[] {
    return getOrders().filter(o => _str(o['date']).slice(0, 7) === monthKey)
  }

  /** 発注を削除 */
  function deleteOrder(id: unknown): void {
    const i = _data.list.findIndex(o => o['id'] === id)
    if (i >= 0) { _data.list.splice(i, 1); _persist() }
  }

  /**
   * 指定 supplier の最新発注から「品目→数量」を返す（次回発注の目安用）。
   * supplier 未指定なら全発注を横断して品目ごとの直近数量。
   */
  function getLastOrderQty(supplier: string | null = null): Record<string, unknown> {
    const orders = getOrders()  // 新しい順
    const map: Record<string, unknown> = {}
    for (const o of orders) {
      if (supplier != null && o['supplier'] !== supplier) continue
      const lines = o['lines']
      if (!Array.isArray(lines)) continue
      for (const l of lines) {
        if (!isRecord(l)) continue
        const item = String(l['item'])
        if (!(item in map)) map[item] = l['qty']   // 新しい順なので最初に見たものが直近
      }
    }
    return map
  }

  /**
   * D1 等から取得した発注配列をローカルへ反映（id で重複排除）。
   * 同じ id でも向こうの方が新しければ差し替える。発注は1セッション=1レコードを
   * 入力のたびに書き直すので、先に途中の版を持っている端末は、捨てると古いまま残る。
   */
  function applyRemoteOrders(orders: unknown): void {
    if (!Array.isArray(orders)) return
    const at = new Map(_data.list.map((o, i) => [o['id'], i]))
    let changed = false
    for (const o of orders) {
      if (!isRecord(o) || !o['id']) continue
      const i = at.get(o['id'])
      if (i == null) { at.set(o['id'], _data.list.length); _data.list.push(o); changed = true; continue }
      if (_str(o['savedAt']) > _str(_data.list[i]?.['savedAt'])) { _data.list.splice(i, 1, o); changed = true }
    }
    if (changed) _persist()
  }

  /**
   * 学習イベント配列 [{ item, date, postStock, excluded }] を返す。
   * orderLearning.parLevel にそのまま渡せる。postStock が無い行（在庫未入力）は除く。
   */
  function getLearningEvents(): { item: unknown, date: unknown, postStock: number, excluded: boolean }[] {
    const events: { item: unknown, date: unknown, postStock: number, excluded: boolean }[] = []
    for (const o of _data.list) {
      const lines = o['lines']
      if (!Array.isArray(lines)) continue
      for (const l of lines) {
        if (!isRecord(l) || l['postStock'] == null || !Number.isFinite(Number(l['postStock']))) continue
        events.push({ item: l['item'], date: o['date'], postStock: Number(l['postStock']), excluded: !!l['excluded'] })
      }
    }
    return events
  }

  return { saveOrder, upsertOrder, getOrders, getOrdersByMonth, deleteOrder, getLastOrderQty, applyRemoteOrders, getLearningEvents }
}
