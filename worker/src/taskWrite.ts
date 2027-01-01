// やることの書き込みを、今の1件と見比べて確かめる（User決定 2026-10-14・規則は shared/taskRights.js）。
// 画面で押せなくしているだけでは、古い端末や画面を通らない書き込みを止められないので、サーバーでも同じ規則で見る。
import { canComplete, canUndo, canEdit, canRemove, redoDoneAt, undoKeep, isAutoTask } from '../../shared/taskRights.js'
import { jstDateKey } from '../../shared/dateKey.js'
import type { TaskRow } from './d1Rows.js'
import { objField } from './unknownField.js'

/** taskWriteCheck が見る tasks の列（index.js の SELECT に含まれる） */
export type TaskWriteRow = Pick<TaskRow, 'rework_by' | 'id' | 'created_by' | 'created_by_id' | 'assign_mode' | 'assignee_id' | 'done_at' | 'done_by_id'
  | 'deleted_at' | 'prev_done_at' | 'prev_done_by_id' | 'kind' | 'visibility' | 'progress' | 'task_date' | 'body' | 'due_time'
  | 'end_time' | 'category' | 'deadline' | 'wait_note' | 'steps_json' | 'note' | 'time_mode' | 'notify_done'>

/**
 * 端末が送った1件。index.js が「id が文字の物」だけをここへ渡す（変えたところだけの送信は mergeTaskPatch で重ねた後）。
 * 項目の中身は確かめる前なので unknown。doneAt はここで直すことがある
 */
export interface TaskWriteBody {
  restore?: unknown
  deletedAt?: unknown
  assign?: unknown
  assigneeId?: unknown
  visibility?: unknown
  progress?: unknown
  date?: unknown
  text?: unknown
  dueTime?: unknown
  endTime?: unknown
  category?: unknown
  deadline?: unknown
  waitNote?: unknown
  steps?: unknown
  note?: unknown
  timeMode?: unknown
  notifyDone?: unknown
  doneAt?: unknown
}

/** 書く人（ctx が無い＝PIN の無い古い店舗はオーナー扱い。staff があればスタッフ） */
export interface TaskWriter<C> {
  id: string
  admin?: boolean
  ctx?: C | null
  staff?: unknown
}

/** 確かめた結果: stale（消したものへの遅れた書き込み）・deny（断る文面）・keepPrev（取り消しで残す元の完了） */
export interface TaskWriteResult {
  stale?: true
  deny?: string
  keepPrev?: { prevDoneAt: string | null | undefined, prevDoneById: string | null } | null
}

/** 「その日」は日本時間の日付（店は日本。端末の日付とは日付が変わる前後だけずれうる） */
export const dayJst = (iso: string | null | undefined): string => {
  const t = Date.parse(iso || '')
  return Number.isFinite(t) ? jstDateKey(t) : ''
}

const _stepsOf = (v: unknown): [string, string, boolean][] => {
  let a: unknown = v
  if (typeof v === 'string') { try { a = JSON.parse(v) } catch { a = [] } }
  return Array.isArray(a) ? a.map((x: unknown): [string, string, boolean] => [String(objField(x, 'id') ?? ''), String(objField(x, 'text') ?? '').trim(), !!objField(x, 'done')]) : []
}

const _task = (r: TaskWriteRow) => ({
  assign: r.assign_mode ?? 'anyone', assigneeId: r.assignee_id ?? null, createdById: r.created_by_id ?? '',
  doneAt: r.done_at ?? null, doneById: r.done_by_id ?? null, deletedAt: r.deleted_at ?? null,
  prevDoneAt: r.prev_done_at ?? null, prevDoneById: r.prev_done_by_id ?? null, kind: r.kind ?? null,
  visibility: r.visibility === 'admins' ? 'admins' : null, id: r.id ?? '', createdBy: r.created_by ?? '',
})

/** 削除した業務を戻せる日数（履歴の「削除した業務」に出す日数と同じ） */
export const RESTORE_DAYS = 30

type Me = { id: string, admin: boolean, owner: boolean, canCreate: boolean, editOthers: boolean }
type T = ReturnType<typeof _task>

/** 消したやることへの書き込み: 戻す（restore を明示・消せる人が30日以内）か、遅れた書き込みとして捨てる */
function _deletedCheck(row: TaskWriteRow & { deleted_at: string }, body: TaskWriteBody, t: T, me: Me, nowIso: string): TaskWriteResult {
  // 削除した業務を元に戻す（履歴の「削除した業務」・User 2026-12-02）: restore を明示したときだけ。消せる人（作った人・オーナー）が30日以内
  if (body?.restore === true && !body?.deletedAt) {
    if (!canRemove({ ...t, deletedAt: null }, me)) return { deny: 'このやることを戻せるのは、作った人とオーナーだけです' }
    if (Date.parse(nowIso) - Date.parse(row.deleted_at) > RESTORE_DAYS * 86400_000) return { deny: `消してから${RESTORE_DAYS}日を過ぎたので戻せません` }
    return { keepPrev: null }
  }
  return { stale: true }   // 消したものへの遅れた書き込みは捨てる
}

/** 送ってきた値が今と違うか（送ってこない古い端末は変えていない扱い。保存でも前の値を残す） */
const _sentDiffers = (sent: unknown, now: unknown): boolean => sent !== undefined && (now ?? null) !== (sent || null)

/** 文面・日付・時刻・種類・通知・期限を直したか（進行中なら日付と期限は進み具合の側で見る） */
function _edited(row: TaskWriteRow, body: TaskWriteBody, progressTask: boolean, dateChanged: boolean): boolean {
  return (row.body ?? '') !== String(body?.text ?? '').trim().slice(0, 200)
    || (dateChanged && !progressTask) || _scheduleEdited(row, body)
    // 期限つきのやること（連絡のタスク化・2026-10-26）の期限は、文面と同じく作った人と管理者
    || (!progressTask && (row.deadline ?? null) !== (body?.deadline || null))
}

/** 時刻・種類・時刻の決め方・完了の通知を直したか（予定ボード・migration 0036 の終わりの時刻・種類も「直す」） */
function _scheduleEdited(row: TaskWriteRow, body: TaskWriteBody): boolean {
  return (row.due_time ?? null) !== (body?.dueTime || null)
    || _sentDiffers(body?.endTime, row.end_time)
    || _sentDiffers(body?.category, row.category)
    || _sentDiffers(body?.timeMode, row.time_mode)
    || (body?.notifyDone !== undefined && !!row.notify_done !== !!body.notifyDone)
}

/** 担当を変えたか */
const _assignChanged = (row: TaskWriteRow, body: TaskWriteBody): boolean => (row.assign_mode ?? 'anyone') !== (body?.assign ?? 'anyone')
  || (body?.assign === 'person' && (row.assignee_id ?? '') !== (body?.assigneeId ?? ''))

/** 進み具合（状態・待っているもの・次に見る日・期限・手順）を変えたか */
function _progressChanged(row: TaskWriteRow, body: TaskWriteBody, dateChanged: boolean): boolean {
  return dateChanged || (row.progress ?? null) !== (body?.progress ?? null)
    || (row.wait_note ?? null) !== (body?.waitNote || null) || (row.deadline ?? null) !== (body?.deadline || null)
    || JSON.stringify(_stepsOf(row.steps_json)) !== JSON.stringify(_stepsOf(body?.steps))
}

const _progressOf = (row: TaskWriteRow, body: TaskWriteBody): { progressTask: boolean, dateChanged: boolean } => ({
  progressTask: !!(row.progress || body?.progress), dateChanged: (row.task_date ?? '') !== (body?.date ?? ''),
})

/** 中身を直す書き込みを確かめる。断るなら文面、通せば null */
function _editDeny(row: TaskWriteRow, body: TaskWriteBody, t: T, me: Me, wasDone: boolean): string | null {
  const visChanged = (t.visibility === 'admins') !== (body?.visibility === 'admins')
  if (visChanged && !me.admin) return '「管理者だけ」にできるのは管理者だけです'
  // 進行中（2026-10-23）: 状態・待っているもの・次に見る日（日付）・期限・手順は、完了にできる人（担当・誰でも）も変えられる
  const { progressTask, dateChanged } = _progressOf(row, body)
  const edited = visChanged || _edited(row, body, progressTask, dateChanged)
  // アプリが登録したはじめにやること（auto_）は、人の画面では直せない。文面・日付の送りは管理者の端末が自動で書く
  const autoSync = isAutoTask(t) && me.admin && !wasDone
  const mayEdit = canEdit(t, me) || autoSync
  if ((_assignChanged(row, body) || edited) && !mayEdit) {
    return wasDone ? '完了したやることは直せません' : 'このやることを直せるのは、作った人と許可された人だけです'
  }
  // 始めた普通の業務の「待っているもの」も、進行中と同じ人だけ
  if ((progressTask ? _progressChanged(row, body, dateChanged) : _sentDiffers(body?.waitNote, row.wait_note)) && !canEdit(t, me) && !canComplete(t, me)) {
    return '進み具合を変えられるのは、担当の人・作った人・管理者だけです'
  }
  // メモ（備考）の本文は直す人（作った人・オーナー）だけ。ほかの人は経過（task_notes）として下に足す（User 2026-12-06）
  if (_noteChanged(row, body) && !mayEdit) return 'メモを直せるのは、作った人と許可された人だけです（ほかの人は追記できます）'
  return null
}

const _noteChanged = (row: TaskWriteRow, body: TaskWriteBody): boolean => (row.note ?? null) !== (String(body?.note ?? '').trim().slice(0, 500) || null)

/** 完了にする・取り消す・完了のまま（必要なら body.doneAt を直す） */
function _doneCheck(row: TaskWriteRow, body: TaskWriteBody, t: T, me: Me, nowIso: string): TaskWriteResult {
  const wasDone = !!t.doneAt, wantDone = !!body?.doneAt
  const today = dayJst(nowIso)
  if (wantDone && !wasDone) {
    if (!canComplete(t, me)) return { deny: 'このやることを完了にできるのは、担当の人と管理者だけです' }
    body.doneAt = redoDoneAt(t, me, nowIso, today, dayJst)   // その日のうちの付け直しは元の時刻
    return { keepPrev: { prevDoneAt: null, prevDoneById: null } }
  }
  if (!wantDone && wasDone) {
    if (row.done_by_id && !row.visibility && !isAutoTask(t) &&
        (row.rework_by || (me.id && row.done_by_id !== me.id))) {
      return { deny:'完了した本人が詳細から未完了に戻してください' }
    }
    if (!canUndo(t, me, today, dayJst)) return { deny: '完了を取り消せるのは、完了した人がその日のうちだけです（それ以降は管理者）' }
    return { keepPrev: undoKeep(t, me) }
  }
  if (wasDone) body.doneAt = t.doneAt   // 完了のまま: 完了の時刻は変えない
  return { keepPrev: null }
}

/** 書く人の権限（ctx が無い＝PIN の無い古い店舗はオーナー扱い） */
function _meOf<C>(who: TaskWriter<C>, ctxCan: (ctx: C, perm: string) => boolean): Me {
  const can = (perm: string): boolean => (who.ctx ? ctxCan(who.ctx, perm) : true)
  return { id: who.id, admin: !!who.admin || !who.ctx, owner: !who.staff, canCreate: can('task.create'), editOthers: can('task.editOthers') }
}

/** row は今の1件、body は端末が送った1件（必要なら doneAt をここで直す）、ctxCan は ctx がその権限を持つか */
export function taskWriteCheck<C>(
  row: TaskWriteRow, body: TaskWriteBody, who: TaskWriter<C>, ctxCan: (ctx: C, perm: string) => boolean,
  nowIso: string = new Date().toISOString(),
): TaskWriteResult {
  const me = _meOf(who, ctxCan)
  const t = _task(row)
  if (row.deleted_at) return _deletedCheck({ ...row, deleted_at: row.deleted_at }, body, t, me, nowIso)
  const wasDone = !!t.doneAt
  // 管理者だけのやることは、管理者以外からは無いものとして扱う（2026-10-15）
  if (t.visibility === 'admins' && !me.admin) return { deny: '見つかりません' }
  if (t.kind) return { deny: 'このやることは、スタッフの画面で承認・お断りすると自動で完了します' }
  if (body?.deletedAt) {
    if (!canRemove(t, me)) return { deny: wasDone ? '完了したやることは消せません' : 'このやることを消せるのは、作った人と管理者だけです' }
    return { keepPrev: null }
  }
  const deny = _editDeny(row, body, t, me, wasDone)
  if (deny) return { deny }
  if (t.assign === 'all') return { keepPrev: null }   // 「全員」の完了は印（/mark）で決まる
  return _doneCheck(row, body, t, me, nowIso)
}
