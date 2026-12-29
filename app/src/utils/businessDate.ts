// 営業日（business date）
// 飲食店は深夜に閉店し、日付が変わってから在庫を登録することがある。
// 切替時刻（既定 朝5:00）より前の登録は「前営業日」として扱う。
// これにより月末判定・日次差分が実態（営業日）に一致する。
// ローカル時刻ベース（当面は端末＝店舗のタイムゾーン＝JSTを前提）。

import { isRecord } from '../composables/configShape.js'

export const DEFAULT_CUTOVER_HOUR = 5

export interface MonthEnd { date: unknown; bizDate: string; sessionId: unknown; manual: boolean; ts?: number }

function _ymd(d: Date): string {
  const y  = d.getFullYear()
  const m  = String(d.getMonth() + 1).padStart(2, '0')
  const dd = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${dd}`
}

/**
 * 記録時刻から営業日（YYYY-MM-DD）を求める。
 * ts は記録時刻（savedAt 等。Date・文字・ms）、cutoverHour は営業日切替時刻（0-23、既定5）
 */
export function businessDate(ts: unknown, cutoverHour: number = DEFAULT_CUTOVER_HOUR): string | null {
  const d = ts instanceof Date ? new Date(ts.getTime()) : new Date(typeof ts === 'number' ? ts : String(ts))
  if (isNaN(d.getTime())) return null
  if (d.getHours() < cutoverHour) d.setDate(d.getDate() - 1)
  return _ymd(d)
}

/** 'YYYY-MM-DD' → 'YYYY-MM' */
export function monthKeyOf(dateStr: unknown): string | null {
  return typeof dateStr === 'string' ? dateStr.slice(0, 7) : null
}

/**
 * スナップショット群から「各月の月末在庫」を自動指定する。
 * ルール: 営業日ベースで、その月に登録された最後のカウントを月末在庫とする
 *         （3日猶予などは設けない。深夜またぎは営業日で吸収される）。
 * overrides で個別月を手動上書きできる。
 *
 * snapshots は { date, savedAt, sessionId } を持つ配列、overrides は { 'YYYY-MM': snapshotDate } の手動指定。
 * 戻り値は { 'YYYY-MM': { date, bizDate, sessionId, manual } }
 */
// 過去の棚卸の取込。savedAt は「取り込んだ時刻」なので、営業日は実施日（date）から取る。
// savedAt で数えると、6月の棚卸を9月に取り込んだとき「9月の月末在庫＝6/30」になる。
function _isImported(s: Record<string, unknown>): boolean { return s.source === 'import' || !!s.importBatchId }
const _bizText = (v: unknown): string | null => (typeof v === 'string' && v ? v : null)
const _ms = (v: unknown): number => new Date(typeof v === 'number' || v instanceof Date ? v : String(v)).getTime() || 0

/** 1件の営業日と並べる時刻（営業日が無ければ null） */
function _bizOf(s: Record<string, unknown>, cutoverHour: number): { biz: string, ts: number } | null {
  const imported = _isImported(s)
  const biz = _bizText(imported ? s.date : businessDate(s.savedAt ?? s.date, cutoverHour)) || _bizText(s.date)
  if (!biz) return null
  return { biz, ts: imported ? _ms(`${s.date}T12:00:00`) : _ms(s.savedAt ?? s.date) }
}

/** 手動で指定した月の月末在庫 */
function _manual(snapshots: readonly unknown[], wantedDate: unknown, cutoverHour: number): MonthEnd {
  const snap = snapshots.filter(isRecord).find(s => s.date === wantedDate)
  const biz = snap ? ((_isImported(snap) ? snap.date : businessDate(snap.savedAt ?? snap.date, cutoverHour)) || snap.date) : wantedDate
  return { date: wantedDate, bizDate: String(biz), sessionId: snap?.sessionId ?? null, manual: true }
}

export function designateMonthEnds(
  snapshots: readonly unknown[] | null | undefined,
  overrides: Record<string, unknown> | null = {},
  cutoverHour: number = DEFAULT_CUTOVER_HOUR,
): Record<string, MonthEnd> {
  const list = snapshots || []
  const byMonth = new Map<string | null, MonthEnd & { ts: number }>()
  for (const s of list) {
    const at = isRecord(s) ? _bizOf(s, cutoverHour) : null
    if (!isRecord(s) || !at) continue
    const { biz, ts } = at
    const mk = monthKeyOf(biz)
    const cur = byMonth.get(mk)
    // 営業日が新しい方を採用。同一営業日なら実登録時刻が後のものを優先。
    if (!cur || biz > cur.bizDate || (biz === cur.bizDate && ts > cur.ts)) {
      byMonth.set(mk, { date: s.date, bizDate: biz, sessionId: s.sessionId ?? null, manual: false, ts })
    }
  }

  const result: Record<string, MonthEnd> = {}
  for (const [mk, v] of byMonth) result[String(mk)] = v
  for (const [mk, wantedDate] of Object.entries(overrides || {})) {
    if (wantedDate) result[mk] = _manual(list, wantedDate, cutoverHour)
  }
  return result
}
