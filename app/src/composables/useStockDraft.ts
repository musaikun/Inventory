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

export function useStockDraft(o: Options) {
  const { config } = o
  // 入出庫の＋−の単位（個で・ケースで）。前に使った方を覚える（端末ごと）
  const MOVE_UNIT_KEY = STORAGE_KEYS.moveUnit
  const moveUnit = ref<'unit' | 'case'>((() => { try { return localStorage.getItem(MOVE_UNIT_KEY) === 'case' ? 'case' : 'unit' } catch { return 'unit' } })())
  function setMoveUnit(u: 'unit' | 'case'): void { moveUnit.value = u; try { localStorage.setItem(MOVE_UNIT_KEY, u) } catch { /* 端末に保存できない・読めないときは諦める */ } }
  const hasCaseItems = computed(() => o.allItems.value.some(i => packOf(i, config).caseSize > 1))
  // ＋−1回で動く数（在庫の単位）。ケースで: ケースのある品目は1ケース、無い品目は1
  function stepOfItem(item: string): number { const c = packOf(item, config).caseSize; return moveUnit.value === 'case' && c > 1 ? c : 1 }

  const d0 = loadDraft()
  const draft = ref<Draft>(d0?.lines ?? {})
  const draftDate = ref(d0?.date || localDateKey())
  const draftNote = ref(d0?.note || '')
  const draftOrder = ref<DraftOrder | null>(d0?.order ?? null)   // 発注から入れた（入庫の記録に発注 ID を付け、反映済みにする）
  // 別のアプリへ行って戻っても消えないように、記録するまで端末に残す
  watch([draft, draftDate, draftNote, draftOrder], () => {
    try {
      if (Object.keys(draft.value).length) localStorage.setItem(STORAGE_KEYS.stockAdjust, JSON.stringify({ shop: shopCode.value || '', date: draftDate.value, note: draftNote.value, order: draftOrder.value, lines: draft.value }))
      else localStorage.removeItem(STORAGE_KEYS.stockAdjust)
    } catch { /* 残せなくても今は動く */ }
  }, { deep: true })
  const hasDraft = computed(() => Object.keys(draft.value).length > 0)

  // ＋で入れた品目には、前にその品目で仕入れ日を使っていれば今日（記録の日付）を付ける。期限はテンキーで
  function autoLot(item: string): { lotDate: string; lotKind: 'buy' } | null {
    if (draft.value[item]?.lotDate) return null
    return lastDateKind(item, o.moves.value) === 'buy' ? { lotDate: draftDate.value, lotKind: 'buy' } : null
  }
  function onStep(item: string, dir: number): void {
    if (!o.canAdjust()) return
    draft.value = bump(draft.value, item, dir * stepOfItem(item), dir > 0 ? autoLot(item) : null)
  }
  function draftAfter(item: string): number | null {
    const d = draft.value[item]?.qty ?? 0, st = o.stockOf(item)
    return st == null ? null : Math.round((st + d) * 1000) / 1000
  }
  const fmtDelta = (q: number): string => `${q > 0 ? '+' : '−'}${Math.abs(q)}`
  // ケースで入れているときは、ケースで割り切れる分を「+2ケース」と出す
  function deltaLabel(item: string, q: number): string {
    const c = packOf(item, config).caseSize, a = Math.abs(q)
    if (moveUnit.value === 'case' && c > 1 && a % c === 0) return `${q > 0 ? '+' : '−'}${a / c}${packOf(item, config).caseName}（${a}${o.unitOf(item)}）`
    return `${fmtDelta(q)}${o.unitOf(item)}`
  }
  function clearDraft(): void { draft.value = {}; draftNote.value = ''; draftOrder.value = null }

  // 発注から入庫（以前は入出庫の画面の「入庫へ」・D-050）: 直近30日でまだ入庫していない発注を、下書きに入れる
  const { getOrders } = useOrders()
  // 発注は記録のまま持ち、ID・日付・業者だけ文字のときに読む
  const pendingOrder = computed(() => {
    const r = o.canMoveMode.value && !hasDraft.value ? unreflectedOrders(getOrders(), o.moves.value, 30)[0] : undefined
    const s = (v: unknown) => (typeof v === 'string' ? v : undefined)
    return r && typeof r.id === 'string' ? { ...r, id: r.id, date: s(r.date), supplier: s(r.supplier) } : null
  })
  function importOrder(rec: Record<string, unknown>): void {
    if (typeof rec.id !== 'string') return   // 発注は記録のまま受ける（業務の画面からも渡る）
    const ord = { id: rec.id, date: typeof rec.date === 'string' ? rec.date : undefined, supplier: typeof rec.supplier === 'string' ? rec.supplier : undefined }
    const lines: { item: string; qty: number }[] = deliveryLinesFromOrder(rec)
    if (!lines.length) return
    o.toMoveMode()
    let d = draft.value
    for (const l of lines) d = bump(d, l.item, l.qty, autoLot(l.item))
    draft.value = d
    const label = `${mdOf(ord.date)} ${ord.supplier || ''}`.trim()
    draftOrder.value = { id: ord.id, label }
    if (!draftNote.value) draftNote.value = `${mdOf(ord.date)}発注分の納品`
  }

  // 記録したあと: 変えた品目を少しの間だけ色で示す・数秒「元に戻す」
  const flash = ref<Record<string, 'in' | 'out'>>({})
  const recMsg = ref<{ text: string; ids: string[] } | null>(null)
  let flashT: ReturnType<typeof setTimeout> | undefined, recT: ReturnType<typeof setTimeout> | undefined
  function recordDraft(): void {
    if (!hasDraft.value || !o.canMoveMode.value) return
    const label = draftLabel(draft.value)
    const marks = Object.fromEntries(Object.entries(draft.value).map(([k, v]) => [k, v.qty > 0 ? 'in' : 'out'] as const))
    const ids: string[] = []
    for (const r of draftRecords(draft.value, { unitOf: o.unitOf, order: config.order })) {
      const rec = o.saveMovement({ type: r.type, date: draftDate.value, note: draftNote.value, orderId: r.type === 'in' ? draftOrder.value?.id ?? null : null, by: deviceName.value || '', byId: actorId(), lines: r.lines })
      if (rec) { if (typeof rec.id === 'string') ids.push(rec.id); o.send(rec) }
    }
    draft.value = {}; draftNote.value = ''; draftOrder.value = null; draftDate.value = localDateKey()
    flash.value = marks
    clearTimeout(flashT); flashT = setTimeout(() => { flash.value = {} }, 3000)
    recMsg.value = { text: `${label}を記録しました`, ids }
    clearTimeout(recT); recT = setTimeout(() => { recMsg.value = null }, 6000)
  }
  function undoRecord(): void {
    for (const id of recMsg.value?.ids ?? []) o.send(o.voidMovement(id))
    recMsg.value = null; flash.value = {}
    clearTimeout(recT)
  }
  onUnmounted(() => { clearTimeout(flashT); clearTimeout(recT) })

  return {
    moveUnit, setMoveUnit, hasCaseItems, stepOfItem,
    draft, draftDate, draftNote, draftOrder, hasDraft, onStep, draftAfter, fmtDelta, deltaLabel, clearDraft,
    pendingOrder, importOrder, mdOf, flash, recMsg, recordDraft, undoRecord,
  }
}
