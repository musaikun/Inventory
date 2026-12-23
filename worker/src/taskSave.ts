// やることの保存の前後（POST /store/:code/tasks と MCP の道具で同じものを使う・storeTaskRoutes.ts から移した）:
// 今の1件を読む・保存した後の知らせ（追加・担当）
import { notifyTaskAdded, notifyTaskAssigned } from './pushHandler.js'
import { getField } from './unknownField.js'
import type { TaskBodyRow } from './taskPatch.js'
import type { TaskWriteRow } from './taskWrite.js'
import type { TaskOut } from './taskStore.js'
import type { TaskRow } from './d1Rows.js'

/** 保存の前に読む今の1件（mergeTaskPatch・taskWriteCheck・記録の前の値に使う） */
export type TaskPrevRow = TaskBodyRow & TaskWriteRow & Pick<TaskRow, 'updated_at' | 'rework_by' | 'reopen_count'>

export async function loadTaskForWrite(db: D1Database, code: string, id: string): Promise<TaskPrevRow | null> {
  return db.prepare(`SELECT id, deleted_at, assign_mode, assignee_id, assignee_name, body, task_date, due_time, created_by, created_by_id, created_at,
      rework_by, reopen_count, done_at, done_by, done_by_id, updated_at,
      prev_done_at, prev_done_by_id, kind, visibility, progress, wait_note, deadline, steps_json, note, end_time, category FROM tasks WHERE id = ? AND shop_code = ?`).bind(id, code)
    .first<TaskPrevRow>()
}

/** 保存した後の知らせ（応答は待たせない）。except は知らせない端末（保存した端末） */
export function notifyTaskSaved(
  at: { env: Env, ctx: ExecutionContext | undefined, code: string },
  saved: { task?: TaskOut, created?: boolean, stale?: boolean }, prevTask: TaskPrevRow | null, except: string,
): void {
  const { env, ctx, code } = at
  const { task, created } = saved
  // イベント（やることではない出来事）は「やることを追加した」の通知を出さない（2026-11-11）
  if (created && task && task.category !== 'event') {
    const job = notifyTaskAdded(env, code, task, except)
      .catch(e => console.warn('[push] task notify failed:', getField(e, 'message') ?? e))
    if (ctx?.waitUntil) ctx.waitUntil(job)
  }
  // 担当の人になった（新しく作った・担当を変えた）ときは、その人の端末にだけ知らせる
  const newlyAssigned = task?.assign === 'person' && !saved.stale && !task.deletedAt
    && (created || (prevTask && (prevTask.assign_mode !== 'person' || prevTask.assignee_id !== task.assigneeId)))
  if (newlyAssigned) {
    const job = notifyTaskAssigned(env, code, task, except)
      .catch(e => console.warn('[push] task assign notify failed:', getField(e, 'message') ?? e))
    if (ctx?.waitUntil) ctx.waitUntil(job)
  }
}
