import type { Actor } from './routeGuards.js'
import type { TaskRow } from './d1Rows.js'
import type { AssignmentPush } from './taskReassign.js'
import { logStatements } from './changeLog.js'
import { serverUpdatedAt } from './taskPatch.js'

// changeClaim が認証・店舗・IDと版の形式を検査。依頼者は完了を解除できない。
export async function changeRework(db:D1Database, code:string, actor:Actor, id:string,
  version:string, action:string, raw:unknown, push?:AssignmentPush) {
  const request = action === 'requestRework'
  const reopen = action === 'reopen'
  const reason = typeof raw === 'string' ? raw.trim() : ''
  if ((request && !reason) || reason.length > 200) return {_status:400,error:'再対応の理由を200文字以内で入力してください'}
  const where = `shop_code=? AND id=? AND updated_at=? AND done_at IS NOT NULL
    AND done_by_id IS NOT NULL AND done_by_id<>'' AND deleted_at IS NULL AND kind IS NULL
    AND visibility IS NULL AND category IS NOT 'event' AND created_by IS NOT 'pantops' AND assign_mode IS NOT 'all'
    AND ${request ? 'done_by_id<>? AND rework_by IS NULL' : reopen ? 'done_by_id=?' : 'rework_by=?'}`
  const binds = [code,id,version,actor.id]
  const row = await db.prepare('SELECT done_by_id,done_at,rework_by FROM tasks WHERE '+where)
    .bind(...binds).first<Pick<TaskRow,'done_by_id'|'done_at'|'rework_by'>>()
  const conflict = {_status:409,error:'完了状態や依頼が変わりました。最新の業務を確認してください'}
  if (!row?.done_by_id) return conflict
  const at = serverUpdatedAt(version)
  const changes = { _rework:action,
    ...(reopen ? {doneAt:[row.done_at,null],_previousBy:row.done_by_id} : {}) }
  const logs = logStatements(db,code,actor,[{target:'task',targetId:id,action:reopen ? 'undo' : 'edit',changes}],at,
    {sql:'SELECT 1 FROM tasks WHERE '+where,binds})
  const set = request ? 'rework_by=?,rework_reason=?' : 'rework_by=NULL,rework_reason=NULL' +
    (reopen ? ',done_at=NULL,done_by=NULL,done_by_id=NULL,prev_done_at=NULL,prev_done_by_id=NULL,reopen_count=reopen_count+1' : '')
  const write = db.prepare('UPDATE tasks SET updated_at=?, '+set+' WHERE '+where)
    .bind(at,...(request ? [actor.id,reason] : []),...binds)
  const result = await db.batch([...logs,write])
  if (!result.at(-1)?.meta.changes) return conflict
  if (request) push?.(row.done_by_id,'再対応の依頼が届きました。要確認をご覧ください')
  if (reopen && row.rework_by) push?.(row.rework_by,'再対応の依頼を受けて業務が未完了に戻りました')
  return {ok:true,updatedAt:at}
}
