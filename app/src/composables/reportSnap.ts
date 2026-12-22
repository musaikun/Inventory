// レポート（ManagerDashboard）へ渡す棚卸の記録。手元の記録（useHistory の SnapshotRecord）は外から来た値なので、
// レポートが読む列だけ形を確かめて ReportSnap にする。ほかの列（savedAt など）は持ったまま渡す（押したときに親が読む）
import { isRecord } from './configShape'
import type { ReportItem, ReportSnap } from './useReportData'

const _num = (v: unknown): number | null => (typeof v === 'number' ? v : null)
const _str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)

function _item(v: unknown): ReportItem | null {
  if (!isRecord(v) || typeof v.item !== 'string') return null
  return { ...v, item: v.item, qty: _num(v.qty), unit: _str(v.unit), unitPrice: _num(v.unitPrice), subtotal: _num(v.subtotal), category: _str(v.category) ?? null }
}

/** 日付（文字）と品目の並び（配列）がある記録だけ。品目は名前が文字のものだけ */
export function toReportSnap(v: unknown): ReportSnap | null {
  if (!isRecord(v) || typeof v.date !== 'string' || !Array.isArray(v.items)) return null
  return {
    ...v, date: v.date, items: v.items.map(_item).filter(x => x !== null), totalValue: _num(v.totalValue), activeMs: v.activeMs,
    participants: Array.isArray(v.participants) ? v.participants : undefined,
    source: _str(v.source), importBatchId: _str(v.importBatchId), sessionId: _str(v.sessionId),
  }
}

export function toReportSnaps(list: readonly unknown[]): ReportSnap[] {
  return list.map(toReportSnap).filter(x => x !== null)
}
