// 1品目の「日ごとの動き」。品目シートのカレンダーと日の明細に使う（User決定 2026-10-03）。
// 純関数・書き込みなし。
//
// - 入庫と出庫は差し引かず、日ごとに別々に足す（カレンダーのマスは「+6 / −2」の2段表示）
// - 棚卸した日は、その日に数えた数（同じ日に2回なら後の方）
// - 取り消した入出庫（deletedAt）は数に入れないが、明細には「取り消し済み」として残す
import { findLine, linesOf } from '../utils/lineIndex.js'
import { isRecord } from '../composables/configShape.js'

export interface DayTotals { in: number; out: number; st: number | null }
export interface DayEntry {
  key: string; kind: 'in' | 'out' | 'st'; qty: number; unit: unknown; at: string; time: string
  by: unknown; movementId: unknown; deleted: boolean; deletedAt?: unknown; quick?: boolean
}
export interface ItemDayLog { days: Record<string, DayTotals>; entries: Record<string, DayEntry[]> }

const _rec = (v: unknown): Record<string, unknown> => (isRecord(v) ? v : {})

/**
 * 品目シートでその場で登録した記録か（1品目だけ・発注紐付けなし・取込でない・メモなし）。
 * 品目シートから取り消せるのはこれだけ（納品取込などの複数品目の記録は入出庫ページで扱う）。
 * 全体の履歴カレンダーで同じ日の登録をまとめるときにも使う。
 */
export function isQuickMovement(m: { lines?: unknown; orderId?: unknown; source?: unknown; note?: unknown } | null | undefined): boolean {
  return Array.isArray(m?.lines) && m.lines.length === 1 && !m.orderId && m.source !== 'import' && !m.note
}

function _time(iso: unknown): string {
  const d = new Date(iso ? String(iso) : '')
  if (isNaN(d.getTime())) return ''
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`
}

type DayOf = (d: string) => DayTotals
type Push = (d: string, e: DayEntry) => number

/** 入出庫の1件のうち、この品目の行（取り消したものは数に入れず、行だけ残す） */
function _movementEntries(item: unknown, mv: unknown, day: DayOf, push: Push): void {
  if (!isRecord(mv) || !mv.date) return
  const m = mv, lines = m.lines
  if (!Array.isArray(lines)) return
  const date = String(m.date)
  const kind: 'in' | 'out' = m.type === 'out' ? 'out' : 'in'
  const deleted = !!m.deletedAt
  const at = m.savedAt ? String(m.savedAt) : ''
  for (const line of linesOf(lines, item)) {
    const l = _rec(line)
    const q = Number(l.qty)
    if (!Number.isFinite(q) || q <= 0) continue
    if (!deleted) day(date)[kind] += q
    push(date, {
      key: `${m.id}:${kind}`, kind, qty: q, unit: l.unit || '', at, time: _time(m.savedAt),
      by: m.by || '', movementId: m.id, deleted, deletedAt: m.deletedAt || null, quick: isQuickMovement(m),
    })
  }
}

/** 棚卸の1回のこの品目の数（同じ日に何回もあれば、あとの回をその日の数にする） */
function _snapshotEntry(item: unknown, snap: unknown, stAt: Record<string, string>, day: DayOf, push: Push): void {
  const s = _rec(snap)
  const found = findLine(Array.isArray(s.items) ? s.items : null, item, i => _rec(i).qty != null)
  if (!found || !s.date) return
  const line = _rec(found)
  const date = String(s.date)
  const at = s.savedAt ? String(s.savedAt) : ''
  const prev = stAt[date]
  if (prev == null || at > prev) { stAt[date] = at; day(date).st = Number(line.qty) }
  push(date, {
    key: `st:${s.sessionId || s.date}:${at}`, kind: 'st', qty: Number(line.qty), unit: line.unit || '',
    at, time: _time(at), by: '', movementId: null, deleted: false,
  })
}

/**
 * movements は useMovements.getMovements()、snapshots は useHistory.getSnapshots()。
 * entries[date] = [{ key, kind:'in'|'out'|'st', qty, unit, time, at, by, movementId, deleted }]（時刻の古い順）
 */
export function itemDayLog(item: unknown, movements: readonly unknown[] = [], snapshots: readonly unknown[] = []): ItemDayLog {
  const days: Record<string, DayTotals> = {}
  const entries: Record<string, DayEntry[]> = {}
  const day: DayOf = d => (days[d] ??= { in: 0, out: 0, st: null })
  const push: Push = (d, e) => (entries[d] ??= []).push(e)
  for (const mv of movements) _movementEntries(item, mv, day, push)
  const stAt: Record<string, string> = {}
  for (const snap of snapshots) _snapshotEntry(item, snap, stAt, day, push)
  for (const list of Object.values(entries)) list.sort((a, b) => (a.at || '').localeCompare(b.at || ''))
  for (const d of Object.values(days)) { d.in = Math.round(d.in * 1000) / 1000; d.out = Math.round(d.out * 1000) / 1000 }
  return { days, entries }
}
