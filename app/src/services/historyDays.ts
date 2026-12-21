// 履歴カレンダーの日付の数え方とマスの見た目（帯・連休の線・ドットの数）。画面を持たない決まりだけ。
import { isOffDay, consecutiveOffLength } from './demandFactors.js'

export const WEEK = ['日', '月', '火', '水', '木', '金', '土']

export function dayKey(y: number, m: number, d: number): string {
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`
}
// endedAt / startedAt はUTCのISO文字列。先頭10文字はUTCの日付なので、そのまま束ねると
// JSTの00:00〜09:00に終えた棚卸が前日のマスへ入る（閉店後・開店前の作業がまさにこの時間）。
// このカレンダーは今日・表示月・選択日をすべてローカル日付で数えているので、ここも
// ローカルへそろえる。時刻を持たない日付だけの値は、解釈し直さずそのまま使う。
export function localDayKey(iso: unknown): string {
  const s = String(iso || '')
  if (!s) return ''
  if (!s.includes('T')) return s.slice(0, 10)
  const t = new Date(s)
  return Number.isNaN(t.getTime()) ? s.slice(0, 10) : dayKey(t.getFullYear(), t.getMonth(), t.getDate())
}

export interface DayFactors { span?: unknown; holiday?: unknown; seasonBreak?: unknown; longWeekend?: unknown }

// セル背景の帯（優先: スパン＞祝日＞長期休暇＞連休）
export function cellBand(cell: { factors: DayFactors } | null): string {
  if (!cell) return ''
  const f = cell.factors
  if (f.span) return 'span'            // お盆・年末年始（短期・強い）
  if (f.holiday) return 'holiday'      // 祝日・振替・国民の休日
  if (f.seasonBreak) return 'season'   // 夏/冬/春休み（広い）
  if (f.longWeekend) return 'long'     // 3連休以上
  return ''
}

export interface RunInfo { len: number; capL: boolean; capR: boolean; start: boolean }

// 連休（週末＋祝日が3日以上連続）の連結情報。連休でなければ null。
// capL/capR = 連休の端（または週の行端）で、アンダーラインの丸め位置に使う。
export function runInfo(y: number, m: number, d: number): RunInfo | null {
  const dt = new Date(y, m, d)
  if (!isOffDay(dt) || consecutiveOffLength(dt) < 3) return null
  const dow = dt.getDay()
  const prevOff = isOffDay(new Date(y, m, d - 1))
  const nextOff = isOffDay(new Date(y, m, d + 1))
  return {
    len:    consecutiveOffLength(dt),
    capL:   !prevOff || dow === 0,   // 連休の開始 or 日曜（行頭）
    capR:   !nextOff || dow === 6,   // 連休の終了 or 土曜（行末）
    start:  !prevOff,                // 連休の初日（件数ラベル表示用）
  }
}

// マスに出るドットの数（棚卸/発注/入庫/出庫）。4つのとき 2×2 に折り返す。
export function dotCount(cell: { stock: readonly unknown[]; orders: readonly unknown[]; moves: readonly { type?: unknown }[] } | null): number {
  if (!cell) return 0
  let n = 0
  if (cell.stock.length) n++
  if (cell.orders.length) n++
  if (cell.moves.some(m => m.type === 'in')) n++
  if (cell.moves.some(m => m.type === 'out')) n++
  return n
}
