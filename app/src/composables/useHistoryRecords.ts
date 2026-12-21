// 履歴カレンダーと一覧が読む記録（棚卸・発注・入出庫）を日付ごとに束ね、行の中身（品目数・金額・取込日）を出す。
import { computed } from 'vue'
import { useHistory } from './useHistory.js'
import { useOrders } from './useOrders.js'
import { useMovements } from './useMovements.js'
import { useConfig } from './useConfig'
import { isRecord } from './configShape'
import { localDayKey } from '../services/historyDays'

export interface StockSession { id?: unknown; importBatchId?: unknown; startedAt?: unknown; endedAt?: unknown; itemCount?: unknown }
export interface RecordLine { item?: unknown; qty?: unknown }
export interface DayRecord { id?: unknown; date: string; type?: unknown; supplier?: unknown; note?: unknown; lines: RecordLine[] }
export interface Amount { amount: unknown; noData: boolean; unpriced: unknown[] }

const str = (v: unknown): string => (typeof v === 'string' ? v : '')

function byDate(list: unknown): Record<string, DayRecord[]> {
  const map: Record<string, DayRecord[]> = {}
  if (!Array.isArray(list)) return map
  for (const o of list) {
    if (!isRecord(o)) continue
    const k = str(o.date)
    if (!k) continue
    const lines = Array.isArray(o.lines) ? o.lines.filter(isRecord) : []
    ;(map[k] ||= []).push({ id: o.id, date: k, type: o.type, supplier: o.supplier, note: o.note, lines })
  }
  return map
}

export function useHistoryRecords(sessions: () => readonly unknown[]) {
  const { getSnapshotBySessionId } = useHistory()
  const { getOrders } = useOrders()
  const { getMovements } = useMovements()
  const { config } = useConfig()

  function snapOf(s: StockSession | null | undefined): Record<string, unknown> | null {
    const v: unknown = getSnapshotBySessionId(s?.id)
    return isRecord(v) ? v : null
  }
  const itemsOf = (snap: Record<string, unknown>) => (Array.isArray(snap.items) ? snap.items.filter(isRecord) : [])

  // 取込で作った棚卸か。サーバーは importBatchId を返し、端末のスナップショットは
  // source='import' を持つ。片方しか無い端末（取込直後・別端末での取込）でも判るよう両方見る。
  function isImported(s: StockSession | null | undefined): boolean {
    if (!s) return false
    if (s.importBatchId) return true
    const snap = snapOf(s)
    return snap?.source === 'import' || !!snap?.importBatchId
  }

  // 棚卸セッションが載る日。通常は endedAt（深夜に終えた棚卸を作業日のマスへ寄せるため）。
  // ただし取込は endedAt が「取り込んだ日時」なので、そのまま束ねると星が取込日に出て、
  // 入れたはずの実施日のマスは空のまま見える。取込は startedAt に実施日を持つのでそれを使う。
  // localDayKey を通さないのは、実施日が `YYYY-MM-DDT00:00:00.000Z` で入っており、
  // UTCより西の端末ではローカルへ読み替えると前日へずれるため（日付だけを取る）。
  function stockKey(s: StockSession): string {
    if (isImported(s)) {
      const d = String(s.startedAt || '').slice(0, 10) || str(snapOf(s)?.date)
      if (d) return d
    }
    return localDayKey(s.endedAt ?? s.startedAt)
  }

  // 日付キー → 棚卸セッション配列
  const stockByDate = computed(() => {
    const map: Record<string, StockSession[]> = {}
    for (const s of sessions()) {
      if (!isRecord(s)) continue
      const k = stockKey(s)
      if (!k) continue
      ;(map[k] ||= []).push(s)
    }
    return map
  })
  // 日付キー → 発注レコード配列
  const orderByDate = computed(() => byDate(getOrders()))
  // 日付キー → 入出庫レコード配列
  const moveByDate = computed(() => byDate(getMovements()))

  function stockItemCount(s: StockSession): unknown {
    const snap = snapOf(s)
    if (snap) return itemsOf(snap).filter(i => i.qty != null).length
    return s.itemCount ?? 0
  }

  // ── 金額 ─────────────────────────────────
  // 棚卸 = スナップショットの totalValue（保存時単価）。
  // 発注 = レコードに単価が無いため、品目マスタの現在単価 × 数量で概算。
  function stockValue(s: StockSession): Amount {
    const snap = snapOf(s)
    if (!snap) return { amount: null, noData: true, unpriced: [] }
    const unpriced = itemsOf(snap).filter(i => i.qty != null && i.unitPrice == null).map(i => i.item)
    return { amount: snap.totalValue ?? null, noData: false, unpriced }
  }

  function orderValue(o: DayRecord): Amount {
    let total = 0
    let has = false
    const unpriced: unknown[] = []
    for (const l of o.lines) {
      const p = Number(typeof l.item === 'string' ? config.prices?.[l.item] : undefined)
      if (Number.isFinite(p) && p > 0) { total += Math.round(Number(l.qty) * p); has = true }
      else unpriced.push(l.item)
    }
    return { amount: has ? total : null, noData: false, unpriced }
  }

  // 取り込んだ日（M/D）。取込の endedAt は「取り込んだ時刻」
  function importedMd(s: StockSession): string {
    const t = new Date(String(s.endedAt || snapOf(s)?.savedAt || ''))
    return Number.isNaN(t.getTime()) ? '' : `${t.getMonth() + 1}/${t.getDate()}`
  }

  return { isImported, stockByDate, orderByDate, moveByDate, stockItemCount, stockValue, orderValue, importedMd }
}
