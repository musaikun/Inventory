import {onBreak} from '../../../shared/routineBreaks.js'
import {monthLabel,monthlyOn} from '../../../shared/monthRules.js'
/**
 * ルーティン（毎日・毎週・毎月の決まった仕事）の「どの日に出すか」と「その日の進み具合」
 * （User決定 2026-10-19 → 2026-10-22 に「毎日のチェック」から改名・モック docs/mocks/journal-routine.html）。
 * - 繰り返し: none（start_date の日だけ）/ daily / weekly（曜日 '0,3'）/ monthly（日 '1,15,L'。L＝月末、月に無い日は月末）
 * - 中の項目は任意。項目なし＝押せば済む1件（印の項目 id は WHOLE）
 * - 1日に何回も: dueTimes（'HH:MM' の配列）。回ごとに別の記録（slot＝'HH:MM'。時刻なしは ''）
 * - start_date より前の日は、記録（run）のある日だけ出す（繰り返しを変えても、過去の「手つかず」を作り直さない）
 * - お休み中・消した表は、記録のある日だけ出す
 * - その回の項目は記録があれば記録の写し、無ければ今の表（表を直しても✓を付けた回は崩れない）
 * - 済み＝全部の項目が ✓ か「今日はなし」（「今日はなし」も済みに数える・User決定 2026-10-19）
 */
import { localDateKey } from '../utils/localDate.js'
import { isRecord } from '../composables/configShape'

/** 表の項目 */
export interface ChecklistItem { id: string, text?: string }
/** ルーティンの表（useChecklists が端末とサーバーから読んだもの。使う項目だけ。ほかの項目はそのまま持つ） */
// type にしておく（interface だと Record<string, unknown> を受ける関数・画面へ渡せない）
export type Checklist = {
  id: string, name?: string, items?: unknown, deletedAt?: unknown, paused?: unknown, breaks?: unknown, carryFrom?: unknown,
  startDate?: string | null, repeat?: string | null, repeatDays?: string | number | null, dueTimes?: unknown,
}
/** 1項目の印（done ✓ / skip 今日はなし） */
export interface Mark { s?: string, at?: string | null, by?: string | null }
export type RunStatus = 'done' | 'partial' | 'none' | 'open'

const _optStr = (v: unknown): boolean => v == null || typeof v === 'string'
/** 表の形か（id が文字で、使う項目が読める形）。元の表をそのまま使う（写さない） */
export function isChecklist(v: unknown): v is Checklist {
  return isRecord(v) && typeof v.id === 'string' && _optStr(v.name) && _optStr(v.startDate) && _optStr(v.repeat)
    && (v.repeatDays == null || typeof v.repeatDays === 'string' || typeof v.repeatDays === 'number')
}
const _isItem = (x: unknown): x is ChecklistItem => isRecord(x) && typeof x.id === 'string' && (x.text === undefined || typeof x.text === 'string')
const _items = (v: unknown): ChecklistItem[] => (Array.isArray(v) ? v.filter(_isItem) : [])
const _mark = (v: unknown): Mark => (isRecord(v) ? { s: typeof v.s === 'string' ? v.s : undefined, at: typeof v.at === 'string' ? v.at : null, by: typeof v.by === 'string' ? v.by : null } : {})
/** 記録（runKey → 回の記録）から1回分。無ければ null */
function _run(runs: unknown, key: string): Record<string, unknown> | null {
  const r = isRecord(runs) ? runs[key] : null
  return isRecord(r) ? r : null
}

const _d = (date: string): Date => new Date(date + 'T00:00:00')
/** 項目なしのルーティンの印に使う項目 id（サーバーと同じ） */
export const WHOLE = '_'
/** 項目なし（押せば済む1件）か */
export const isSimple = (cl: unknown): boolean => !(isRecord(cl) && Array.isArray(cl.items) && cl.items.length)

/** 予定の上でその日に出すか（記録の有無は見ない） */
export function scheduledOn(cl: unknown, date: string): boolean {
  if (!isChecklist(cl) || cl.deletedAt || cl.paused || onBreak(cl.breaks,date) || !cl.startDate || date < cl.startDate) return false
  if (cl.repeat === 'daily') return true
  if (cl.repeat === 'weekly') {
    const days = String(cl.repeatDays ?? '').split(',').filter(Boolean).map(Number)
    return days.includes(_d(date).getDay())
  }
  if (cl.repeat === 'monthly') {
    return String(cl.repeatDays ?? '').split(',').some(x=>monthlyOn(date,x))
  }
  return date === cl.startDate
}

/** 1日の回（時刻の順）。時刻なしは [''] */
export function slotsOf(cl: unknown): string[] {
  const t = isRecord(cl) && Array.isArray(cl.dueTimes) ? cl.dueTimes.filter((x): x is string => typeof x === 'string' && !!x) : []
  return t.length ? [...t].sort() : ['']
}

export const runKey = (id: unknown, date: unknown, slot: unknown = ''): string => `${String(id)}|${String(date)}|${String(slot)}`

function _slotRun<C extends Checklist>(cl: C, run: Record<string, unknown> | null, date: string, slot: string) {
  const runItems = _items(run?.items)
  const own = runItems.length ? runItems : _items(cl.items)
  const items: ChecklistItem[] = own.length ? own : [{ id: WHOLE, text: cl.name }]
  const marks: Record<string, unknown> = isRecord(run?.marks) ? run.marks : {}
  let done = 0, skip = 0
  for (const it of items) {
    const m = _mark(marks[it.id])
    if (m.s === 'done') done++
    else if (m.s === 'skip') skip++
  }
  const total = items.length
  const filled = done + skip
  const ats = Object.values(marks).map(m => _mark(m).at).filter((x): x is string => !!x).sort()
  return {
    cl, date, slot, items, marks, done, skip, total, filled,
    complete: total > 0 && filled >= total,
    started: filled > 0,
    lastAt: ats[ats.length - 1] ?? null,
  }
}
/** ある回の進み具合 */
export type SlotRun = ReturnType<typeof _slotRun<Checklist>>

/** ある表のある日の、ある回。出さない日・回なら null */
export function dayRun(cl: unknown, runs: unknown, date: string, slot = ''): SlotRun | null {
  if (!isChecklist(cl)) return null
  const run = _run(runs, runKey(cl.id, date, slot))
  if (!run && !(scheduledOn(cl, date) && slotsOf(cl).includes(slot))) return null
  return _slotRun(cl, run, date, slot)
}

function _day<C extends Checklist>(cl: C, runs: unknown, date: string) {
  const prefix = `${cl.id}|${date}|`
  const fromRuns = Object.keys(isRecord(runs) ? runs : {}).filter(k => k.startsWith(prefix)).map(k => k.slice(prefix.length))
  const planned = scheduledOn(cl, date) ? slotsOf(cl) : []
  const keys = [...new Set([...planned, ...fromRuns])].sort()
  if (!keys.length) return null
  const slots = keys.map(s => _slotRun(cl, _run(runs, runKey(cl.id, date, s)), date, s))
  const doneSlots = slots.filter(s => s.complete).length
  return {
    cl, date, slots,
    timed: slots.some(s => s.slot),
    doneSlots, totalSlots: slots.length,
    complete: doneSlots === slots.length,
    started: slots.some(s => s.started),
    filled: slots.reduce((n, s) => n + s.filled, 0),
    total: slots.reduce((n, s) => n + s.total, 0),
  }
}
export type DayChecklist = NonNullable<ReturnType<typeof _day<Checklist>>>
/**
 * ある表のある日（全部の回）。出さない日なら null
 * 今の時刻の回に加えて、時刻を変える前に✓を付けた回も記録から出す
 */
export function dayChecklist(cl: unknown, runs: unknown, date: string): DayChecklist | null {
  return isChecklist(cl) ? _day(cl, runs, date) : null
}

/** その日に出す表（最初の回の時刻の順。時刻なしは後ろ） */
export function checklistsOn(lists: readonly unknown[] | null | undefined, runs: unknown, date: string): DayChecklist[] {
  const first = (r: DayChecklist): string => r.slots[0]?.slot || '99'
  return (lists ?? []).map(cl => dayChecklist(cl, runs, date)).filter((r): r is DayChecklist => !!r)
    .sort((a, b) => first(a).localeCompare(first(b)) || (a.cl.name ?? '').localeCompare(b.cl.name ?? ''))
}

/**
 * 記録（新しい日から）。今日から days 日さかのぼって、出す日ごとに1行
 * status: 'done'（済み）/ 'partial'（未完了）/ 'none'（手つかず）/ 'open'（今日でまだ途中）
 */
export function checklistHistory(cl: unknown, runs: unknown, { today = localDateKey(), days = 60 }: { today?: string, days?: number } = {}) {
  const out: (DayChecklist & { status: RunStatus, from: string | null, to: string | null, names: string[] })[] = []
  const d = _d(today)
  for (let i = 0; i < days; i++) {
    const date = localDateKey(d)
    const r = dayChecklist(cl, runs, date)
    if (r) {
      const status: RunStatus = r.complete ? 'done' : date === today ? 'open' : r.started ? 'partial' : 'none'
      const marks = r.slots.flatMap(s => Object.values(s.marks))
      const ats = marks.map(m => _mark(m).at).filter((x): x is string => !!x).sort()
      const names = [...new Set(marks.map(m => _mark(m).by).filter((x): x is string => !!x))]
      out.push({ ...r, status, from: ats[0] ?? null, to: ats[ats.length - 1] ?? null, names })
    }
    d.setDate(d.getDate() - 1)
  }
  return out
}

/**
 * 実施の表（ホームのヒートマップ・User 2026-12-07）。1マス＝予定の1回分なので、毎日も毎月25日も同じ見え方になる。
 * 今日から maxDays 日さかのぼり、新しい回から n 回を古い順で返す。
 * status: 'done'（済み・「今日はなし」も含む）/ 'partial'（途中まで）/ 'none'（手つかず）/ 'open'（今日でまだ済んでいない）
 */
export function routineCells(cl: unknown, runs: unknown, { today = localDateKey(), n = 14, maxDays = 400 }: { today?: string, n?: number, maxDays?: number } = {}) {
  const out: { date: string, slot: string, status: RunStatus }[] = []
  const d = _d(today)
  for (let i = 0; i < maxDays && out.length < n; i++) {
    const date = localDateKey(d)
    const r = dayChecklist(cl, runs, date)
    if (r) {
      for (const s of [...r.slots].reverse()) {
        if (out.length >= n) break
        const status: RunStatus = s.complete ? 'done' : date === today ? 'open' : s.started ? 'partial' : 'none'
        out.push({ date, slot: s.slot, status })
      }
    }
    d.setDate(d.getDate() - 1)
  }
  return out.reverse()
}

const WEEK = ['日', '月', '火', '水', '木', '金', '土']
/** 繰り返しの一言（一覧に出す） */
export function repeatLabel(c: unknown): string {
  const cl = isChecklist(c) ? c : { id: '' }
  if (cl.repeat === 'daily') return '毎日'
  if (cl.repeat === 'weekly') return String(cl.repeatDays ?? '').split(',').filter(Boolean).map(n => WEEK[Number(n)]).join('・')
  if (cl.repeat === 'monthly') return `毎月${monthDaysLabel(cl.repeatDays)}`
  const [, m, dd] = String(cl.startDate).split('-').map(Number)
  return m ? `${m}/${dd}だけ` : '1回'
}
/** '1,15,L' → '1日・15日・月末' */
export function monthDaysLabel(v: unknown): string {
  return String(v ?? '').split(',').filter(Boolean).map(monthLabel).join('・')
}
/** 繰り返しの種類（一覧の分け方・札の色） */
export const repeatKind = (cl: unknown): string => (isRecord(cl) && typeof cl.repeat === 'string' && ['daily', 'weekly', 'monthly'].includes(cl.repeat) ? cl.repeat : 'none')

/** 「毎日 10:00・15:00・21:00」 */
export function whenLabel(cl: unknown): string {
  const t = slotsOf(cl).filter(Boolean)
  return `${isRecord(cl) && cl.repeat === 'weekly' ? '毎週 ' : ''}${repeatLabel(cl)}${t.length ? ` ${t.join('・')}` : ''}`
}

/**
 * 記録の色（User決定 2026-10-23・モック docs/mocks/routine-records.html）
 * 'y' やった（全部の項目・全部の回）/ 'p' 途中で終わり（一部だけ・1日に何回もで抜けた回がある）/ 'n' 抜け（何もしていない）/
 * 't' 今日でまだ / 'f' 先の日（予定あり）/ 'o' 予定なし
 */
export type DayStatus = 'y' | 'p' | 'n' | 't' | 'f' | 'o'
export function dayStatus(cl: unknown, runs: unknown, date: string, today = localDateKey()): DayStatus {
  const r = dayChecklist(cl, runs, date)
  if (!r) return 'o'
  if (r.complete) return 'y'
  if (date > today) return 'f'
  if (date === today) return 't'
  return r.started || r.doneSlots > 0 ? 'p' : 'n'
}

/** 予定の日より後に済んだか（持ち越して済ませた分を分ける） */
export function doneLate(r: DayChecklist | null): boolean {
  return !!r?.complete && r.slots.some(s => !!s.lastAt && localDateKey(new Date(s.lastAt)) > r.date)
}
/** 持ち越している回: 持ち越しを入れた日から（長くて30日前まで）昨日まで、済んでいない回を古い順に */
export function carriedSlots(lists: readonly unknown[], runs: unknown, today: string, days = 30): SlotRun[] {
  return lists.filter(isChecklist).filter(cl => typeof cl.carryFrom === 'string' && !!cl.carryFrom && !cl.deletedAt && !cl.paused).flatMap(cl =>
    lastDays(days + 1, today).filter(d => d < today && d >= String(cl.carryFrom))
      .flatMap(d => dayChecklist(cl, runs, d)?.slots.filter(s => !s.complete) ?? []))
    .sort((a, b) => a.date.localeCompare(b.date) || a.slot.localeCompare(b.slot))
}
/** 今日からの予定の日のうち、まだ印の無い日（1日だけ直すときに選ぶ） */
export function nextFreeDays(cl: unknown, runs: unknown, today: string, n = 10, within = 92): string[] {
  const out: string[] = [], d = _d(today)
  for (let i = 0; i < within && out.length < n; i++, d.setDate(d.getDate() + 1)) {
    const k = localDateKey(d)
    if (scheduledOn(cl, k) && !dayChecklist(cl, runs, k)?.slots.some(s => isRecord(runs) && runKey(s.cl.id, k, s.slot) in runs)) out.push(k)
  }
  return out
}

/** 期間の数え（今日と先の日は数えない）: やった・途中・抜け・やった率（予定の日がなければ null）。late＝やったうち、後の日に済ませた数 */
export function statusStats(cl: unknown, runs: unknown, dates: readonly string[], today = localDateKey()) {
  const c = { y: 0, p: 0, n: 0 }
  let late = 0
  for (const d of dates) { const s = dayStatus(cl, runs, d, today); if ((s === 'y' || s === 'p' || s === 'n') && d < today) { c[s]++; if (s === 'y' && doneLate(dayChecklist(cl, runs, d))) late++ } }
  const total = c.y + c.p + c.n
  return { ...c, late, total, rate: total ? Math.round(c.y / total * 100) : null }
}

/** today までの n 日（古い順） */
export function lastDays(n: number, today = localDateKey()): string[] {
  const out: string[] = []
  const d = _d(today)
  d.setDate(d.getDate() - (n - 1))
  for (let i = 0; i < n; i++) { out.push(localDateKey(d)); d.setDate(d.getDate() + 1) }
  return out
}

/** その月の日（YYYY-MM-DD の配列）と、1日の曜日 */
export function monthDays(year: number, month: number): { days: string[], firstDow: number } {
  const last = new Date(year, month + 1, 0).getDate()
  const days = Array.from({ length: last }, (_, i) => localDateKey(new Date(year, month, i + 1)))
  return { days, firstDow: new Date(year, month, 1).getDay() }
}
