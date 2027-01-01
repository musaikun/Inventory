// やることの1件の形と整え方（useTasks から分けた）。手元の一覧や画面の状態は持たない
import { isRecord } from '../composables/configShape'
import { timeModeOf } from '../../../shared/taskTime.js'
import { serverNow } from '../utils/clock.js'

export const TASK_TEXT_MAX = 200
export const TASK_NOTE_MAX = 500

/** イベント（やることではない出来事。済みの印は付けず、数にも入れない・過去の日にも入れられる・User決定 2026-11-11） */
export const EVENT_CATEGORIES = ['event']
export const isEvent = (t: unknown): boolean => isRecord(t) && typeof t.category === 'string' && EVENT_CATEGORIES.includes(t.category)
export const TASK_CATEGORIES = ['prep', 'clean', 'order', ...EVENT_CATEGORIES]   // 予定ボードの色（null＝やること・migration 0036）とイベント
export const TASK_ASSIGNS = ['anyone', 'all', 'person', 'none']
// ── 進行中（2026-10-23）──
export const PROGRESS = ['doing', 'waiting']

export const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
/** 日付（YYYY-MM-DD）か、いつか（''） */
export const dateOk = (d: unknown): boolean => d === '' || (typeof d === 'string' && DATE_RE.test(d))
export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/
/** 時刻 'HH:MM'。それ以外は null */
export const timeOrNull = (v: unknown): string | null => (typeof v === 'string' && TIME_RE.test(v) ? v : null)

/** その日の中は時刻の順、時刻なしは後ろ。同じなら追加した順 */
export interface TimeOrdered { dueTime?: string | null, createdAt?: string | null }
export const byTime = (a: TimeOrdered, b: TimeOrdered): number =>
  (a.dueTime ? 0 : 1) - (b.dueTime ? 0 : 1) || (a.dueTime || '').localeCompare(b.dueTime || '') || (a.createdAt || '').localeCompare(b.createdAt || '')

export interface AssignFields { assign: string, assigneeId: string | null, assigneeName: string | null }
/** 担当（段 2-4）: 'anyone'（誰でも）/ 'all'（全員）/ 'person'（特定の人・ID が無ければ誰でも）/ 'none'（未定） */
export function assignFields(a: unknown): AssignFields {
  const r = isRecord(a) ? a : {}
  const mode = typeof r.mode === 'string' && TASK_ASSIGNS.includes(r.mode) ? r.mode : 'anyone'
  const id = r.id ? String(r.id) : ''
  if (mode === 'person' && !id) return { assign: 'anyone', assigneeId: null, assigneeName: null }
  return { assign: mode, assigneeId: mode === 'person' ? id : null, assigneeName: mode === 'person' ? (r.name ? String(r.name) : '') : null }
}

export interface TaskStep { id: string, text: string, done: boolean }
export const newStepId = (): string => 's_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
/** サブタスクの数（Worker の taskStore.ts と同じ） */
export const STEPS_MAX = 20
/** サブタスク: 文面を整えて100文字まで、空は落とし、20個まで */
export function cleanSteps(a: unknown): TaskStep[] {
  return (Array.isArray(a) ? a : []).map((x: unknown) => {
    const r = isRecord(x) ? x : {}
    return { id: r.id ? String(r.id) : newStepId(), text: String(r.text ?? '').trim().slice(0, 100), done: !!r.done }
  }).filter(x => x.text).slice(0, STEPS_MAX)
}

/** 最後に動いた日からの日数（経過・状態の変更・作った日のうち新しいもの） */
export function idleDays(t: unknown, now: number = serverNow()): number {
  const r = isRecord(t) ? t : {}
  const note = isRecord(r.lastNote) ? r.lastNote.at : null
  const last = [note, r.updatedAt, r.createdAt].filter((v): v is string => typeof v === 'string' && !!v).sort().pop()
  return last ? Math.floor((now - Date.parse(last)) / 86400_000) : 0
}

export interface BuildOpts { visibility?: unknown, progress?: unknown, deadline?: unknown, note?: unknown, endTime?: unknown, category?: unknown, steps?: unknown, timeMode?: unknown, notifyDone?: unknown, planId?: unknown }
/** 作る人（端末名・ID・管理者か）と、作った時刻・新しい ID */
export interface TaskMaker { by: string, byId: string, admin: boolean, at: string, id: string }

/** 新しい1件の中身（日付・文面・担当・始まりの時刻） */
export interface TaskHead { date: unknown, text: unknown, assign: unknown, dueTime: unknown }

const _str = (v: unknown, list: readonly string[]): string | null => (typeof v === 'string' && list.includes(v) ? v : null)
/** 終わりの時刻（始まりより後のときだけ） */
const _endOf = (start: string | null, endTime: unknown): string | null => { const last = timeOrNull(endTime); return start && last && last > start ? last : null }

/** 渡されたときだけ持つ項目（時刻の意味・完了の通知・予定の ID・進行中・サブタスク・期限・備考） */
function _optional(opts: BuildOpts, start: string | null, end: string | null): Record<string, unknown> {
  const { progress = null, deadline = null, note = null, steps = null, timeMode, notifyDone, planId } = opts
  const prog = _str(progress, PROGRESS)
  const memo = String(note ?? '').trim()
  return {
    // 時刻の意味・完了の通知（対応する Worker のときだけ渡される・UX-001）
    ...(timeMode !== undefined ? { timeMode: timeModeOf(timeMode, start, end) } : {}),
    ...(notifyDone !== undefined ? { notifyDone: notifyDone === true } : {}),
    ...(typeof planId === 'string' && planId ? { planId } : {}),
    ...(prog ? { progress: prog, waitNote: null, steps: [], lastNote: null } : {}),
    // サブタスク（チェック表から・2026-11-07）。進行中でなくても持てる
    ...(Array.isArray(steps) && steps.length ? { steps: cleanSteps(steps) } : {}),
    // 期限（進行中の本当の期限・期限つきのやること）
    ...(typeof deadline === 'string' && DATE_RE.test(deadline) ? { deadline } : {}),
    // 備考（2026-10-26）
    ...(memo ? { note: memo.slice(0, TASK_NOTE_MAX) } : {}),
  }
}

/** 新しい1件を組む。文面が空か日付の形が違えば null */
export function buildTask({ date, text, assign, dueTime }: TaskHead, opts: BuildOpts, who: TaskMaker): Record<string, unknown> | null {
  const body = String(text ?? '').trim().slice(0, TASK_TEXT_MAX)
  if (!body || typeof date !== 'string' || !dateOk(date)) return null
  const start = date ? timeOrNull(dueTime) : null
  const end = _endOf(start, opts.endTime)
  return {
    id: who.id, date, text: body,
    createdBy: who.by, createdById: who.byId, createdAt: who.at,
    doneAt: null, doneBy: null, deletedAt: null, updatedAt: who.at,
    ...assignFields(assign), doneList: [], dueTime: start,
    // 予定ボード（2026-11-05）: 終わりの時刻（始まりより後のときだけ）と中身の種類
    endTime: end,
    category: _str(opts.category, TASK_CATEGORIES),
    visibility: opts.visibility === 'admins' && who.admin ? 'admins' : null,
    ..._optional(opts, start, end),
  }
}

/** 保存の返事でそろえる項目（サーバーが重ねた今の1件から読む） */
export const SERVER_KEYS = ['date', 'text', 'createdBy', 'createdById', 'createdAt', 'doneAt', 'doneBy', 'doneById', 'deletedAt', 'assign', 'assigneeId',
  'assigneeName', 'dueTime', 'endTime', 'timeMode', 'notifyDone', 'category', 'visibility', 'progress', 'waitNote', 'deadline', 'steps', 'note', 'updatedAt']

/**
 * サーバーの1件を取り込むか。サーバーが正（順番はサーバーの時刻）。手元に送り途中の変更がある1件だけ、時刻の新しい方を残す
 * （端末の時計が進んでいると、以前は他の人の変更をずっと取り込めなかった）
 */
export function takeRemote(remoteAt: unknown, localAt: unknown, dirty: boolean): boolean {
  const r = typeof remoteAt === 'string' ? remoteAt : ''
  const l = typeof localAt === 'string' ? localAt : ''
  return r > l || (!dirty && r !== l)
}
