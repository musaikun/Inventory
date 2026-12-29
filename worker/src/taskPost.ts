// POST /store/:code/tasks の中身（引き受け・確かめ・書く・知らせる）。経路は storeTaskRoutes.ts
import { assignmentNotices } from './taskReassign.js'
import { notifyAssignment } from './pushHandler.js'
import { handleTaskUpsert } from './storeHandler.js'
import { changeClaim } from './taskClaim.js'
import { ctxCan } from './staffHandler.js'
import { loadTaskForWrite, notifyTaskSaved } from './taskSave.js'
import { taskWriteCheck } from './taskWrite.js'
import { mergeTaskPatch, taskRowToBody } from './taskPatch.js'
import type { TaskWriteResult } from './taskWrite.js'
import type { TaskOut } from './taskStore.js'
import { taskChange, withUndoReason, logStatements } from './changeLog.js'
import { jsonResponse, resultResponse } from './httpResponse.js'
import type { StoreCtx } from './routeTable.js'
import { _requirePerm, _actor } from './routeGuards.js'
import { getField, dotField, setField, spreadOf, objectOrThrow } from './unknownField.js'

type Who = Awaited<ReturnType<typeof _actor>>
type PrevTask = NonNullable<Awaited<ReturnType<typeof loadTaskForWrite>>>
type LogGuard = { sql: string, binds: readonly unknown[] }

/** 引き受ける・外す（claimTaskId） */
async function _claim({ request, env, ctx, code, origin, allowedOrigin }: StoreCtx, body: unknown): Promise<Response> {
  const actor = await _actor(env.DB, request, code, {})
  return resultResponse(await changeClaim(env.DB, code, actor, body, (person, message) => {
    const job = notifyAssignment(env, code, person, message).catch(() => console.warn('[push] assignment failed'))
    ctx?.waitUntil?.(job)
  }), origin, allowedOrigin)
}

/** 新しく作る・直すのを確かめる。断るなら応答、通せば取り消しで残す元の完了 */
async function _writeCheck({ request, env, code, origin, allowedOrigin }: StoreCtx, prevTask: PrevTask | null, body: unknown, who: Who): Promise<Response | { keepPrev: TaskWriteResult['keepPrev'] }> {
  if (!prevTask) {
    // 新しく作るのは「やることを作る」権限。「管理者だけ」のやることは管理者だけ
    const denyP = await _requirePerm(env.DB, request, code, 'task.create', { origin, allowedOrigin })
    if (denyP) return denyP
    if (getField(body, 'visibility') === 'admins' && who.ctx && !who.admin) {
      return jsonResponse({ code: 'task_forbidden', error: '「管理者だけ」にできるのは管理者だけです' }, 403, origin, allowedOrigin)
    }
    return { keepPrev: null }
  }
  // 前の行があるのは本文の id が文字のとき＝本文は物（null ではない）
  const r = taskWriteCheck(prevTask, objectOrThrow(body, 'restore'), who, ctxCan)
  // 消されていたら、直していた端末に知らせられるように deleted を付ける
  if (r.stale) return resultResponse({ ok: true, created: false, stale: true, ...(prevTask.deleted_at ? { deleted: true } : {}) }, origin, allowedOrigin)
  if (r.deny) return jsonResponse({ code: 'task_forbidden', error: r.deny }, 403, origin, allowedOrigin)
  return { keepPrev: r.keepPrev }
}

/** 作った人・完了した人はサーバーが刻む（スタッフは本人・オーナーは 'owner'） */
function _stampWho(body: unknown, who: Who, prevTask: PrevTask | null): void {
  if (!who.ctx || !body || typeof body !== 'object') return
  if (!prevTask) { setField(body, 'createdBy', who.name); setField(body, 'createdById', who.id) }
  if (getField(body, 'doneAt') && !prevTask?.done_at) { setField(body, 'doneBy', who.name); setField(body, 'doneById', who.id) }
}

/** 管理者が担当を変えられる、まだ終わっていない人の担当のやることなら、今の担当 */
function _forcedFrom(who: Who, prevTask: PrevTask | null): string | null {
  if (!who.admin || !prevTask || prevTask.assign_mode !== 'person' || prevTask.kind || prevTask.visibility) return null
  if (prevTask.done_at || prevTask.deleted_at || prevTask.category === 'event' || prevTask.id.startsWith('auto_')) return null
  return prevTask.assignee_id
}

/** 担当を変えたか（まだ終わっていない・見える・予定でないやることだけ） */
const _reassigned = (oldId: string | null, t: Pick<TaskOut, 'assign' | 'assigneeId' | 'deletedAt' | 'doneAt' | 'visibility' | 'category'> | undefined): boolean =>
  !!oldId && t?.assign === 'person' && !!t.assigneeId && t.assigneeId !== oldId && !t.deletedAt && !t.doneAt && !t.visibility && t.category !== 'event'

/** 変更の記録（AUDIT-001）は本体と同じ batch で書く（DATA-001） */
function _logFor(env: StoreCtx['env'], code: string, { who, prevTask, oldId, undoReason }: { who: Who, prevTask: PrevTask | null, oldId: string | null, undoReason: string }) {
  const prevBody = prevTask ? { ...taskRowToBody(prevTask) } : null
  return (t: TaskOut, guard: LogGuard) => {
    const ch = withUndoReason(taskChange(prevBody, { ...t }), undoReason)
    const changed = _reassigned(oldId, t)
    if (ch?.action === 'done' && prevTask?.reopen_count) ch.changes._rework = 'redone'
    if (ch && changed) ch.changes._assignment = 'force'
    const logs = ch ? logStatements(env.DB, code, who, [{ target: 'task', targetId: t.id, ...ch }], { guard: guard }) : []
    if (changed && oldId && t.assigneeId) logs.push(...assignmentNotices(env.DB, { code, id: t.id, at: t.updatedAt }, [oldId, t.assigneeId],
      { sql: guard.sql + ' AND assignee_id=?', binds: [...guard.binds, t.assigneeId] }))
    return logs
  }
}

/** 担当を変えたら前と今の担当へ、ほかは新しく追加されたときだけ他の端末へ知らせる（応答は待たせない） */
function _notifySaved({ env, ctx, code }: StoreCtx, result: Awaited<ReturnType<typeof handleTaskUpsert>>, { body, prevTask, oldId }: { body: unknown, prevTask: PrevTask | null, oldId: string | null }): void {
  const rawPush = dotField(body, 'pushEndpoint')
  const except = typeof rawPush === 'string' ? rawPush : ''
  const task = 'task' in result ? result.task : undefined
  const created = 'created' in result ? result.created : undefined
  if (oldId && task?.assigneeId && _reassigned(oldId, task)) {
    for (const person of [oldId, task.assigneeId]) {
      const job = notifyAssignment(env, code, person, '管理者が担当を変更しました。要確認をご覧ください')
        .catch(() => console.warn('[push] assignment failed'))
      ctx?.waitUntil?.(job)
    }
  } else notifyTaskSaved({ env, ctx, code }, { task, created, stale: 'stale' in result && result.stale }, prevTask, except)
}

/** 済みを取り消した理由（任意・記録にだけ残す。業務の行には持たない・User 2026-12-07） */
function _undoReason(body: unknown): string {
  const raw = getField(body, 'undoReason')
  return typeof raw === 'string' ? raw.trim().slice(0, 200) : ''
}

/** POST /store/:code/tasks（認証と権限つきの書き込みの道はルーターで見た後） */
export async function postTask(route: StoreCtx, sent: unknown): Promise<Response> {
  const { request, env, code, origin, allowedOrigin } = route
  let body = sent
  if (getField(body, 'claimTaskId') !== undefined) return _claim(route, body)
  const undoReason = _undoReason(body)
  const rawTaskId = getField(body, 'id')
  const prevTask = typeof rawTaskId === 'string' ? await loadTaskForWrite(env.DB, code, rawTaskId) : null
  // 変えたところだけ（SYNC-1）: 今の行に changed の項目だけを重ね、順番はサーバーの時刻で決める
  let conflicts: string[] = []
  const patched = !!prevTask && Array.isArray(getField(body, 'changed'))
  if (patched && prevTask) ({ body, conflicts } = mergeTaskPatch(prevTask, body))
  const who = await _actor(env.DB, request, code, { by: getField(body, 'createdBy') })
  const checked = await _writeCheck(route, prevTask, body, who)
  if (checked instanceof Response) return checked
  _stampWho(body, who, prevTask)
  const oldId = _forcedFrom(who, prevTask)
  const result = await handleTaskUpsert(env.DB, code, body, checked.keepPrev, {
    checked: prevTask, logFor: _logFor(env, code, { who, prevTask, oldId, undoReason }),
  })
  _notifySaved(route, result, { body, prevTask, oldId })
  const { task: _t, ...rest } = spreadOf(result)
  // 重ねた結果を返す（端末は他の人の変更も含めた今の1件にそろえる）。同じところを先に直されていたら conflicts
  if (patched && _t) return resultResponse({ ...rest, task: _t, ...(conflicts.length ? { conflicts } : {}) }, origin, allowedOrigin)
  return resultResponse(rest, origin, allowedOrigin)
}
