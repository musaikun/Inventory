// 品目・在庫の「そのまま入出庫」（User決定 2026-12-03）: 行の＋−・テンキーで下書きを作り、下の帯の「記録」で入庫・出庫に残す。
// 下書きは記録するまで端末に残す（別のアプリへ行って戻っても消えない）。発注から入れた分は発注 ID を付けて入庫済みにする。
import { ref, computed, watch, onUnmounted, type Ref } from 'vue'
import { bump, draftRecords, draftLabel } from '../services/stockAdjust.js'
import { packOf } from '../services/packUnits.js'
import { lastDateKind } from '../services/stockDates.js'
import { deliveryLinesFromOrder, unreflectedOrders, type MovementInput } from './useMovements.js'
import { useOrders } from './useOrders.js'
import { deviceName, actorId } from './useDeviceId.js'
import { shopCode } from './useStore'
import { localDateKey } from '../utils/localDate.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { isRecord } from './configShape'

export interface DraftLine { qty: number; lotDate?: string; lotKind?: string; [k: string]: unknown }
export type Draft = Record<string, DraftLine>
export interface DraftOrder { id: string; label: string }
interface Options {
  config: Parameters<typeof packOf>[1] & { order: string[] }
  allItems: Ref<string[]>
  moves: Ref<unknown[]>
  stockOf: (item: string) => number | null
  unitOf: (item: string) => string
  canMoveMode: Ref<boolean>
  canAdjust: () => boolean
  toMoveMode: () => void
  saveMovement: (rec: MovementInput) => Record<string, unknown> | null | undefined
  voidMovement: (id: string) => unknown
  send: (rec: unknown) => void
}

function linesOf(v: Record<string, unknown>): Draft {
  const out: Draft = {}
  for (const [k, l] of Object.entries(v)) if (isRecord(l) && typeof l.qty === 'number') out[k] = { ...l, qty: l.qty }
  return out
}

function loadDraft(): { lines: Draft; date?: string; note?: string; order?: DraftOrder | null } | null {
  try {
    const d: unknown = JSON.parse(localStorage.getItem(STORAGE_KEYS.stockAdjust) || 'null')
    if (isRecord(d) && isRecord(d.lines) && d.shop === (shopCode.value || '')) {
      return {
        lines: linesOf(d.lines),
        date: typeof d.date === 'string' ? d.date : undefined,
        note: typeof d.note === 'string' ? d.note : undefined,
        order: isRecord(d.order) && typeof d.order.id === 'string' ? { id: d.order.id, label: String(d.order.label ?? '') } : null,
      }
    }
  } catch { /* 読めなければ空から */ }
  return null
}

const mdOf = (d: string | undefined): string => (d ? `${Number(d.slice(5, 7))}/${Number(d.slice(8, 10))}` : '')

/** 状態と、使う他の composable */
function _stockDraftSetup(o: Options) {
  // 動くたびに変わる値（画面には出さない）。関数どうしで同じものを読み書きする
  const lv: { flashT: ReturnType<typeof setTimeout> | undefined, recT: ReturnType<typeof setTimeout> | undefined } = {
    flashT: undefined, recT: undefined,
  }
  const { config } = o
  // 入出庫の＋−の単位（個で・ケースで）。前に使った方を覚える（端末ごと）
  const MOVE_UNIT_KEY = STORAGE_KEYS.moveUnit
  const moveUnit = ref<'unit' | 'case'>((() => { try { return localStorage.getItem(MOVE_UNIT_KEY) === 'case' ? 'case' : 'unit' } catch { return 'unit' } })())
  const hasCaseItems = computed(() => o.allItems.value.some(i => packOf(i, config).caseSize > 1))
  const d0 = loadDraft()
  const draft = ref<Draft>(d0?.lines ?? {})
  const draftDate = ref(d0?.date || localDateKey())
  const draftNote = ref(d0?.note || '')
  const draftOrder = ref<DraftOrder | null>(d0?.order ?? null)   // 発注から入れた（入庫の記録に発注 ID を付け、反映済みにする）
  const hasDraft = computed(() => Object.keys(draft.value).length > 0)

  const fmtDelta = (q: number): string => `${q > 0 ? '+' : '−'}${Math.abs(q)}`
  // 発注から入庫（以前は入出庫の画面の「入庫へ」・D-050）: 直近30日でまだ入庫していない発注を、下書きに入れる
  const { getOrders } = useOrders()
  // 発注は記録のまま持ち、ID・日付・業者だけ文字のときに読む
  const pendingOrder = computed(() => {
    const r = o.canMoveMode.value && !hasDraft.value ? unreflectedOrders(getOrders(), o.moves.value, 30)[0] : undefined
    const s = (v: unknown) => (typeof v === 'string' ? v : undefined)
    return r && typeof r.id === 'string' ? { ...r, id: r.id, date: s(r.date), supplier: s(r.supplier) } : null
  })
  // 記録したあと: 変えた品目を少しの間だけ色で示す・数秒「元に戻す」
  const flash = ref<Record<string, 'in' | 'out'>>({})
  const recMsg = ref<{ text: string; ids: string[] } | null>(null)
  return {
    o, config, MOVE_UNIT_KEY, moveUnit, hasCaseItems, d0, draft, draftDate, draftNote, draftOrder, hasDraft, fmtDelta, getOrders,
    pendingOrder, flash, recMsg, lv,
  }
}
type StockDraftAx = ReturnType<typeof _stockDraftSetup>

function setMoveUnit(ax: StockDraftAx, u: 'unit' | 'case'): void { ax.moveUnit.value = u; try { localStorage.setItem(ax.MOVE_UNIT_KEY, u) } catch { /* 端末に保存できない・読めないときは諦める */ } }

// ＋−1回で動く数（在庫の単位）。ケースで: ケースのある品目は1ケース、無い品目は1
function stepOfItem(ax: StockDraftAx, item: string): number { const c = packOf(item, ax.config).caseSize; return ax.moveUnit.value === 'case' && c > 1 ? c : 1 }

// ＋で入れた品目には、前にその品目で仕入れ日を使っていれば今日（記録の日付）を付ける。期限はテンキーで
function autoLot(ax: StockDraftAx, item: string): { lotDate: string; lotKind: 'buy' } | null {
  if (ax.draft.value[item]?.lotDate) return null
  return lastDateKind(item, ax.o.moves.value) === 'buy' ? { lotDate: ax.draftDate.value, lotKind: 'buy' } : null
}

function onStep(ax: StockDraftAx, item: string, dir: number): void {
  if (!ax.o.canAdjust()) return
  ax.draft.value = bump(ax.draft.value, item, dir * stepOfItem(ax, item), dir > 0 ? autoLot(ax, item) : null)
}

function draftAfter(ax: StockDraftAx, item: string): number | null {
  const d = ax.draft.value[item]?.qty ?? 0, st = ax.o.stockOf(item)
  return st == null ? null : Math.round((st + d) * 1000) / 1000
}

// ケースで入れているときは、ケースで割り切れる分を「+2ケース」と出す
function deltaLabel(ax: StockDraftAx, item: string, q: number): string {
  const c = packOf(item, ax.config).caseSize, a = Math.abs(q)
  if (ax.moveUnit.value === 'case' && c > 1 && a % c === 0) return `${q > 0 ? '+' : '−'}${a / c}${packOf(item, ax.config).caseName}（${a}${ax.o.unitOf(item)}）`
  return `${ax.fmtDelta(q)}${ax.o.unitOf(item)}`
}

function clearDraft(ax: StockDraftAx): void { ax.draft.value = {}; ax.draftNote.value = ''; ax.draftOrder.value = null }

function importOrder(ax: StockDraftAx, rec: Record<string, unknown>): void {
  if (typeof rec.id !== 'string') return   // 発注は記録のまま受ける（業務の画面からも渡る）
  const ord = { id: rec.id, date: typeof rec.date === 'string' ? rec.date : undefined, supplier: typeof rec.supplier === 'string' ? rec.supplier : undefined }
  const lines: { item: string; qty: number }[] = deliveryLinesFromOrder(rec)
  if (!lines.length) return
  ax.o.toMoveMode()
  let d = ax.draft.value
  for (const l of lines) d = bump(d, l.item, l.qty, autoLot(ax, l.item))
  ax.draft.value = d
  const label = `${mdOf(ord.date)} ${ord.supplier || ''}`.trim()
  ax.draftOrder.value = { id: ord.id, label }
  if (!ax.draftNote.value) ax.draftNote.value = `${mdOf(ord.date)}発注分の納品`
}

function recordDraft(ax: StockDraftAx): void {
  if (!ax.hasDraft.value || !ax.o.canMoveMode.value) return
  const label = draftLabel(ax.draft.value)
  const marks = Object.fromEntries(Object.entries(ax.draft.value).map(([k, v]) => [k, v.qty > 0 ? 'in' : 'out'] as const))
  const ids: string[] = []
  for (const r of draftRecords(ax.draft.value, { unitOf: ax.o.unitOf, order: ax.config.order })) {
    const rec = ax.o.saveMovement({ type: r.type, date: ax.draftDate.value, note: ax.draftNote.value, orderId: r.type === 'in' ? ax.draftOrder.value?.id ?? null : null, by: deviceName.value || '', byId: actorId(), lines: r.lines })
    if (rec) { if (typeof rec.id === 'string') ids.push(rec.id); ax.o.send(rec) }
  }
  ax.draft.value = {}; ax.draftNote.value = ''; ax.draftOrder.value = null; ax.draftDate.value = localDateKey()
  ax.flash.value = marks
  clearTimeout(ax.lv.flashT); ax.lv.flashT = setTimeout(() => { ax.flash.value = {} }, 3000)
  ax.recMsg.value = { text: `${label}を記録しました`, ids }
  clearTimeout(ax.lv.recT); ax.lv.recT = setTimeout(() => { ax.recMsg.value = null }, 6000)
}

function undoRecord(ax: StockDraftAx): void {
  for (const id of ax.recMsg.value?.ids ?? []) ax.o.send(ax.o.voidMovement(id))
  ax.recMsg.value = null; ax.flash.value = {}
  clearTimeout(ax.lv.recT)
}

export function useStockDraft(...args: Parameters<typeof _stockDraftSetup>) {
  const ax = _stockDraftSetup(...args)
  const bind = <A extends unknown[], R>(f: (ax: StockDraftAx, ...a: A) => R) => (...a: A): R => f(ax, ...a)
  // 別のアプリへ行って戻っても消えないように、記録するまで端末に残す
  watch([ax.draft, ax.draftDate, ax.draftNote, ax.draftOrder], () => {
    try {
      if (Object.keys(ax.draft.value).length) localStorage.setItem(STORAGE_KEYS.stockAdjust, JSON.stringify({ shop: shopCode.value || '', date: ax.draftDate.value, note: ax.draftNote.value, order: ax.draftOrder.value, lines: ax.draft.value }))
      else localStorage.removeItem(STORAGE_KEYS.stockAdjust)
    } catch { /* 残せなくても今は動く */ }
  }, { deep: true })
  onUnmounted(() => { clearTimeout(ax.lv.flashT); clearTimeout(ax.lv.recT) })
  return {
    moveUnit: ax.moveUnit, setMoveUnit: bind(setMoveUnit), hasCaseItems: ax.hasCaseItems, stepOfItem: bind(stepOfItem), draft: ax.draft,
    draftDate: ax.draftDate, draftNote: ax.draftNote, draftOrder: ax.draftOrder, hasDraft: ax.hasDraft, onStep: bind(onStep),
    draftAfter: bind(draftAfter), fmtDelta: ax.fmtDelta, deltaLabel: bind(deltaLabel), clearDraft: bind(clearDraft),
    pendingOrder: ax.pendingOrder, importOrder: bind(importOrder), mdOf, flash: ax.flash, recMsg: ax.recMsg, recordDraft: bind(recordDraft),
    undoRecord: bind(undoRecord),
  }
}
