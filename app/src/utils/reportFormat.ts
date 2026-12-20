// レポート（在庫分析）の数字・日付の書き方。

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土']

export function yen(v: number | null | undefined): string {
  if (v == null) return '—'
  return '¥' + Math.round(v).toLocaleString('ja-JP')
}

export function weekdayOf(dateStr: string | null | undefined): string {
  if (!dateStr) return ''
  const d = new Date(dateStr + 'T00:00:00')
  if (isNaN(d.getTime())) return ''
  return WEEKDAYS[d.getDay()] ?? ''
}

export function fmtDate(dateStr: string | null | undefined): string {
  if (!dateStr) return ''
  const d = new Date(dateStr + 'T00:00:00')
  if (isNaN(d.getTime())) return dateStr
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`
}

export function fmtDuration(ms: unknown): string | null {
  if (typeof ms !== 'number' || ms <= 0) return null
  const min = Math.round(ms / 60000)
  if (min < 1)  return '1分未満'
  if (min < 60) return `${min}分`
  const h = Math.floor(min / 60)
  const m = min % 60
  return m > 0 ? `${h}時間${m}分` : `${h}時間`
}
