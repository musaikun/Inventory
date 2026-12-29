import { handleNotices, pushNotice } from './notices.js'
import { handleChecklistOnce } from './checklistOnce.js'
import { listReminders, saveReminder } from './taskReminders.js'
import { taskFiles } from './taskFiles.js'
import { copyRoutineFiles, personalPrefix, purgeFiles } from './fileOwner.js'
import { groupTasks } from './groupTasks.js'
import { personalTasks, personalResponse } from './personalTasks.js'
import { assignmentNotices } from './taskReassign.js'
import { notifyAssignment } from './pushHandler.js'
// 店の経路のうち、やること・経過・印・チェック表・お気に入り（REF-001）。
// index.js の STORE_ROUTES から移した。並びは今のまま（index.js が記録の経路の後に並べる）
import { handleTasksGet, handleTaskUpsert, handleTaskMark, handleTaskNoteAdd, handleTaskNotesGet } from './storeHandler.js'
import { changeClaim } from './taskClaim.js'
import { handleChecklistFrom } from './checklistFrom.js'
import { saveClosed } from './storeClosed.js'
import { authContext, ctxCan } from './staffHandler.js'
import { loadTaskForWrite, notifyTaskSaved, notifyTaskDone } from './taskSave.js'
import { taskWriteCheck } from './taskWrite.js'
import { mergeTaskPatch, taskRowToBody } from './taskPatch.js'
import type { TaskWriteResult } from './taskWrite.js'
import { taskChange, withUndoReason, logStatements } from './changeLog.js'
import { handleChecklistsGet, handleChecklistUpsert, handleChecklistMark } from './checklistHandler.js'
import { handleTemplatesGet, handleTemplateUpsert } from './templateHandler.js'
import { jsonResponse, resultResponse } from './httpResponse.js'
import { storeRoute } from './routeTable.js'
import type { Route, StoreCtx } from './routeTable.js'
import { _requireAuth, _requirePerm, _actor } from './routeGuards.js'
import { getField, dotField, setField, spreadOf, objectOrThrow } from './unknownField.js'

async function scopedWrite({request,env,code,ctx,origin,allowedOrigin}:StoreCtx,body:unknown) {
    const notice=getField(body,'notice')
    if (notice!==undefined) {
      const identity=await authContext(env.DB,request)
      const who=await _actor(env.DB,request,code,{})
      const result=await handleNotices(env.DB,code,identity,who.name||'',notice,title=>{ ctx?.waitUntil?.(pushNotice(env,code,identity?.staffId||'owner',title)) })
      return personalResponse(result,origin,allowedOrigin)
    }
    if (getField(body,'groupTask')!==undefined) {
      const identity=await authContext(env.DB,request)
      const result=await groupTasks(env.DB,code,identity,getField(body,'groupTask'),ids=>{
        ctx?.waitUntil?.(Promise.allSettled(ids.map(id=>notifyAssignment(env,code,id,'全員完了のタスクが届きました'))))
      })
      return personalResponse(result,origin,allowedOrigin)
    }
    if (getField(body,'personalTask')!==undefined) {
      const identity=await authContext(env.DB,request)
      const input=getField(body,'personalTask'),id=getField(input,'id')
      const result=await personalTasks(env.DB,code,identity,input)
      if (getField(input,'op')==='remove'&&typeof id==='string'&&getField(result,'ok')===true)
        ctx?.waitUntil?.(purgeFiles(env.IMAGES,personalPrefix(code,identity?.staffId||'owner',id)))
      return personalResponse(result,origin,allowedOrigin)
    }
  return null
}

export const STORE_TASK_ROUTES: Route<StoreCtx>[] = [
  // GET/POST /store/:code/reminders … 業務のリマインド（0070）。本人の分だけ
  storeRoute('GET|POST', '/reminders', async ({ request, env, origin, allowedOrigin, code }) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    const who = await authContext(env.DB, request)
    return personalResponse(request.method === 'GET' ? await listReminders(env.DB, code, who)
      : await saveReminder(env.DB, code, who, await request.json().catch(() => ({}))), origin, allowedOrigin)
  }),
  // GET/POST /store/:code/tasks … カレンダーのやること（要認証）
  storeRoute('GET', '/tasks', async ({ request, env, url, origin, allowedOrigin, code }) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    const ctxT = await authContext(env.DB, request)
    if (url.searchParams.get('notices')==='1') return personalResponse(await handleNotices(env.DB,code,ctxT,''),origin,allowedOrigin)
    if (url.searchParams.get('groups')==='1') return personalResponse(await groupTasks(env.DB,code,ctxT,undefined,undefined,Math.min(Math.max(Number(url.searchParams.get('days'))||31,1),400)),origin,allowedOrigin)
    if (url.searchParams.get('personal')==='1') return personalResponse(await personalTasks(env.DB,code,ctxT),origin,allowedOrigin)
    return jsonResponse(await handleTasksGet(env.DB, code, url.searchParams.get('sinceDays'), { admin: !ctxT || !!ctxT.isAdmin, viewer: ctxT?.shopCode === code ? ctxT.staffId || 'owner' : '' }), 200, origin, allowedOrigin)
  }),
  storeRoute('POST', '/tasks', async route => {
    const { request, env, ctx, origin, allowedOrigin, code }=route
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    let body: unknown = await request.json().catch(() => ({}))
    const scoped=await scopedWrite(route,body)
    if (scoped) return scoped
    if (getField(body, 'claimTaskId') !== undefined) {
      const actor = await _actor(env.DB, request, code, {})
      return resultResponse(await changeClaim(env.DB, code, actor, body, (person,message) => {
        const job = notifyAssignment(env,code,person,message).catch(() => console.warn('[push] assignment failed'))
        ctx?.waitUntil?.(job)
      }), origin, allowedOrigin)
    }
    // 済みを取り消した理由（任意・記録にだけ残す。業務の行には持たない・User 2026-12-07）
    const rawUndo = getField(body, 'undoReason')
    const undoReason = typeof rawUndo === 'string' ? rawUndo.trim().slice(0, 200) : ''
    const rawTaskId = getField(body, 'id')
    const prevTask = typeof rawTaskId === 'string' ? await loadTaskForWrite(env.DB, code, rawTaskId) : null
    // 変えたところだけ（SYNC-1）: 今の行に changed の項目だけを重ね、順番はサーバーの時刻で決める
    let conflicts: string[] = []
    const patched = !!prevTask && Array.isArray(getField(body, 'changed'))
    if (patched && prevTask) ({ body, conflicts } = mergeTaskPatch(prevTask, body))
    // 誰が（スタッフは本人・オーナーは 'owner'）。作った人・完了した人はサーバーが刻む
    const who = await _actor(env.DB, request, code, { by: getField(body, 'createdBy') })
    let keepPrev: TaskWriteResult['keepPrev'] = null
    if (!prevTask) {
      // 新しく作るのは「やることを作る」権限。「管理者だけ」のやることは管理者だけ
      const denyP = await _requirePerm(env.DB, request, code, 'task.create', origin, allowedOrigin)
      if (denyP) return denyP
      if (getField(body, 'visibility') === 'admins' && who.ctx && !who.admin) {
        return jsonResponse({ code: 'task_forbidden', error: '「管理者だけ」にできるのは管理者だけです' }, 403, origin, allowedOrigin)
      }
    } else {
      // 前の行があるのは本文の id が文字のとき＝本文は物（null ではない）
      const r = taskWriteCheck(prevTask, objectOrThrow(body, 'restore'), who, ctxCan)
      // 消されていたら、直していた端末に知らせられるように deleted を付ける
      if (r.stale) return resultResponse({ ok: true, created: false, stale: true, ...(prevTask.deleted_at ? { deleted: true } : {}) }, origin, allowedOrigin)
      if (r.deny) return jsonResponse({ code: 'task_forbidden', error: r.deny }, 403, origin, allowedOrigin)
      keepPrev = r.keepPrev
    }
    if (who.ctx && body && typeof body === 'object') {
      if (!prevTask) { setField(body, 'createdBy', who.name); setField(body, 'createdById', who.id) }
      if (getField(body, 'doneAt') && !prevTask?.done_at) { setField(body, 'doneBy', who.name); setField(body, 'doneById', who.id) }
    }
    // 変更の記録（AUDIT-001）は本体と同じ batch で書く（DATA-001）
    const prevBody = prevTask ? { ...taskRowToBody(prevTask) } : null
    const oldId = who.admin && prevTask?.assign_mode === 'person' && !prevTask.kind && !prevTask.visibility &&
      !prevTask.done_at && !prevTask.deleted_at && prevTask.category !== 'event' && !prevTask.id.startsWith('auto_')
      ? prevTask.assignee_id : null
    const result = await handleTaskUpsert(env.DB, code, body, keepPrev, {
      checked: prevTask,
      logFor: (t, guard) => {
        const ch = withUndoReason(taskChange(prevBody, { ...t }), undoReason)
        const changed = oldId && t.assign === 'person' && t.assigneeId && t.assigneeId !== oldId &&
          !t.deletedAt && !t.doneAt && !t.visibility && t.category !== 'event'
        if (ch?.action === 'done' && prevTask?.reopen_count) ch.changes._rework = 'redone'
        if (ch && changed) ch.changes._assignment = 'force'
        const logs = ch ? logStatements(env.DB, code, who, [{ target: 'task', targetId: t.id, ...ch }], undefined, guard) : []
        if (changed && oldId && t.assigneeId) logs.push(...assignmentNotices(env.DB,{code,id:t.id,at:t.updatedAt},[oldId,t.assigneeId],
          {sql:guard.sql+' AND assignee_id=?',binds:[...guard.binds,t.assigneeId]}))
        return logs
      },
    })
    // 新しく追加されたときだけ、他の端末へ通知（応答は待たせない）
    const rawPush = dotField(body, 'pushEndpoint')
    const except = typeof rawPush === 'string' ? rawPush : ''
    const task = 'task' in result ? result.task : undefined
    const created = 'created' in result ? result.created : undefined
    if (oldId && task?.assign === 'person' && task.assigneeId && oldId !== task.assigneeId &&
        !task.deletedAt && !task.doneAt && !task.visibility && task.category !== 'event') {
      for (const person of [oldId,task.assigneeId]) {
        const job = notifyAssignment(env,code,person,'管理者が担当を変更しました。要確認をご覧ください')
          .catch(() => console.warn('[push] assignment failed'))
        ctx?.waitUntil?.(job)
      }
    } else notifyTaskSaved({ env, ctx, code }, { task, created, stale: 'stale' in result && result.stale }, prevTask, except)
    const { task: _t, ...rest } = spreadOf(result)
    // 重ねた結果を返す（端末は他の人の変更も含めた今の1件にそろえる）。同じところを先に直されていたら conflicts
    if (patched && _t) return resultResponse({ ...rest, task: _t, ...(conflicts.length ? { conflicts } : {}) }, origin, allowedOrigin)
    return resultResponse(rest, origin, allowedOrigin)
  }),

  storeRoute('GET|POST', /^\/tasks\/([\w-]{1,64})\/files$/, async (c,match) => {
    const deny=await _requireAuth(c.env.DB,c.request,c.code,c.origin,c.allowedOrigin)
    return deny??taskFiles(c,match[1]??'')
  }),
  // GET/POST /store/:code/tasks/:id/notes … 進行中のやることの経過（migration 0031・足していくだけ。書けるのは見える人なら誰でも）
  storeRoute('GET|POST', /^\/tasks\/([\w-]{1,64})\/notes$/, async ({ request, env, origin, allowedOrigin, code }, taskNotes) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    if (request.method === 'GET') {
      const ctxN = await authContext(env.DB, request)
      return resultResponse(await handleTaskNotesGet(env.DB, code, taskNotes[1] ?? '', { admin: !ctxN || !!ctxN.isAdmin }), origin, allowedOrigin)
    }
    const body = await request.json().catch(() => ({}))
    const who = await _actor(env.DB, request, code, body)
    return resultResponse(await handleTaskNoteAdd(env.DB, code, taskNotes[1] ?? '', body, who, { admin: !!who.admin || !who.ctx }), origin, allowedOrigin)
  }),

  // POST /store/:code/tasks/:id/mark … 「全員」のやることに自分の印（段 2-4。印は誰でも）
  storeRoute('POST', /^\/tasks\/([\w-]{1,64})\/mark$/, async ({ request, env, ctx, origin, allowedOrigin, code }, taskMark) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    const body: unknown = await request.json().catch(() => ({}))
    const who = await _actor(env.DB, request, code, body)
    const before = getField(body, 'done') ? await loadTaskForWrite(env.DB, code, taskMark[1] ?? '') : null
    const rm = await handleTaskMark(env.DB, code, taskMark[1] ?? '', who, !!getField(body, 'done'), {
      admin: !!who.admin || !who.ctx,
      logFor: ({ doneAt }, guard) => logStatements(env.DB, code, who, [{ target: 'task', targetId: taskMark[1], action: 'mark',
        changes: { mark: [!getField(body, 'done'), !!getField(body, 'done')], ...(doneAt ? { doneAt: [null, doneAt] } : {}) } }], undefined, guard),
    })
    // 最後の1人の印で完了したとき
    if (before && !before.done_at && 'doneAt' in rm && rm.doneAt) notifyTaskDone({ env, ctx, code }, before, who)
    return resultResponse(rm, origin, allowedOrigin)
  }),

  // ルーティン（チェック表。User決定 2026-10-19・2026-10-22・migration 0030）。読むのは店の誰でも、作るのは「やることを作る」を持つ人、
  // 直す・消すのは作った人と管理者（2026-11-05）、✓は誰でも（担当の人がいれば担当と管理者）
  storeRoute('GET', '/checklists', async ({ request, env, url, origin, allowedOrigin, code }) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    return resultResponse(await handleChecklistsGet(env.DB, code, url.searchParams.get('sinceDays')), origin, allowedOrigin)
  }),
  storeRoute('POST', '/checklists', async ({ request, env, ctx, origin, allowedOrigin, code }) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    const body: unknown = await request.json().catch(() => ({}))
    const who = await _actor(env.DB, request, code, { by: getField(body, 'createdBy'), byId: getField(body, 'createdById') })
    // 作るのは「やることを作る」を持つ人（スタッフも・User決定 2026-11-05）。人が作ったものを直す・消すのは作った人と管理者
    if (who.ctx && !who.admin && !ctxCan(who.ctx, 'task.create')) {
      return jsonResponse({ code: 'checklist_forbidden', error: 'チェック表・ルーティンを作る権限がありません' }, 403, origin, allowedOrigin)
    }
    const admin = !!who.admin || !who.ctx, editOthers = !who.ctx || ctxCan(who.ctx, 'task.editOthers')
    if (getField(body, 'fromDate') !== undefined) {
      const result = await handleChecklistFrom(env.DB, code, body, who, { admin: admin || editOthers })
      if ('next' in result && result.next && result.checklist) ctx?.waitUntil?.(copyRoutineFiles(env.IMAGES, code, result.checklist.id, result.next.id))
      return resultResponse(result, origin, allowedOrigin)
    }
    if (getField(body, 'onlyDate') !== undefined) return resultResponse(await handleChecklistOnce(env.DB, code, body, who, { admin: admin || editOthers }), origin, allowedOrigin)
    return resultResponse(await handleChecklistUpsert(env.DB, code, objectOrThrow(body, 'id'), who, { admin, editOthers }), origin, allowedOrigin)
  }),
  // 店の休業日（migration 0068）。変えるのは管理者。読むのは GET /checklists と一緒
  storeRoute('POST', '/checklists/closed', async ({ request, env, origin, allowedOrigin, code }) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    const body: unknown = await request.json().catch(() => ({}))
    const who = await _actor(env.DB, request, code, body)
    if (who.ctx && !who.admin) return jsonResponse({ code: 'checklist_forbidden', error: '休業日を変えられるのは管理者だけです' }, 403, origin, allowedOrigin)
    return resultResponse(await saveClosed(env.DB, code, body, who), origin, allowedOrigin)
  }),
  // やることのお気に入り（ひな形・migration 0035・2026-11-05）。読むのは店の誰でも、足すのは「やることを作る」を持つ人、直す・外すのは作った人と管理者
  storeRoute('GET', '/templates', async ({ request, env, origin, allowedOrigin, code }) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    return resultResponse(await handleTemplatesGet(env.DB, code), origin, allowedOrigin)
  }),
  storeRoute('POST', '/templates', async ({ request, env, origin, allowedOrigin, code }) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    const body: unknown = await request.json().catch(() => ({}))
    const who = await _actor(env.DB, request, code, { by: getField(body, 'createdBy'), byId: getField(body, 'createdById') })
    if (who.ctx && !who.admin && !ctxCan(who.ctx, 'task.create')) {
      return jsonResponse({ code: 'template_forbidden', error: 'お気に入りを足す権限がありません' }, 403, origin, allowedOrigin)
    }
    return resultResponse(await handleTemplateUpsert(env.DB, code, objectOrThrow(body, 'id'), who, { admin: !!who.admin || !who.ctx }), origin, allowedOrigin)
  }),
  storeRoute('POST', /^\/checklists\/([\w-]{1,64})\/runs\/(\d{4}-\d{2}-\d{2})\/mark$/, async ({ request, env, origin, allowedOrigin, code }, clMark) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    const body: unknown = await request.json().catch(() => ({}))
    const who = await _actor(env.DB, request, code, body)
    return resultResponse(await handleChecklistMark(env.DB, { code, id: clMark[1] ?? '', date: clMark[2] ?? '' }, objectOrThrow(body, 'itemId'), who, { admin: !!who.admin || !who.ctx }), origin, allowedOrigin)
  }),

]
