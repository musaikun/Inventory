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
  if (typeof v === 'string') { try { a = JSON.parse(v) } catch (_) { a = [] } }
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

/** row は今の1件、body は端末が送った1件（必要なら doneAt をここで直す）、ctxCan は ctx がその権限を持つか */
export function taskWriteCheck<C>(
  row: TaskWriteRow, body: TaskWriteBody, who: TaskWriter<C>, ctxCan: (ctx: C, perm: string) => boolean,
  nowIso: string = new Date().toISOString(),
): TaskWriteResult {
  const me = { id: who.id, admin: !!who.admin || !who.ctx, owner: !who.staff, canCreate: who.ctx ? ctxCan(who.ctx, 'task.create') : true, editOthers: who.ctx ? ctxCan(who.ctx, 'task.editOthers') : true }
  const t = _task(row)
  if (row.deleted_at) {
    // 削除した業務を元に戻す（履歴の「削除した業務」・User 2026-12-02）: restore を明示したときだけ。消せる人（作った人・オーナー）が30日以内
    if (body?.restore === true && !body?.deletedAt) {
      if (!canRemove({ ...t, deletedAt: null }, me)) return { deny: 'このやることを戻せるのは、作った人とオーナーだけです' }
      if (Date.parse(nowIso) - Date.parse(row.deleted_at) > RESTORE_DAYS * 86400_000) return { deny: `消してから${RESTORE_DAYS}日を過ぎたので戻せません` }
      return { keepPrev: null }
    }
    return { stale: true }   // 消したものへの遅れた書き込みは捨てる
  }
  const wasDone = !!t.doneAt
  // 管理者だけのやることは、管理者以外からは無いものとして扱う（2026-10-15）
  if (t.visibility === 'admins' && !me.admin) return { deny: '見つかりません' }
  if (t.kind) return { deny: 'このやることは、スタッフの画面で承認・お断りすると自動で完了します' }
  if (body?.deletedAt) {
    if (!canRemove(t, me)) return { deny: wasDone ? '完了したやることは消せません' : 'このやることを消せるのは、作った人と管理者だけです' }
    return { keepPrev: null }
  }
  // 担当を変える・文面・日付・時刻を直す
  const assignChanged = (row.assign_mode ?? 'anyone') !== (body?.assign ?? 'anyone')
    || (body?.assign === 'person' && (row.assignee_id ?? '') !== (body?.assigneeId ?? ''))
  const visChanged = (t.visibility === 'admins') !== (body?.visibility === 'admins')
  if (visChanged && !me.admin) return { deny: '「管理者だけ」にできるのは管理者だけです' }
  // 進行中（2026-10-23）: 状態・待っているもの・次に見る日（日付）・期限・手順は、完了にできる人（担当・誰でも）も変えられる
  const progressTask = !!(row.progress || body?.progress)
  const dateChanged = (row.task_date ?? '') !== (body?.date ?? '')
  const edited = visChanged || (row.body ?? '') !== String(body?.text ?? '').trim().slice(0, 200)
    || (dateChanged && !progressTask) || (row.due_time ?? null) !== (body?.dueTime || null)
    // 予定ボード（migration 0036）: 終わりの時刻・種類も「直す」
    //（送ってこない古い端末は変えていない扱い。保存でも前の値を残す）
    || (body?.endTime !== undefined && (row.end_time ?? null) !== (body.endTime || null))
    || (body?.category !== undefined && (row.category ?? null) !== (body.category || null))
    || (body?.timeMode !== undefined && (row.time_mode ?? null) !== (body.timeMode || null))
    || (body?.notifyDone !== undefined && !!row.notify_done !== !!body.notifyDone)
    // 期限つきのやること（連絡のタスク化・2026-10-26）の期限は、文面と同じく作った人と管理者
    || (!progressTask && (row.deadline ?? null) !== (body?.deadline || null))
  // アプリが登録したはじめにやること（auto_）は、人の画面では直せない。文面・日付の送りは管理者の端末が自動で書く
  const autoSync = isAutoTask(t) && me.admin && !wasDone
  if ((assignChanged || edited) && !canEdit(t, me) && !autoSync) {
    return { deny: wasDone ? '完了したやることは直せません' : 'このやることを直せるのは、作った人と許可された人だけです' }
  }
  const progressChanged = progressTask && (dateChanged || (row.progress ?? null) !== (body?.progress ?? null)
    || (row.wait_note ?? null) !== (body?.waitNote || null) || (row.deadline ?? null) !== (body?.deadline || null)
    || JSON.stringify(_stepsOf(row.steps_json)) !== JSON.stringify(_stepsOf(body?.steps)))
  if (progressChanged && !canEdit(t, me) && !canComplete(t, me)) {
    return { deny: '進み具合を変えられるのは、担当の人・作った人・管理者だけです' }
  }
  // メモ（備考）の本文は直す人（作った人・オーナー）だけ。ほかの人は経過（task_notes）として下に足す（User 2026-12-06）
  const noteChanged = (row.note ?? null) !== (String(body?.note ?? '').trim().slice(0, 500) || null)
  if (noteChanged && !canEdit(t, me) && !autoSync) {
    return { deny: 'メモを直せるのは、作った人と許可された人だけです（ほかの人は追記できます）' }
  }
  if (t.assign === 'all') return { keepPrev: null }   // 「全員」の完了は印（/mark）で決まる
  const wantDone = !!body?.doneAt
  const today = dayJst(nowIso)
  if (wantDone && !wasDone) {
    if (!canComplete(t, me)) return { deny: 'このやることを完了にできるのは、担当の人と管理者だけです' }
    body.doneAt = redoDoneAt(t, me, nowIso, today, dayJst)   // その日のうちの付け直しは元の時刻
    return { keepPrev: { prevDoneAt: null, prevDoneById: null } }
  }
  if (!wantDone && wasDone) {
    if (row.done_by_id && !row.visibility && !isAutoTask(t) &&
        (row.rework_by || (who.id && row.done_by_id !== who.id))) {
      return { deny:'完了した本人が詳細から未完了に戻してください' }
    }
    if (!canUndo(t, me, today, dayJst)) return { deny: '完了を取り消せるのは、完了した人がその日のうちだけです（それ以降は管理者）' }
    return { keepPrev: undoKeep(t, me) }
  }
  if (wasDone) body.doneAt = t.doneAt   // 完了のまま: 完了の時刻は変えない
  return { keepPrev: null }
}
