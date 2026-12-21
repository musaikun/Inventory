// 発注スケジュール（頻度＝発注する曜日・締切時間）にまつわる純関数。副作用なし。
// schedule = { days: number[] (0=日..6=土), deadline: 'HH:MM' | '' }

import { isRecord } from '../composables/configShape.js'

/** 正規化したスケジュール（normalizeSchedule の形） */
export interface OrderSchedule { id: string; name: string; days: number[]; deadline: string }
/** 保存されたスケジュール。曜日の中身はまだ確かめていない */
export interface ScheduleLike { days: readonly unknown[]; deadline?: unknown; name?: unknown; id?: unknown }

const WEEKDAY_LABELS = ['日', '月', '火', '水', '木', '金', '土']

export function weekdayLabel(n: unknown): string {
  return WEEKDAY_LABELS[Number(n)] ?? ''
}

// スケジュールが設定済みか（発注曜日が1つ以上）
export function hasSchedule(schedule: unknown): schedule is ScheduleLike {
  return isRecord(schedule) && Array.isArray(schedule.days) && schedule.days.length > 0
}

// '火・金 / 締切15:00' のような要約。未設定は ''
export function scheduleSummary(schedule: unknown): string {
  if (!hasSchedule(schedule)) return ''
  const days = [...schedule.days].sort((a, b) => Number(a) - Number(b)).map(d => weekdayLabel(d)).join('・')
  const dl = schedule.deadline ? ` / 締切${String(schedule.deadline)}` : ''
  return days + dl
}

// 指定日(Date)が発注日か
export function isOrderDay(schedule: unknown, date: Date = new Date()): boolean {
  if (!hasSchedule(schedule)) return false
  return schedule.days.includes(date.getDay())
}

// 次の発注曜日ラベル。today は含めず翌日以降で最も近い発注曜日。
export function nextOrderDayLabel(schedule: unknown, date: Date = new Date()): string {
  if (!hasSchedule(schedule)) return ''
  for (let i = 1; i <= 7; i++) {
    const d = (date.getDay() + i) % 7
    if (schedule.days.includes(d)) return weekdayLabel(d)
  }
  return ''
}

// 締切ステータス。deadline='HH:MM'。now 基準。
//   { has, past, label }。past=締切を過ぎている。
export interface DeadlineStatus { has: boolean; past: boolean; label: string }

export function deadlineStatus(schedule: unknown, now: Date = new Date()): DeadlineStatus {
  if (!hasSchedule(schedule) || !schedule.deadline) return { has: false, past: false, label: '' }
  const deadline = String(schedule.deadline)
  const [h = NaN, m = NaN] = deadline.split(':').map(Number)
  if (!Number.isFinite(h)) return { has: false, past: false, label: '' }
  const dl = new Date(now)
  dl.setHours(h, Number.isFinite(m) ? m : 0, 0, 0)
  const diffMin = Math.round((dl.getTime() - now.getTime()) / 60000)
  if (diffMin < 0) return { has: true, past: true, label: `締切${deadline} 超過` }
  const hh = Math.floor(diffMin / 60)
  const mm = diffMin % 60
  const remain = hh > 0 ? `あと${hh}時間${mm ? mm + '分' : ''}` : `あと${mm}分`
  return { has: true, past: false, label: `締切${deadline}（${remain}）` }
}

// ── 複数スケジュール ────────────────────────────────────────────────────────
// 仕入先ごとに発注曜日・締切が違うため、スケジュールは配列で持つ。
// schedules = [{ id, name, days, deadline }]（最大 MAX_ORDER_SCHEDULES 件）
// 旧・単一形式 { days, deadline } は normalizeSchedules が1件へ移行する。

export const MAX_ORDER_SCHEDULES = 5
const NAME_MAX = 20

let _idSeq = 0
function _newId(): string {
  _idSeq += 1
  return `sch_${Date.now().toString(36)}_${_idSeq.toString(36)}`
}

// 1件の正規化。days は 0..6 の整数（重複除去・昇順）、deadline は 'HH:MM' のみ。
export function normalizeSchedule(raw: unknown): OrderSchedule {
  const s = isRecord(raw) ? raw : {}
  const days = Array.isArray(s.days)
    ? [...new Set(s.days.map(Number).filter(n => Number.isInteger(n) && n >= 0 && n <= 6))].sort((a, b) => a - b)
    : []
  const deadline = typeof s.deadline === 'string' && /^\d{1,2}:\d{2}$/.test(s.deadline) ? s.deadline : ''
  const name = String(s.name ?? '').trim().slice(0, NAME_MAX)
  const id = typeof s.id === 'string' && s.id ? s.id : _newId()
  return { id, name, days, deadline }
}

// 配列の正規化。曜日が1つも無い行は捨てる（空行を保存し続けない）。
// legacy = 旧 config.orderSchedule。orderSchedules が無いときだけ1件へ移行する。
export function normalizeSchedules(list: unknown, legacy?: unknown): OrderSchedule[] {
  const src: readonly unknown[] = Array.isArray(list) && list.length ? list
    : (hasSchedule(legacy) ? [legacy] : [])
  const out: OrderSchedule[] = []
  const seen = new Set<string>()
  for (const s of src) {
    const n = normalizeSchedule(s)
    if (!n.days.length) continue
    if (seen.has(n.id)) n.id = _newId()   // 取込などで id が重複しても表示キーを壊さない
    seen.add(n.id)
    out.push(n)
    if (out.length >= MAX_ORDER_SCHEDULES) break
  }
  return out
}

// 表示名。未入力なら「発注1」「発注2」…（並び順で決まる）
export function scheduleName(s: unknown, index: number = 0): string {
  return String((isRecord(s) ? s.name : undefined) ?? '').trim() || `発注${index + 1}`
}

export function hasAnySchedule(list: unknown): boolean {
  return Array.isArray(list) && list.some(hasSchedule)
}

// 全スケジュールの発注曜日の和集合（昇順）。消費推定の orderDays に渡す。
const _days = (s: unknown): readonly unknown[] => (isRecord(s) && Array.isArray(s.days) ? s.days : [])

export function allOrderDays(list: readonly unknown[] | null | undefined): number[] {
  const set = new Set<number>()
  for (const s of (list || [])) for (const d of _days(s)) {
    const n = Number(d)
    if (Number.isInteger(n) && n >= 0 && n <= 6) set.add(n)
  }
  return [...set].sort((a, b) => a - b)
}

// 発注間隔（＝補充が効くまでの日数）。和集合の最大ギャップ。未設定・週1は7日。
// 仕入先ごとに間隔は違うが、品目とスケジュールの紐付けはまだ無いので店舗全体で1つに寄せる。
export function orderIntervalDays(list: readonly unknown[] | null | undefined): number {
  const days = allOrderDays(list)
  if (days.length < 2) return 7
  let maxGap = 0
  for (let i = 0; i < days.length; i++) {
    const gap = (Number(days[(i + 1) % days.length]) - Number(days[i]) + 7) % 7 || 7
    maxGap = Math.max(maxGap, gap)
  }
  return maxGap
}

// 今日が発注日のスケジュール
export function todaySchedules<T>(list: readonly T[] | null | undefined, date: Date = new Date()): T[] {
  return (list || []).filter(s => isOrderDay(s, date))
}

// 翌日以降で最も近い発注。{ dayLabel, names[] } | null（当日は含めない）
export function nextScheduleOccurrence(list: readonly unknown[] | null | undefined, date: Date = new Date()): { dayLabel: string; names: string[] } | null {
  if (!hasAnySchedule(list)) return null
  for (let i = 1; i <= 7; i++) {
    const d = (date.getDay() + i) % 7
    const names = (list || [])
      .map((s, idx) => _days(s).includes(d) ? scheduleName(s, idx) : null)
      .filter((n): n is string => !!n)
    if (names.length) return { dayLabel: weekdayLabel(d), names }
  }
  return null
}

