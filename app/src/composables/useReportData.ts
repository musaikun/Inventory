// レポート（在庫分析）の数字: どの月を見るか・要約・推移・分類別・ABC・異常値。
// 月ごとの月末在庫は自動で選ぶ（営業日ベース・深夜またぎ考慮）。手動上書き・締め時刻は今は既定。
import { ref, computed, watch } from 'vue'
import { designateMonthEnds } from '../utils/businessDate.js'
import { detectAnomalies } from '../utils/analysisQuality.js'
import { isRecord } from './configShape'
import { yen, weekdayOf, fmtDate, fmtDuration } from '../utils/reportFormat'

export interface ReportItem {
  item: string
  qty: number | null
  unit?: string
  unitPrice?: number | null
  subtotal?: number | null
  category?: string | null
}
export interface ReportSnap {
  date: string
  items: ReportItem[]
  totalValue?: number | null
  activeMs?: unknown
  participants?: readonly unknown[]
  source?: string
  importBatchId?: string
  sessionId?: string
}
export interface MonthEnd { date: string; manual: boolean }

export interface ReportSummary {
  date: string
  weekday: string
  hasPrices: boolean
  totalValue: number | null
  duration: string | null
  headcount: number | null
  entered: number
  diffValue: number | null
  diffPct: number | null
}
export interface TrendBar { date: string; label: string; value: number; pct: number; sel: boolean }
export interface GenreRow { genre: string; value: number; pctOfTotal: number; barPct: number }
export interface AbcRow { item: string; value: number; cls: 'A' | 'B' | 'C' }
export interface AbcClass { cls: 'A' | 'B' | 'C'; count: number; value: number; pctOfCount: number; pctOfValue: number; items: AbcRow[] }
export interface AbcResult { total: number; A: AbcClass; B: AbcClass; C: AbcClass }

function monthEnds(snapshots: readonly ReportSnap[]): Record<string, MonthEnd> {
  const raw: unknown = designateMonthEnds(snapshots)
  const out: Record<string, MonthEnd> = {}
  if (!isRecord(raw)) return out
  for (const [mk, v] of Object.entries(raw)) {
    if (isRecord(v) && typeof v.date === 'string') out[mk] = { date: v.date, manual: v.manual === true }
  }
  return out
}

function hasPrices(snap: ReportSnap | null): boolean {
  return !!snap && snap.items.some(it => it.unitPrice != null)
}

/** 状態と、使う他の composable */
function _reportDataSetupA(snapshots: () => readonly ReportSnap[]) {
  const hasData = computed(() => snapshots().length > 0)

  // 日付 → スナップショット
  const byDate = computed(() => {
    const m: Record<string, ReportSnap> = {}
    for (const s of snapshots()) if (s?.date) m[s.date] = s
    return m
  })
  const snapOn = (date: string | undefined): ReportSnap | null => (date ? byDate.value[date] ?? null : null)

  const designation = computed(() => monthEnds(snapshots()))
  const months = computed(() => Object.keys(designation.value).sort((a, b) => b.localeCompare(a)))

  // ── どの月を分析するか（月末在庫を自動選択）
  const selectedMonth = ref<string | null>(null)
  const curDesignation = computed(() => (selectedMonth.value ? designation.value[selectedMonth.value] ?? null : null))
  const current = computed(() => snapOn(curDesignation.value?.date))
  // 1つ前の月（月末在庫）
  const prevMonthKey = computed(() => {
    const i = selectedMonth.value ? months.value.indexOf(selectedMonth.value) : -1
    return i >= 0 ? (months.value[i + 1] ?? null) : null
  })
  const prevSnap = computed(() => snapOn(prevMonthKey.value ? designation.value[prevMonthKey.value]?.date : undefined))

  const curHasPrices  = computed(() => hasPrices(current.value))
  const prevHasPrices = computed(() => hasPrices(prevSnap.value))
  const canValue = computed(() => curHasPrices.value && prevHasPrices.value)

  // ── 選択した棚卸のサマリー
  const summary = computed((): ReportSummary | null => {
    const s = current.value
    if (!s) return null
    const entered = s.items.filter(it => it.qty !== null).length
    const totalValue = curHasPrices.value ? (s.totalValue ?? null) : null
    const prevTotal  = prevHasPrices.value ? (prevSnap.value?.totalValue ?? null) : null
    let diffValue: number | null = null, diffPct: number | null = null
    if (totalValue != null && prevTotal != null && prevTotal > 0) {
      diffValue = totalValue - prevTotal
      diffPct   = Math.round((totalValue / prevTotal - 1) * 100)
    }
    return {
      date:        s.date,
      weekday:     weekdayOf(s.date),
      hasPrices:   curHasPrices.value,
      totalValue,
      duration:    fmtDuration(s.activeMs),
      headcount:   s.participants?.length ?? null,
      entered,
      diffValue,
      diffPct,
    }
  })

  // ── 異常検知
  // 月次比較では納品は当然あるので、増加は異常としない（単位変更・桁違いのみ拾う）
  const anomalies = computed((): Record<string, unknown>[] => {
    if (!current.value) return []
    const found: unknown = detectAnomalies(current.value, prevSnap.value, { deliveryExpected: true })
    return Array.isArray(found) ? found.filter(isRecord) : []
  })

  // ── 在庫金額推移（月末在庫・古い→新しい、最大12ヶ月）
  return {
    snapshots, hasData, byDate, snapOn, designation, months, selectedMonth, curDesignation, current, prevMonthKey, prevSnap, curHasPrices,
    prevHasPrices, canValue, summary, anomalies,
  }
}

function _reportDataSetupB(prev: ReturnType<typeof _reportDataSetupA>) {
  const { snapOn, designation, months, selectedMonth, current, curHasPrices } = prev
  const trend = computed((): TrendBar[] => {
    const asc = [...months.value].reverse()
    const arr: { mk: string; value: number }[] = []
    for (const mk of asc) {
      const value = snapOn(designation.value[mk]?.date)?.totalValue
      if (value != null) arr.push({ mk, value })
    }
    const last = arr.slice(-12)
    const max = Math.max(1, ...last.map(x => x.value))
    return last.map(x => ({
      date:  x.mk,
      label: `${+x.mk.slice(5)}月`,
      value: x.value,
      pct:   Math.round((x.value / max) * 100),
      sel:   x.mk === selectedMonth.value,
    }))
  })

  // ── ジャンル別在庫金額（選択した棚卸）
  const genreBreakdown = computed((): GenreRow[] => {
    const s = current.value
    if (!s || !curHasPrices.value) return []
    const map = new Map<string, number>()
    for (const it of s.items) {
      if (it.subtotal == null) continue
      const g = it.category || '未分類'
      map.set(g, (map.get(g) || 0) + it.subtotal)
    }
    const rows = [...map.entries()].map(([genre, value]) => ({ genre, value }))
    rows.sort((a, b) => b.value - a.value)
    const total = rows.reduce((sum, r) => sum + r.value, 0)
    const max = Math.max(1, ...rows.map(r => r.value))
    return rows.map(r => ({
      ...r,
      pctOfTotal: total > 0 ? Math.round((r.value / total) * 100) : 0,
      barPct:     Math.round((r.value / max) * 100),
    }))
  })

  // ── ABC分析（選択した棚卸・在庫金額）
  return { ...prev, trend, genreBreakdown }
}

function _reportDataSetupC(prev: ReturnType<typeof _reportDataSetupB>) {
  const { current, curHasPrices } = prev
  const abc = computed((): AbcResult | null => {
    const s = current.value
    if (!s || !curHasPrices.value) return null
    const rows: { item: string; value: number }[] = []
    for (const it of s.items) if (it.subtotal != null && it.subtotal > 0) rows.push({ item: it.item, value: it.subtotal })
    rows.sort((a, b) => b.value - a.value)
    const total = rows.reduce((sum, r) => sum + r.value, 0)
    if (total <= 0) return null

    let cum = 0
    const classified = rows.map((r): AbcRow => {
      cum += r.value
      const cumPct = (cum / total) * 100
      let cls: AbcRow['cls'] = 'C'
      if (cumPct <= 70) cls = 'A'
      else if (cumPct <= 90) cls = 'B'
      return { ...r, cls }
    })

    const summarize = (cls: AbcRow['cls']): AbcClass => {
      const items = classified.filter(r => r.cls === cls)
      const value = items.reduce((sum, r) => sum + r.value, 0)
      return {
        cls,
        count: items.length,
        value,
        pctOfCount: rows.length ? Math.round((items.length / rows.length) * 100) : 0,
        pctOfValue: Math.round((value / total) * 100),
        items: items.slice(0, 10),
      }
    }
    return { total, A: summarize('A'), B: summarize('B'), C: summarize('C') }
  })
  return { ...prev, abc }
}
function _reportDataSetup(...args: Parameters<typeof _reportDataSetupA>) {
  return _reportDataSetupC(_reportDataSetupB(_reportDataSetupA(...args)))
}
type ReportDataAx = ReturnType<typeof _reportDataSetup>

function monthLabel(ax: ReportDataAx, mk: string): string {
  const d = ax.designation.value[mk]
  const snap = ax.snapOn(d?.date)
  const y = mk.slice(0, 4), m = +mk.slice(5)
  const imported = snap?.source === 'import' || !!snap?.importBatchId
  const dt = d ? `（実測 ${fmtDate(d.date).slice(5)} ${weekdayOf(d.date)}${imported ? '・取込' : ''}${d.manual ? '・手動' : ''}）` : ''
  const val = snap?.totalValue != null ? ' ' + yen(snap.totalValue) : ''
  return `${y}年${m}月${dt}${val}`
}

export function useReportData(...args: Parameters<typeof _reportDataSetup>) {
  const ax = _reportDataSetup(...args)
  const bind = <A extends unknown[], R>(f: (ax: ReportDataAx, ...a: A) => R) => (...a: A): R => f(ax, ...a)
  watch(ax.months, (arr) => {
    if (!ax.selectedMonth.value || !arr.includes(ax.selectedMonth.value)) {
      ax.selectedMonth.value = arr[0] ?? null
    }
  }, { immediate: true })
  return {
    hasData: ax.hasData, months: ax.months, selectedMonth: ax.selectedMonth, curDesignation: ax.curDesignation, current: ax.current,
    prevSnap: ax.prevSnap, canValue: ax.canValue, monthLabel: bind(monthLabel), summary: ax.summary, anomalies: ax.anomalies, trend: ax.trend,
    genreBreakdown: ax.genreBreakdown, abc: ax.abc,
  }
}
