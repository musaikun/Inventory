// ── カレンダーのやること（migration 0020・User決定 2026-10-04）──────────────────
// 店で共有するTODO。消すときも行は残し deleted_at を立てる（他の端末へ「消した」を届けるため）。
// 端末どうしで同じ1件を変えたら、updated_at の新しい方を残す。
// storeHandler.js から移した（REF-001）。経路から呼ぶ名前は storeHandler.js からも今のまま読める
import { batchWithLog } from './changeLog.js'
import { canUnmark } from '../../shared/taskRights.js'
import { timeModeOf } from '../../shared/taskTime.js'
import { dayJst } from './taskWrite.js'
import type { TaskWriteResult } from './taskWrite.js'
import { _now, clampClientIso, _sinceDate } from './workerUtils.js'
import { _tooLarge } from './storeLimits.js'
import { getField } from './unknownField.js'
import type { TaskRow, TaskNoteRow, StaffRow } from './d1Rows.js'
import { FLOW_COLS, taskFlowView, type TaskFlowCols } from './taskFlowRow.js'

const TASK_BODY_MAX = 200
const _TASK_ID = /^[\w-]{1,64}$/
const _DATE = /^\d{4}-\d{2}-\d{2}$/
const _HHMM = /^([01]\d|2[0-3]):[0-5]\d$/
export const TASK_ASSIGN: readonly string[] = ['anyone', 'all', 'person', 'none']
export const TASK_PROGRESS: readonly string[] = ['doing', 'waiting']
export const TASK_CATEGORY: readonly string[] = ['prep', 'clean', 'order', 'event']   // 予定ボードの色（NULL＝やること・migration 0036）。event＝イベント（やることではない出来事・期間は deadline＝終わりの日・2026-11-11）
const STEPS_MAX = 20

/** 決まった言葉のどれかか（文字でなければ違う） */
const _oneOf = (list: readonly string[], v: unknown): v is string => typeof v === 'string' && list.includes(v)

/** 「全員」のやることの印 [{ id, name, at }]。at は書かれたまま返す */
interface DoneMark { id: string, name: string, at: unknown }
function _doneList(json: string | null | undefined): DoneMark[] {
  try {
    const a: unknown = JSON.parse(json || '[]')
    if (!Array.isArray(a)) return []
    return a.flatMap((x: unknown): DoneMark[] => {
      const id = getField(x, 'id')
      return x && typeof id === 'string' ? [{ id, name: String(getField(x, 'name') ?? ''), at: getField(x, 'at') ?? null }] : []
    })
  } catch { return [] }
}
/** 印の時刻を dayJst に渡せる文字へ。dayJst(v) は Date.parse(v || '') なので、偽は ''・それ以外は String(v) にしても日付は同じ */
const _atText = (v: unknown): string => (typeof v === 'string' ? v : v ? String(v) : '')
function _short(v: unknown, n: number): string { return typeof v === 'string' ? v.trim().slice(0, n) : '' }
function _iso(v: unknown): string | null { return typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null }

/** 小さな手順 [{ id, text, done }] */
interface Step { id: string, text: string, done: boolean }
export function readSteps(v: unknown): Step[] {
  let a: unknown = v
  if (typeof v === 'string') { try { a = JSON.parse(v) } catch { return [] } }
  if (!Array.isArray(a)) return []
  return a.flatMap((x: unknown): { id: string, text: string, x: unknown }[] => {
    const id = getField(x, 'id'), text = getField(x, 'text')
    return x && typeof id === 'string' && /^[\w-]{1,64}$/.test(id) && typeof text === 'string' && text.trim() ? [{ id, text, x }] : []
  }).slice(0, STEPS_MAX).map(s => ({ id: s.id, text: s.text.trim().slice(0, 100), done: !!getField(s.x, 'done') }))
}

/** 本体と同じ batch に入れる記録の文の条件（その版の行が書けたときだけ記録を足す） */
interface LogGuard { sql: string, binds: readonly unknown[] }
/** 書く・印を付ける人（スタッフ ID か端末 ID） */
interface Who { id?: string | null, name?: unknown }
type Fail = { _status: number, code?: string, error: string }

type TaskGetRow = Pick<TaskRow, 'rework_by' | 'rework_reason' | 'reopen_count' | 'handoff_to' | 'handoff_declined' | 'claimed_by' | 'id' | 'task_date' | 'body' | 'created_by' | 'created_by_id' | 'created_at' | 'done_at' | 'done_by' | 'done_by_id'
  | 'deleted_at' | 'updated_at' | 'assign_mode' | 'assignee_id' | 'assignee_name' | 'done_list_json' | 'due_time' | 'prev_done_at' | 'prev_done_by_id'
  | 'kind' | 'ref_id' | 'visibility' | 'progress' | 'wait_note' | 'deadline' | 'steps_json' | 'last_note' | 'last_note_by' | 'last_note_at'
  | 'note' | 'end_time' | 'category' | 'time_mode' | 'notify_done' | Exclude<keyof TaskFlowCols, 'rework_alerted_at'>> & { notice_at: string | null }

// GET /store/:code/tasks?sinceDays=N … N日前以降の日付のやること（消したものも含む）と、まだ終わっていない古いもの。
// 「いつか」（日付なし＝task_date ''）は、終わっていないものと N日以内に終えた・消したもの（2026-10-13）
// 端末の同期（sinceDays なし）には、日付が古くても、この間に消した・終えたものを返す。返さないと、長く進行中だったものがほかの端末に残る（2026-12-24）
// アプリが自動で作るやること（id 'auto_…'）を人が消した行は、いつまでも返す（消したら二度と作らない目印・2026-11-29）
export async function handleTasksGet(db: D1Database, code: string, sinceDays: unknown, { admin = true, viewer = '' }: { admin?: boolean, viewer?: string } = {}) {
  const since = _sinceDate(sinceDays, 120)
  const rows = (await db.prepare(`
    SELECT (SELECT notice_at FROM task_reassign WHERE shop_code=tasks.shop_code AND task_id=tasks.id AND actor_id=?) AS notice_at,
      id, task_date, body, created_by, created_by_id, created_at, done_at, done_by, done_by_id, deleted_at, updated_at,
      rework_by, rework_reason, reopen_count, handoff_to, handoff_declined, claimed_by, assign_mode, assignee_id, assignee_name, done_list_json, due_time, prev_done_at, prev_done_by_id, kind, ref_id, visibility,
      progress, wait_note, deadline, steps_json, last_note, last_note_by, last_note_at, note, end_time, category, time_mode, notify_done,
      ${FLOW_COLS}
    FROM tasks WHERE shop_code = ? AND (task_date >= ? OR (done_at IS NULL AND deleted_at IS NULL)
      OR (?=1 AND ((done_at IS NOT NULL AND updated_at >= ? AND (reopen_count > 0 OR done_by_id=?))
        OR (rework_by IS NOT NULL AND (done_by_id=? OR rework_by=? OR ?=1))))
      OR (?=1 AND (deleted_at >= ? OR done_at >= ?))
      OR (task_date = '' AND updated_at >= ?)
      OR (deleted_at IS NOT NULL AND id LIKE 'auto!_%' ESCAPE '!'))
      AND (visibility IS NULL OR ? = 1)
    ORDER BY task_date DESC LIMIT 2000
  `).bind(viewer, code, since, viewer && sinceDays == null ? 1 : 0, since, viewer, viewer, viewer, admin ? 1 : 0, sinceDays == null ? 1 : 0, since, since, since, admin ? 1 : 0).all<TaskGetRow>()).results ?? []   // 管理者だけのやることは管理者にだけ（2026-10-15）
  return rows.map(r => _taskView(r, viewer, admin))
}

/** 再対応（やり直しの依頼）の見え方: 見る人が完了した人・頼んだ人・ほか。対象でないやることは null */
function _reworkOf(r: TaskGetRow, viewer: string): string | null {
  if (!viewer || !r.done_at || r.closed_at || !r.done_by_id || r.assign_mode === 'all' || r.visibility || r.kind) return null
  if (r.deleted_at || r.category === 'event' || r.created_by === 'pantops' || r.id.startsWith('auto_')) return null
  if (r.done_by_id === viewer) return r.rework_by && !r.rework_answer ? 'received' : 'mine'
  if (r.rework_by === viewer) return 'sent'
  return r.rework_by ? 'pending' : 'other'
}

/** 引き継ぎの見え方: 頼んだ担当には sent・declined、頼まれた人には received */
function _handoffOf(r: TaskGetRow, viewer: string): 'declined' | 'sent' | 'received' | 'none' {
  if (!viewer) return 'none'
  if (r.handoff_to && r.assignee_id === viewer) return r.handoff_declined ? 'declined' : 'sent'
  return r.handoff_to === viewer && !r.handoff_declined ? 'received' : 'none'
}

/** 担当・時刻・種類（予定ボード・migration 0036 の終わりの時刻と中身の種類も） */
function _assignAndTime(r: TaskGetRow) {
  return {
    assign: _oneOf(TASK_ASSIGN, r.assign_mode) ? r.assign_mode : 'anyone',
    assigneeId: r.assignee_id ?? null, assigneeName: r.assignee_name ?? null,
    doneList: _doneList(r.done_list_json),
    dueTime: r.due_time ?? null,
    endTime: r.end_time ?? null, category: _oneOf(TASK_CATEGORY, r.category) ? r.category : null,
    timeMode: timeModeOf(r.time_mode, r.due_time, r.end_time), notifyDone: !!r.notify_done,
  }
}

/** 取り消した元の完了・自動で作ったものの種類・見せる範囲・進行中（migration 0031: 日付は「次に見る日」）・経過 */
function _stateAndProgress(r: TaskGetRow) {
  return {
    // その日のうちに取り消した元の完了（同じ人が付け直したら元の時刻へ・2026-10-14）
    prevDoneAt: r.prev_done_at ?? null, prevDoneById: r.prev_done_by_id ?? null,
    // アプリが自動で作ったやること（'staff_join' ＝ 参加申請。人の手では完了・直す・消すができない）
    kind: r.kind ?? null, refId: r.ref_id ?? null,
    visibility: r.visibility === 'admins' ? 'admins' : null,
    progress: _oneOf(TASK_PROGRESS, r.progress) ? r.progress : null,
    waitNote: r.wait_note ?? null, deadline: r.deadline ?? null, steps: readSteps(r.steps_json), note: r.note ?? null,
    lastNote: r.last_note ? { body: r.last_note, by: r.last_note_by ?? '', at: r.last_note_at ?? null } : null,
  }
}

/** 端末へ返す1件（見る人ごとに再対応・引き継ぎの見え方が変わる） */
function _taskView(r: TaskGetRow, viewer: string, admin: boolean) {
  return {
    id: r.id, date: r.task_date, text: r.body,
    createdBy: r.created_by ?? '', createdById: r.created_by_id ?? '', createdAt: r.created_at,
    doneAt: r.done_at ?? null, doneBy: r.done_by ?? null, doneById: r.done_by_id ?? null,
    deletedAt: r.deleted_at ?? null, updatedAt: r.updated_at,
    reopenCount: r.reopen_count ?? 0,
    ...taskFlowView(r, viewer, admin),
    rework: _reworkOf(r, viewer),
    reworkReason: viewer && (admin || viewer === r.done_by_id || viewer === r.rework_by) ? r.rework_reason : null,
    reassignment: r.notice_at ?? null,
    handoff: _handoffOf(r, viewer),
    handoffTo: viewer && viewer === r.assignee_id ? r.handoff_to : null,
    claimed: !!r.claimed_by && r.claimed_by === r.assignee_id,
    ..._assignAndTime(r),
    ..._stateAndProgress(r),
  }
}

/** 書いた1件（応答の task・記録の logFor に渡す） */
export interface TaskOut {
  id: string, date: string, text: string, updatedAt: string
  createdBy: string, createdById: string, createdAt: string
  doneAt: string | null, doneBy: string | null, doneById: string | null, deletedAt: string | null
  assign: string, dueTime: string | null, visibility: 'admins' | null
  progress: string | null, waitNote: string | null, deadline: string | null, steps: Step[], note: string | null, category: string | null
  timeMode?: string | null, notifyDone?: boolean
  endTime?: string | null, assigneeId?: string | null, assigneeName?: string | null
  prevDoneAt?: string | null | undefined, prevDoneById?: string | null
}
type KeepPrev = NonNullable<TaskWriteResult['keepPrev']>

type Field = (k: string) => unknown
const _ok = <T extends string>(list: readonly T[], v: unknown): T | null => list.find(k => k === v) ?? null
const _time = (v: unknown): string | null => (typeof v === 'string' && _HHMM.test(v) ? v : null)

/** 本文の中身（文面・日付・作った人・完了・削除）。合わなければ断る応答 */
function _taskBase(f: Field): Pick<TaskOut, 'id' | 'date' | 'text' | 'updatedAt' | 'createdBy' | 'createdById' | 'createdAt' | 'doneAt' | 'doneBy' | 'doneById' | 'deletedAt'> | Fail {
  const rawId = f('id'), rawDate = f('date')
  const id = typeof rawId === 'string' ? rawId : ''
  const date = typeof rawDate === 'string' ? rawDate : null
  const text = _short(f('text'), TASK_BODY_MAX)
  // 端末の時刻は未来すぎれば今（CLOCK-001。差分の送信ではルーターがサーバーの時刻を入れている）
  const updatedAt = clampClientIso(_iso(f('updatedAt')) ?? _now())
  // 日付は YYYY-MM-DD か ''（いつか＝日付を決めていない・2026-10-13）
  if (!_TASK_ID.test(id) || date === null || !(date === '' || _DATE.test(date)) || !text) {
    return { _status: 400, code: 'invalid_task', error: 'やることの内容が正しくありません' }
  }
  const done = !!f('doneAt')
  return {
    id, date, text, updatedAt,
    createdBy: _short(f('createdBy'), 40), createdById: _short(f('createdById'), 64),
    createdAt: _iso(f('createdAt')) ?? updatedAt,
    doneAt: _iso(f('doneAt')), doneBy: done ? _short(f('doneBy'), 40) : null,
    doneById: done ? (_short(f('doneById'), 64) || null) : null,
    deletedAt: _iso(f('deletedAt')),
  }
}

/** 担当・時刻・見せる範囲・進行中・備考・種類 */
function _taskDetail(f: Field): Pick<TaskOut, 'assign' | 'dueTime' | 'visibility' | 'progress' | 'waitNote' | 'deadline' | 'steps' | 'note' | 'category'> {
  const deadline = f('deadline')
  return {
    assign: _ok(TASK_ASSIGN, f('assign')) ?? 'anyone',
    // その日の時刻（TODO 本格化 A）。'HH:MM' 以外は時刻なし
    dueTime: _time(f('dueTime')),
    // 'admins' ＝ オーナーと管理者だけに見せる（2026-10-15。付けられるのは管理者だけ・ルーターで確かめる）
    visibility: f('visibility') === 'admins' ? 'admins' : null,
    // 進行中（migration 0031）
    progress: _ok(TASK_PROGRESS, f('progress')),
    waitNote: _short(f('waitNote'), 60) || null,
    deadline: typeof deadline === 'string' && _DATE.test(deadline) ? deadline : null,
    steps: readSteps(f('steps')),
    // 備考（migration 0033）
    note: _short(f('note'), 500) || null,
    category: _ok(TASK_CATEGORY, f('category')),
  }
}

/** 終わりの時刻・時刻の決め方・完了の通知・担当の人（送ってこない古い端末は変えていない扱い。保存でも前の値を残し、記録にも出さない） */
function _taskExtra(f: Field, t: Pick<TaskOut, 'dueTime' | 'assign'>): Pick<TaskOut, 'endTime' | 'timeMode' | 'notifyDone' | 'assigneeId' | 'assigneeName'> {
  // 終わりの時刻（migration 0036）: 始まり（dueTime）より後のときだけ
  const end = _time(f('endTime'))
  const endTime = t.dueTime && end && end > t.dueTime ? end : null
  const timeMode = f('timeMode'), notifyDone = f('notifyDone'), person = t.assign === 'person'
  return {
    endTime,
    ...(timeMode !== undefined ? { timeMode: timeModeOf(timeMode, t.dueTime, endTime) } : {}),
    ...(notifyDone !== undefined ? { notifyDone: notifyDone === true } : {}),
    assigneeId: person ? (_short(f('assigneeId'), 64) || null) : null,
    assigneeName: person ? (_short(f('assigneeName'), 40) || null) : null,
  }
}

/** 端末の送った1件を、書く形へ。合わなければ断る応答 */
function _taskOut(f: Field): TaskOut | Fail {
  const base = _taskBase(f)
  if ('error' in base) return base
  const detail = _taskDetail(f)
  const t: TaskOut = { ...base, ...detail, ..._taskExtra(f, detail) }
  if (t.assign === 'person' && !t.assigneeId) return { _status: 400, code: 'invalid_task', error: '担当の人を選んでください' }
  // 「全員」の完了は印から決める（端末の送った完了の時刻は使わない）
  if (t.assign === 'all') { t.doneAt = null; t.doneBy = null; t.doneById = null }
  return t
}

type Checked = Pick<TaskRow, "assign_mode" | "assignee_id" | "done_at" | "rework_by">
/** やることを書く文。完了済みのまま別の変更（日付など）が来たら、完了した人は前のまま（変えた人で上書きしない） */
function _upsertStatement(db: D1Database, code: string, t: TaskOut, { f, keepPrev, checked }: { f: Field, keepPrev: KeepPrev | null, checked: Checked | null }): D1PreparedStatement {
  const sent = (k: string): 1 | 0 => (f(k) !== undefined ? 1 : 0)
  return db.prepare(`
    INSERT INTO tasks (id, shop_code, task_date, body, created_by, created_by_id, created_at, done_at, done_by, done_by_id, deleted_at, updated_at,
      assign_mode, assignee_id, assignee_name, due_time, visibility, progress, wait_note, deadline, steps_json, note, end_time, category, time_mode, notify_done, plan_id)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?,
      (SELECT e.id FROM tasks e WHERE e.id = ? AND e.shop_code = ? AND e.category = 'event' AND e.deleted_at IS NULL))
    ON CONFLICT(id) DO UPDATE SET
      task_date = excluded.task_date, body = excluded.body, due_time = excluded.due_time, visibility = excluded.visibility,
      progress = excluded.progress, wait_note = excluded.wait_note, deadline = excluded.deadline, steps_json = excluded.steps_json, note = excluded.note,
      end_time = CASE WHEN ? = 1 THEN excluded.end_time ELSE tasks.end_time END,
      category = CASE WHEN ? = 1 THEN excluded.category ELSE tasks.category END,
      time_mode = CASE WHEN ? = 1 THEN excluded.time_mode ELSE tasks.time_mode END,
      notify_done = CASE WHEN ? = 1 THEN excluded.notify_done ELSE tasks.notify_done END,
      assign_mode = excluded.assign_mode, assignee_id = excluded.assignee_id, assignee_name = excluded.assignee_name,
      done_at = CASE WHEN excluded.assign_mode = 'all' THEN tasks.done_at ELSE excluded.done_at END,
      done_by    = CASE WHEN tasks.done_at IS NOT NULL AND excluded.done_at IS NOT NULL THEN tasks.done_by    ELSE excluded.done_by    END,
      done_by_id = CASE WHEN tasks.done_at IS NOT NULL AND excluded.done_at IS NOT NULL THEN tasks.done_by_id ELSE excluded.done_by_id END,
      deleted_at = excluded.deleted_at, updated_at = excluded.updated_at,
      prev_done_at    = CASE WHEN ? = 1 THEN ? ELSE tasks.prev_done_at END,
      prev_done_by_id = CASE WHEN ? = 1 THEN ? ELSE tasks.prev_done_by_id END
    WHERE tasks.shop_code = excluded.shop_code AND tasks.updated_at <= excluded.updated_at
      AND (? = 0 OR (tasks.assign_mode IS ? AND tasks.assignee_id IS ? AND tasks.done_at IS ? AND tasks.rework_by IS ?))
  `).bind(t.id, code, t.date, t.text, t.createdBy, t.createdById, t.createdAt, t.doneAt, t.doneBy, t.doneById, t.deletedAt, t.updatedAt,
    t.assign, t.assigneeId, t.assigneeName, t.dueTime, t.visibility,
    t.progress, t.waitNote, t.deadline, t.steps.length ? JSON.stringify(t.steps) : null, t.note, t.endTime, t.category, t.timeMode ?? null, t.notifyDone ? 1 : 0,
    // 関係する予定は作るときだけ（同じ店のイベントのときだけ入る）
    _short(f('planId'), 64) || null, code,
    // 終わりの時刻・種類を知らない古い端末（キーなし）は前の値を残す
    sent('endTime'), sent('category'), sent('timeMode'), sent('notifyDone'),
    keepPrev ? 1 : 0, keepPrev?.prevDoneAt ?? null, keepPrev ? 1 : 0, keepPrev?.prevDoneById ?? null,
    checked ? 1 : 0, checked?.assign_mode ?? null, checked?.assignee_id ?? null, checked?.done_at ?? null, checked?.rework_by ?? null)
}

/**
 * POST /store/:code/tasks … 1件を作る・変える（完了・取り消し・削除も同じ経路）。
 * 戻り値の created = この要求で新しく作られた（通知を送る対象）
 */
export async function handleTaskUpsert(
  db: D1Database, code: string, body: unknown = {}, keepPrev: KeepPrev | null = null,
  { checked = null, logFor = null }: { checked?: Pick<TaskRow, "assign_mode" | "assignee_id" | "done_at" | "rework_by"> | null, logFor?: ((t: TaskOut, guard: LogGuard) => D1PreparedStatement[]) | null } = {},
): Promise<Fail | { ok: true, created: false, stale: true } | { ok: true, created: boolean, task: TaskOut }> {
  if (_tooLarge(body)) return { _status: 413, error: 'データサイズが大きすぎます' }
  // 今の動きのまま: 本文が null なら読めずに落ちる（JS の body.id と同じ）
  if (body === null) throw new TypeError("Cannot read properties of null (reading 'id')")
  const f = (k: string): unknown => getField(body, k)
  const t = _taskOut(f)
  if ('error' in t) return t
  const { id, updatedAt } = t
  const prev = await db.prepare('SELECT shop_code, updated_at FROM tasks WHERE id = ?').bind(id).first<Pick<TaskRow, 'shop_code' | 'updated_at'>>()
  if (prev && prev.shop_code !== code) return { _status: 404, error: '見つかりません' }   // 他店舗のIDは存在を漏らさない
  if (prev && prev.updated_at > updatedAt) return { ok: true, created: false, stale: true }   // こちらが古い（相手の変更を残す）
  const upsert = _upsertStatement(db, code, t, { f, keepPrev, checked })
  // 変更の記録は本体と同じ batch（片方だけにならない・DATA-001）。本体が書かれたとき（その版の行がある）だけ足す
  const logs = logFor ? logFor(t, { sql: 'SELECT 1 FROM tasks WHERE id = ? AND shop_code = ? AND updated_at = ?', binds: [id, code, updatedAt] }) : []
  // 権限を確かめた直後に別の人が引き受けても、古い担当で上書きしない。
  const [write] = await batchWithLog(db, upsert, logs)
  if (write?.meta?.changes === 0) return { ok:true, created:false, stale:true }
  if (keepPrev) { t.prevDoneAt = keepPrev.prevDoneAt; t.prevDoneById = keepPrev.prevDoneById }
  return { ok: true, created: !prev && !t.deletedAt, task: t }
}

/**
 * 「全員」のやることに自分の印を付ける・外す（段 2-4）。印は端末どうしで上書きし合わないよう、
 * サーバーで今の一覧へ足し引きする（読んだ一覧が変わっていたら読み直す）。
 * 承認済みのスタッフ全員の印がそろったら done_at を立てる（スタッフがいない店は誰か1人の印で完了）。
 * actor ＝ 印を付ける人（スタッフ ID か端末 ID）
 */
export async function handleTaskMark(
  db: D1Database, { code, id }: { code: string, id: string }, actor: Who | null | undefined, done: boolean,
  { admin = false, logFor = null }: { admin?: boolean, logFor?: ((r: { doneAt: string | null }, guard: LogGuard) => D1PreparedStatement[]) | null } = {},
): Promise<Fail | { ok: true, skipped: true } | { ok: true, doneList: DoneMark[], doneAt: string | null }> {
  if (!actor?.id) return { _status: 400, error: '誰の印か分かりません' }
  const me = { id: actor.id, name: actor.name }
  for (let i = 0; i < 4; i++) {
    const r = await _markOnce(db, { code, id, me, done, admin, logFor })
    if (r) return r
  }
  return { _status: 409, error: '同時に印が付きました。もう一度押してください' }
}

type MarkLog = ((r: { doneAt: string | null }, guard: LogGuard) => D1PreparedStatement[]) | null
type MarkResult = Fail | { ok: true, skipped: true } | { ok: true, doneList: DoneMark[], doneAt: string | null }

/** 自分の印を外せるのは、付けた日のうちだけ（管理者はいつでも・User決定 2026-10-14）。canCreate はこの判定では見ない */
function _unmarkDenied(doneListJson: string | null, me: { id: string }, admin: boolean, now: string): boolean {
  const all = _doneList(doneListJson)
  const marks = all.map(x => ({ id: x.id, at: _atText(x.at) }))
  return !canUnmark({ doneList: marks }, { id: me.id, admin, canCreate: false }, dayJst(now), dayJst) && all.some(x => x.id === me.id)
}

/** 承認済みのスタッフ全員の印がそろったか（スタッフがいない店は誰か1人の印で完了） */
async function _allMarked(db: D1Database, code: string, list: DoneMark[]): Promise<boolean> {
  const staff = (await db.prepare("SELECT id FROM staff WHERE shop_code = ? AND status = 'active'").bind(code).all<Pick<StaffRow, 'id'>>()).results ?? []
  const marked = new Set(list.map(x => x.id))
  return staff.length ? staff.every(st => marked.has(st.id)) : list.length > 0
}

/** 一覧を読んで印を書く1回。ほかの人と同時に書いて負けたら null（読み直す） */
async function _markOnce(db: D1Database, { code, id, me, done, admin, logFor }: { code: string, id: string, me: { id: string, name: unknown }, done: boolean, admin: boolean, logFor: MarkLog }): Promise<MarkResult | null> {
  const row = await db.prepare('SELECT assign_mode, done_list_json, deleted_at, visibility FROM tasks WHERE id = ? AND shop_code = ?').bind(id, code)
    .first<Pick<TaskRow, 'assign_mode' | 'done_list_json' | 'deleted_at' | 'visibility'>>()
  if (!row || row.deleted_at || (row.visibility === 'admins' && !admin)) return { _status: 404, error: '見つかりません' }
  if (row.assign_mode !== 'all') return { ok: true, skipped: true }
  const now = _now()
  if (!done && _unmarkDenied(row.done_list_json, me, admin, now)) {
    return { _status: 403, code: 'task_forbidden', error: '印を外せるのは、付けた日のうちだけです（それ以降は管理者）' }
  }
  const list = _doneList(row.done_list_json).filter(x => x.id !== me.id)
  if (done) list.push({ id: me.id, name: _short(me.name, 40), at: now })
  const doneAt = await _allMarked(db, code, list) ? now : null
  const next = JSON.stringify(list)
  const write = db.prepare(`
    UPDATE tasks SET done_list_json = ?, done_at = ?, updated_at = ?
    WHERE id = ? AND shop_code = ? AND COALESCE(done_list_json, '') = ?
  `).bind(next, doneAt, now, id, code, row.done_list_json ?? '')
  // 印の記録は同じ batch（DATA-001）。この印が書けたときだけ足す
  const logs = logFor ? logFor({ doneAt }, { sql: 'SELECT 1 FROM tasks WHERE id = ? AND shop_code = ? AND done_list_json = ? AND updated_at = ?', binds: [id, code, next, now] }) : []
  const [r] = await batchWithLog(db, write, logs)
  return r?.meta?.changes === 1 ? { ok: true, doneList: list, doneAt } : null
}

/**
 * 進行中のやることの経過（migration 0031）。足していくだけで直さない（証跡）。時刻と人はサーバーが刻む。
 * 書けるのは、そのやることが見える人なら誰でも（引き継ぎのため）。最後の経過はやることの行にも写す（カードにすぐ出す）
 */
export async function handleTaskNoteAdd(
  db: D1Database, { code, id }: { code: string, id: string }, body: unknown = {}, who: Who | null | undefined = {},
  { admin = false, nowIso = _now() }: { admin?: boolean, nowIso?: string } = {},
): Promise<Fail | { ok: true, note: { id: string, body: string, by: string, byId: string, at: string } }> {
  // 今の動きのまま: 本文が null なら読めずに落ちる（JS の body.body と同じ）
  if (body === null) throw new TypeError("Cannot read properties of null (reading 'body')")
  const text = _short(getField(body, 'body'), 300)
  if (!text) return { _status: 400, error: '経過を入れてください' }
  if (!who?.id) return { _status: 400, error: '誰の書き込みか分かりません' }
  const row = await db.prepare('SELECT deleted_at, visibility FROM tasks WHERE id = ? AND shop_code = ?').bind(id, code).first<Pick<TaskRow, 'deleted_at' | 'visibility'>>()
  if (!row || row.deleted_at || (row.visibility === 'admins' && !admin)) return { _status: 404, error: '見つかりません' }
  const noteId = 'n_' + crypto.randomUUID()
  const by = _short(who.name, 40)
  await db.batch([
    db.prepare('INSERT INTO task_notes (id, shop_code, task_id, body, by_name, by_id, created_at) VALUES (?, ?, ?, ?, ?, ?, ?)')
      .bind(noteId, code, id, text, by, who.id, nowIso),
    db.prepare('UPDATE tasks SET last_note = ?, last_note_by = ?, last_note_at = ? WHERE id = ? AND shop_code = ?')
      .bind(text, by, nowIso, id, code),
  ])
  return { ok: true, note: { id: noteId, body: text, by, byId: who.id, at: nowIso } }
}

export async function handleTaskNotesGet(db: D1Database, code: string, id: string, { admin = false }: { admin?: boolean } = {}) {
  const row = await db.prepare('SELECT deleted_at, visibility FROM tasks WHERE id = ? AND shop_code = ?').bind(id, code).first<Pick<TaskRow, 'deleted_at' | 'visibility'>>()
  if (!row || (row.visibility === 'admins' && !admin)) return { _status: 404, error: '見つかりません' }
  const rows = (await db.prepare('SELECT id, body, by_name, by_id, created_at FROM task_notes WHERE shop_code = ? AND task_id = ? ORDER BY created_at DESC LIMIT 200')
    .bind(code, id).all<Pick<TaskNoteRow, 'id' | 'body' | 'by_name' | 'by_id' | 'created_at'>>()).results ?? []
  return { ok: true, notes: rows.map(r => ({ id: r.id, body: r.body, by: r.by_name, byId: r.by_id, at: r.created_at })) }
}
