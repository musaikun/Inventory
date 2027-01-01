// やることの「変えたところだけ」を今の1件に重ねる（SYNC-1・User決定 2026-12-03）。
//
// 以前は端末が1件を丸ごと送り、端末の時計（updatedAt）の新しい方で置き換えていた。そのため
// - 別の人が別のところ（日付と文面）を同時に直すと、先の変更が黙って消えた
// - 古い画面のまま文面を直すと、その間に付いた「済み」が取り消された（管理者のとき）
// - 時計の進んだ端末がいつも勝った
// 新しい端末は `changed`（変えた項目の名前）と `base`（変える前に見ていた値）を付けて送る。
// サーバーは今の行を正とし、changed の項目だけを送られた値にする。順番はサーバーの時刻で決める。
// changed の無い古い端末の送信は、これまでどおり丸ごと（index.js がこのモジュールを通さない）。

import type { TaskRow } from './d1Rows.js'
import { objField } from './unknownField.js'

/** 端末が変えられる項目。いっしょに動く項目は1つにまとめて扱う（担当の人・済みにした人） */
const GROUPS: Record<string, readonly string[]> = {
  text: ['text'], date: ['date'], dueTime: ['dueTime'], endTime: ['endTime'], category: ['category'],
  visibility: ['visibility'], progress: ['progress'], waitNote: ['waitNote'], deadline: ['deadline'],
  steps: ['steps'], note: ['note'], timeMode: ['timeMode'], notifyDone: ['notifyDone'],
  assign: ['assign', 'assigneeId', 'assigneeName'], assigneeId: ['assign', 'assigneeId', 'assigneeName'],
  assigneeName: ['assign', 'assigneeId', 'assigneeName'],
  doneAt: ['doneAt', 'doneBy', 'doneById'], deletedAt: ['deletedAt'],
}
/** 競合（同じところを別の人が先に直していた）を見る項目。担当・済みは誰がしたかが別に残るので見ない */
const WATCH: readonly (keyof TaskBody)[] = ['text', 'date', 'dueTime', 'endTime', 'category', 'visibility', 'waitNote', 'deadline', 'note', 'timeMode']

const _steps = (v: unknown): unknown[] => {
  let a: unknown = v
  if (typeof v === 'string') { try { a = JSON.parse(v) } catch { a = [] } }
  return Array.isArray(a) ? a : []
}

const _stepId = (s: unknown): string => String(objField(s, 'id') ?? '')
const _byId = (a: readonly unknown[]): Map<string, unknown> => new Map(a.map(s => [_stepId(s), s]))
/** サブタスクは1項目ずつ重ねる。2人が別の項目に✓を付けても、足す・消すと重なっても、どちらも残す（UX-001） */
function _mergeSteps(cur: readonly unknown[], base: readonly unknown[], sent: readonly unknown[]): unknown[] {
  const was = _byId(base), mine = _byId(sent), now = _byId(cur)
  const kept = cur.flatMap((s): unknown[] => {
    const id = _stepId(s), b = was.get(id), m = mine.get(id)
    if (!m) return b ? [] : [s]   // 送った人が消した／ほかの人が足した
    if (!b) return [m]
    const pick = (k: string): unknown => objField(objField(m, k) === objField(b, k) ? s : m, k)
    return [{ id, text: pick('text'), done: pick('done') }]
  })
  return [...kept, ...sent.filter(s => !now.has(_stepId(s)) && !was.has(_stepId(s)))]
}

/** taskRowToBody が読む tasks の列 */
export type TaskBodyRow = Pick<TaskRow, 'id' | 'task_date' | 'body' | 'created_by' | 'created_by_id' | 'created_at'
  | 'done_at' | 'done_by' | 'done_by_id' | 'deleted_at' | 'assign_mode' | 'assignee_id' | 'assignee_name' | 'due_time'
  | 'end_time' | 'category' | 'visibility' | 'progress' | 'wait_note' | 'deadline' | 'steps_json' | 'note' | 'time_mode' | 'notify_done'>

/** 端末が送る1件の形 */
export interface TaskBody {
  id: string
  date: string
  text: string
  createdBy: string
  createdById: string
  createdAt: string | null
  doneAt: string | null
  doneBy: string | null
  doneById: string | null
  deletedAt: string | null
  assign: string
  assigneeId: string | null
  assigneeName: string | null
  dueTime: string | null
  endTime: string | null
  category: string | null
  visibility: string | null
  progress: string | null
  waitNote: string | null
  deadline: string | null
  steps: unknown[]
  note: string | null
  timeMode: string | null
  notifyDone: boolean
}

/** tasks の行を、端末が送る1件の形にする */
export function taskRowToBody(row: TaskBodyRow): TaskBody {
  return {
    id: row.id, date: row.task_date ?? '', text: row.body ?? '',
    createdBy: row.created_by ?? '', createdById: row.created_by_id ?? '', createdAt: row.created_at ?? null,
    doneAt: row.done_at ?? null, doneBy: row.done_by ?? null, doneById: row.done_by_id ?? null,
    deletedAt: row.deleted_at ?? null,
    ..._bodyDetail(row),
  }
}

/** 担当・時刻・種類・手順など（taskRowToBody の後ろ半分。並びは同じ） */
function _bodyDetail(row: TaskBodyRow): Omit<TaskBody, 'id' | 'date' | 'text' | 'createdBy' | 'createdById' | 'createdAt' | 'doneAt' | 'doneBy' | 'doneById' | 'deletedAt'> {
  return {
    assign: row.assign_mode ?? 'anyone', assigneeId: row.assignee_id ?? null, assigneeName: row.assignee_name ?? null,
    dueTime: row.due_time ?? null, endTime: row.end_time ?? null, category: row.category ?? null,
    visibility: row.visibility ?? null, progress: row.progress ?? null, waitNote: row.wait_note ?? null,
    deadline: row.deadline ?? null, steps: _steps(row.steps_json), note: row.note ?? null,
    timeMode: row.time_mode ?? null, notifyDone: !!row.notify_done,
  }
}

const _norm = (v: unknown): string | null => {
  if (v === undefined || v === null || v === '') return null
  return typeof v === 'string' ? v.trim() : JSON.stringify(v)
}

/** 順番はサーバーの時刻。前の行が（時計の進んだ端末で）未来の時刻を持っていても、その後ろにする */
export function serverUpdatedAt(prevUpdatedAt: string | null | undefined, nowIso: string = new Date().toISOString()): string {
  const now = Date.parse(nowIso), prev = Date.parse(prevUpdatedAt || '')
  return new Date(Number.isFinite(prev) && prev >= now ? prev + 1 : now).toISOString()
}

/**
 * row は今の行（taskRowToBody に要る列と updated_at）、body は端末の送信（changed・base 付き。確かめる前）。
 * 返すのは重ねた1件と、同じところを先に直されていた項目
 */
export function mergeTaskPatch(
  row: TaskBodyRow & Pick<TaskRow, 'updated_at'>, body: unknown, nowIso: string = new Date().toISOString(),
): { body: Record<string, unknown>, conflicts: string[] } {
  const cur = taskRowToBody(row)
  const keys = new Set<string>()
  const changed = objField(body, 'changed')
  // 項目の名前は文字にして引く（表の鍵はもともと文字に変わる）。表が自分で持つ名前だけ（constructor などは知らない名前・BUG-001）
  for (const k of Array.isArray(changed) ? changed : []) {
    const name = String(k)
    for (const g of Object.hasOwn(GROUPS, name) ? GROUPS[name] ?? [] : []) keys.add(g)
  }
  const merged: Record<string, unknown> = { ...cur }
  for (const k of keys) merged[k] = objField(body, k) ?? null
  if (objField(body, 'restore') === true) { merged.restore = true; merged.deletedAt = null }
  const pushEndpoint = objField(body, 'pushEndpoint')
  if (typeof pushEndpoint === 'string') merged.pushEndpoint = pushEndpoint
  merged.updatedAt = serverUpdatedAt(row.updated_at, nowIso)
  const rawBase = objField(body, 'base')
  const base = rawBase && typeof rawBase === 'object' ? rawBase : null
  if (base && 'steps' in base && keys.has('steps')) merged.steps = _mergeSteps(cur.steps, _steps(base.steps), _steps(objField(body, 'steps')))
  const conflicts = base
    ? WATCH.filter(k => keys.has(k) && k in base && _norm(Reflect.get(base, k)) !== _norm(cur[k]) && _norm(objField(body, k)) !== _norm(cur[k]))
    : []
  return { body: merged, conflicts }
}
