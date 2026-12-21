// 端末のローカル日付（YYYY-MM-DD）。
// `toISOString().slice(0, 10)` は UTC の日付なので、日本時間 0:00〜9:00 の記録が前日になる。
// 発注・入出庫の「その日」はカレンダーと同じローカル日付でそろえる。
import { serverNow } from './clock.js'

// 「今日」はずれを直した時刻で（CLOCK-001。端末の日付が狂っていても今日がずれない）
export function localDateKey(d: Date | string | number = new Date(serverNow())): string {
  const t = d instanceof Date ? d : new Date(d)
  return `${t.getFullYear()}-${String(t.getMonth() + 1).padStart(2, '0')}-${String(t.getDate()).padStart(2, '0')}`
}
