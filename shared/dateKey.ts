// 日付の文字（YYYY-MM-DD）を、どの暦の日付かを名前で選んで作る（CODE-03）。
// 生の `toISOString().slice(0, 10)` は lint で止める（UTC の日付になり、日本時間 0:00〜9:00 の記録が前日になる）。
// 端末のローカル日付は app/src/utils/localDate.js の localDateKey。このファイルだけが toISOString を切ってよい
const HOUR = 3600_000

// UTC の暦の日付。t は Date・ミリ秒・日付の文字（不正な値は RangeError）
export const utcDateKey = (t: Date | number | string): string => new Date(t).toISOString().slice(0, 10)

// 日本時間（UTC+9。夏時間なし）の暦の日付。ms はミリ秒
export const jstDateKey = (ms: number): string => new Date(ms + 9 * HOUR).toISOString().slice(0, 10)
