/**
 * ホームの「本日の状況」に並べる行（User決定 2026-11-12・モック docs/mocks/home-status.html 案2）。
 * 今日のやること・定期（今日の回）・期限切れ・持ち越し・進行中を、同じ形（進み具合の棒）で1列に。
 * - 棒は済んだ割合（サブタスク・チェック表の項目。項目が無ければ 済み=1／まだ=0）
 * - 進行中は「予定ではここまで」の印（plan: 始まり〜締め切りの今日の位置 0..1）
 * - 札は3つだけ: 遅れ（時刻・締め切りを過ぎた）／本日まで／明日まで（締め切りの前日に限って）
 * - イベント（今日にかかる期間のもの）は、やることと混ぜずに別の欄（events）で返す。数には入れない（User 2026-11-24・11-25）
 *   並びは始まりの順（同じ日なら時刻の順）。maxEvents を超えた分は eventsMore
 * - 担当（who）はカードに名前で出す。メモは詳細の画面で読む（User 2026-12-28）
 * - 並び: 遅れ → 本日まで → 明日まで → 今日の時刻の順 → 今日の時刻なし → 締め切りの順。済んだものは出さない
 * 画面の状態に依らない純粋な関数（テストしやすいように）
 */

import { lateTime, timeWords } from '../../../shared/taskTime.js'
import { utcDateKey } from '../../../shared/dateKey.js'
import { isRecord } from '../composables/configShape.js'

/** やること・進行中・イベントの1件（useTasks の形のうち、ここで読むところ） */
export interface HomeTask {
  id: string; text: string; date: string
  timeMode?: string | null; dueTime?: string | null; endTime?: string | null; deadline?: string | null
  progress?: string | boolean | null; doneAt?: unknown; steps?: unknown
  assign?: string | null; assigneeName?: string | null
  note?: unknown; waitNote?: unknown; lastNote?: { body?: unknown } | null; createdAt?: string | null
}
/** 今日の定期（checklistsForDay の1件） */
export interface HomeChecklistDay {
  cl: { id: string; name: string; items?: readonly unknown[]; assign?: string | null; assigneeName?: string | null }
  slots: readonly { slot?: string | null; complete?: boolean; total: number; filled: number }[]
}
export type HomeTagKind = 'late' | 'today' | 'tmr'
export interface HomeTag { k: HomeTagKind; label: string }
export type HomeRef =
  | { type: 'task' | 'progress' | 'event'; id: string }
  | { type: 'list'; clId: string; slot: string | null | undefined; date?: string }
export interface HomeRow {
  key: string; ref: HomeRef; title: string; kind: string; time: string; words?: string; past?: boolean
  pct: number; plan: number | null; tag: HomeTag | null
  who: string; left: string; note: string; right: string
}
export interface HomeEvent {
  key: string; ref: HomeRef; title: string; time: string; right: string; ends: boolean; endTime: string; note: string
}
export interface HomeCarried {
  cl: { id: string; name?: string; items?: unknown; assign?: unknown; assigneeName?: unknown }
  date: string; slot: string; filled: number; total: number
}
export interface HomeStatusInput {
  today: string; now?: string | null
  tasks?: readonly HomeTask[]; overdue?: readonly HomeTask[]; carry?: readonly HomeTask[]
  checklists?: readonly HomeChecklistDay[]; carried?: readonly HomeCarried[]   // 持ち越している定期の回（carriedRoutines）
  progress?: readonly HomeTask[]; events?: readonly HomeTask[]
  isDone?: (t: HomeTask) => boolean
}
export interface HomeStatus {
  rows: HomeRow[]; more: number; progressCount: number
  events: HomeEvent[]; eventsMore: number; eventCount: number
}

const _min = (hm: unknown): number => { const [h = NaN, m] = String(hm).split(':').map(Number); return h * 60 + (m || 0) }
const _md = (d: unknown): string => { const k = String(d); return `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))}` }
const _hm = (t: unknown): string => String(t).replace(/^0/, '')
const _day = (d: unknown): number => { const k = String(d); return Date.UTC(Number(k.slice(0, 4)), Number(k.slice(5, 7)) - 1, Number(k.slice(8, 10))) }
const _diff = (a: unknown, b: unknown): number => Math.round((_day(a) - _day(b)) / 86400_000)   // a - b（日）
const _addDay = (k: unknown, n: number): string => utcDateKey(_day(k) + n * 86400_000)   // 日付の文字の上の足し算（UTC の暦で数える）
const _who = (t: { assign?: string | null; assigneeName?: string | null }): string => (t.assign === 'person' ? (t.assigneeName || '') : t.assign === 'all' ? '全員' : '')   // 「誰でも」（スタッフのいない店の既定）は出さない
const _steps = (t: HomeTask): { done: number; total: number } => { const s: readonly unknown[] = Array.isArray(t.steps) ? t.steps : []; return { done: s.filter(x => isRecord(x) && x.done).length, total: s.length } }

const RANK: Record<HomeTagKind, number> = { late: 0, today: 1, tmr: 2 }
// ホームの行の2行目に出す一言（備考の1行目・User 2026-11-29「ある程度詳細を」）
const _note = (v: unknown): string => (String(v ?? '').trim().split('\n')[0] ?? '').slice(0, 60)

interface Ctx { today: string, tomorrow: string, nowMin: number, isDone: (t: HomeTask) => boolean }
/** 並べる行と、その組（並び）・組の中の並びのキー */
type Entry = [HomeRow, number, unknown]

/** 締め切り（日付）から札 */
function _dueTag(c: Ctx, d: string | null | undefined): HomeTag | null {
  if (!d) return null
  if (d < c.today) return { k: 'late', label: `${_diff(c.today, d)}日遅れ` }
  if (d === c.today) return { k: 'today', label: '本日まで' }
  if (d === c.tomorrow) return { k: 'tmr', label: '明日まで' }
  return null
}
const _pct = (done: number, total: number): number => (total ? done / total : 0)
const _stepsLeft = (s: { done: number, total: number }): string => (s.total ? `サブタスク ${s.done}/${s.total}` : '')
const _taskBase = (t: HomeTask): Pick<HomeRow, 'key' | 'ref' | 'title' | 'kind' | 'plan' | 'who' | 'note'> =>
  ({ key: t.id, ref: { type: 'task', id: t.id }, title: t.text, kind: '', plan: null, who: _who(t), note: '' })

/** 今日のやること（進行中・済んだものは出さない） */
function _todayRows(c: Ctx, tasks: readonly HomeTask[]): Entry[] {
  return tasks.filter(t => !t.progress && !c.isDone(t)).map((t): Entry => {
    const s = _steps(t)
    const lateAt = lateTime(t.dueTime, t.endTime, t.timeMode)   // 「から」だけのものは、その日のうちは遅れにしない
    const late = !!lateAt && _min(lateAt) < c.nowMin
    const words = timeWords(t.dueTime, t.endTime, t.timeMode, _hm)
    return [{
      ..._taskBase(t), time: t.dueTime || '', pct: _pct(s.done, s.total),
      tag: late ? { k: 'late', label: '遅れ' } : _dueTag(c, t.deadline), left: _stepsLeft(s), words,
      right: t.dueTime ? `本日 ${words}` : t.deadline && t.deadline > c.today ? `${_md(t.deadline)}まで` : '本日',
    }, t.dueTime ? 0 : 1, t.dueTime || '']
  })
}

/** 期限切れ（前の日のやること）。過ぎたタスク（ホームでは別の欄・User 2026-12-06） */
function _overdueRows(c: Ctx, overdue: readonly HomeTask[]): Entry[] {
  return overdue.filter(t => !c.isDone(t)).map((t): Entry => {
    const s = _steps(t)
    const from = t.deadline && t.deadline < c.today ? t.deadline : t.date
    return [{
      ..._taskBase(t), time: '', past: true, pct: _pct(s.done, s.total), tag: { k: 'late', label: `${_diff(c.today, from)}日遅れ` },
      left: _stepsLeft(s), right: _md(t.date),
    }, -1, t.date]
  })
}

/** 持ち越し（期限つき・まだ締め切り前） */
function _carryRows(c: Ctx, carry: readonly HomeTask[]): Entry[] {
  return carry.filter(t => !c.isDone(t)).map((t): Entry => {
    const s = _steps(t)
    return [{
      ..._taskBase(t), time: '', pct: _pct(s.done, s.total), tag: _dueTag(c, t.deadline),
      left: _stepsLeft(s), right: t.deadline === c.today ? '本日まで' : `${_md(t.deadline)}まで`,
    }, 2, t.deadline]
  })
}

/** 定期（今日の回）。済んだ回は出さない */
function _listRows(c: Ctx, checklists: readonly HomeChecklistDay[]): Entry[] {
  return checklists.flatMap(r => r.slots.flatMap((s, i): Entry[] => {
    if (s.complete) return []
    const late = !!s.slot && _min(s.slot) < c.nowMin
    const simple = !s.total || (s.total === 1 && r.cl.items?.length === 0)
    return [[{
      key: `cl:${r.cl.id}:${s.slot}`, ref: { type: 'list', clId: r.cl.id, slot: s.slot }, title: r.slots.length > 1 ? `${r.cl.name}（${i + 1}回目）` : r.cl.name, kind: '繰り返し', time: s.slot || '',
      pct: _pct(s.filled, s.total), plan: null, tag: late ? { k: 'late', label: '遅れ' } : null,
      who: _who(r.cl), left: simple ? '' : `${s.filled}/${s.total}`, note: '',
      right: s.slot ? `本日 ${_hm(s.slot)}` : '本日',
    }, s.slot ? 0 : 1, s.slot || '']]
  }))
}

/** 持ち越している定期（前の日の回・済むまで残す） */
function _carriedRows(c: Ctx, carried: readonly HomeCarried[]): Entry[] {
  return carried.map((s): Entry => [{
    key: `cl:${s.cl.id}:${s.date}:${s.slot}`, ref: { type: 'list', clId: s.cl.id, slot: s.slot, date: s.date }, title: s.cl.name ?? '', kind: '繰り返し', time: '',
    past: true, pct: _pct(s.filled, s.total), plan: null, tag: { k: 'late', label: `${_diff(c.today, s.date)}日遅れ` },
    who: s.cl.assign === 'person' && typeof s.cl.assigneeName === 'string' ? s.cl.assigneeName : '',
    left: Array.isArray(s.cl.items) && s.cl.items.length ? `${s.filled}/${s.total}` : '', note: '', right: `${_md(s.date)}${s.slot ? ` ${_hm(s.slot)}` : ''}の分`,
  }, -1, s.date])
}

/** 進行中の「予定ではここまで」（始まり〜締め切りの今日の位置 0..1） */
function _plan(start: string, deadline: string | null | undefined, today: string): number | null {
  if (!deadline) return null
  const S = _day(start), E = _day(deadline), T = _day(today)
  return E > S ? Math.min(1, Math.max(0, (T - S) / (E - S))) : 1
}
/** 進行中の期間の言葉 */
function _span(start: string, deadline: string | null | undefined, today: string): string {
  if (start > today) return `${_md(start)}から`
  if (!deadline) return `${_md(start)}〜 締め切り未定`
  return `${_md(start)}〜${deadline === today ? '本日' : _md(deadline)}`
}
const _waiting = (t: HomeTask): boolean => t.progress === 'waiting'

/** 進行中（予定ではここまでの印つき） */
function _progressRows(c: Ctx, progress: readonly HomeTask[]): Entry[] {
  return progress.filter(t => !t.doneAt).map((t): Entry => {
    const s = _steps(t)
    const start = t.date || (t.createdAt || '').slice(0, 10) || c.today
    return [{
      key: t.id, ref: { type: 'progress', id: t.id }, title: t.text, kind: '進行中', time: '',
      pct: _pct(s.done, s.total), plan: _plan(start, t.deadline, c.today), tag: _dueTag(c, t.deadline),
      who: _who(t),
      left: [s.total ? `サブタスク ${s.done}/${s.total}` : '', _waiting(t) && !t.waitNote ? '待ち' : ''].filter(Boolean).join(' ・ '),
      // 待っているもの → 最後の経過（メモは文ではなく印で出す・User 2026-12-15）
      note: _waiting(t) && t.waitNote ? `待ち: ${_note(t.waitNote)}` : _note(t.lastNote?.body),
      right: _span(start, t.deadline, c.today),
    }, 3, t.deadline || '9999']
  })
}

/** イベント（今日にかかるもの）。やることとは別の欄。並びは始まりの順（同じ日なら時刻の順） */
function _eventRows(today: string, events: readonly HomeTask[]): HomeEvent[] {
  return events.map((t): HomeEvent & { start: string; end: string } => {
    const end = t.deadline && t.deadline > t.date ? t.deadline : t.date
    const when = t.dueTime ? ` ${_hm(t.dueTime)}${t.endTime ? `〜${_hm(t.endTime)}` : ''}` : ''
    return {
      key: t.id, ref: { type: 'event', id: t.id }, title: t.text, start: t.date, end, time: t.dueTime || '',
      right: end === t.date ? `本日${when}` : end === today ? `${_md(t.date)}〜本日まで` : `${_md(t.date)}〜${_md(end)}`,
      ends: end === today, endTime: t.endTime || '', note: _note(t.note),
    }
  }).sort((a, b) => a.start.localeCompare(b.start) || a.time.localeCompare(b.time))
    .map(({ start, end, ...r }) => r)   // time は残す（ホームのイベントの札に出す・2026-11-29）
}

/**
 * today は 'YYYY-MM-DD'、now は 'HH:MM'。
 * tasks = 今日のやること（tasksOn。進行中を含んでいてもよい・外す）・overdue = 期限切れ（overdueTasks）・
 * carry = 期限つきで前の日に作ったもの（carriedTasks）・checklists = 今日の定期（checklistsForDay）・
 * progress = 進行中（progressTasks）・events = 今日にかかるイベント（eventsOn）・
 * isDone = 済んだか（「全員」は自分が印を付けたか）。
 * max は出す行の上限（残りは more）、maxEvents は出すイベントの上限（残りは eventsMore）
 */
export function homeStatus(
  { today, now, tasks = [], overdue = [], carry = [], checklists = [], carried = [], progress = [], events = [], isDone = t => !!t.doneAt }: HomeStatusInput,
  max: number = 8, maxEvents: number = 3,
): HomeStatus {
  const c: Ctx = { today, tomorrow: _addDay(today, 1), nowMin: _min(now || '00:00'), isDone }
  const entries: Entry[] = [
    ..._todayRows(c, tasks), ..._overdueRows(c, overdue), ..._carryRows(c, carry),
    ..._listRows(c, checklists), ..._carriedRows(c, carried), ..._progressRows(c, progress),
  ]
  const rows = entries.map(([r, group, key]) => ({ ...r, sort: [r.tag ? RANK[r.tag.k] : 3, group, key] as const }))
  const evs = _eventRows(today, events)
  rows.sort((a, b) => a.sort[0] - b.sort[0] || a.sort[1] - b.sort[1] || String(a.sort[2]).localeCompare(String(b.sort[2])))
  const out = rows.map(({ sort, ...r }) => r)
  return { rows: out.slice(0, max), more: Math.max(0, out.length - max), progressCount: progress.filter(t => !t.doneAt).length,
    events: evs.slice(0, maxEvents), eventsMore: Math.max(0, evs.length - maxEvents), eventCount: evs.length }
}
