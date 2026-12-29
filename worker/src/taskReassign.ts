import type { Actor } from './routeGuards.js'
import type { TaskRow, StaffRow, StoreRow } from './d1Rows.js'
import { logStatements } from './changeLog.js'
import { serverUpdatedAt } from './taskPatch.js'

export type AssignmentPush = (id:string, message:string) => void
export interface TaskAction {
  db:D1Database
  code:string
  actor:Actor
  id:string
  version:string
  action:string
  push:AssignmentPush | undefined
}
const conflict = { _status:409, error:'担当や通知が変わりました。最新の業務を確認してください' }

// changeClaim で本人・店舗・版の書式を確認済み。確認は業務の更新時刻を変えない。
export async function confirmReassignment(db:D1Database, code:string, actor:Actor, id:string, notice:unknown) {
  if (typeof notice !== 'string' || !notice || notice.length > 40) return conflict
  const where = 'shop_code=? AND task_id=? AND actor_id=? AND notice_at=?'
  const binds = [code,id,actor.id,notice]
  const logs = logStatements(db, code, actor, [{target:'task',targetId:id,action:'edit',changes:{_assignment:'ack'}}], { guard: {sql:'SELECT 1 FROM task_reassign WHERE '+where,binds} })
  const result = await db.batch([...logs,db.prepare('DELETE FROM task_reassign WHERE '+where).bind(...binds)])
  return result.at(-1)?.meta.changes ? {ok:true} : conflict
}

/** 新しい担当の名前（オーナーは店の持ち主の名前・スタッフは使っている人だけ。いなければ undefined） */
async function _assigneeName(db:D1Database, code:string, to:string): Promise<string|undefined> {
  if (to === 'owner') return (await db.prepare('SELECT owner_name FROM stores WHERE shop_code=?').bind(code).first<Pick<StoreRow,'owner_name'>>())?.owner_name || 'オーナー'
  return (await db.prepare("SELECT name FROM staff WHERE shop_code=? AND id=? AND status='active'").bind(code,to).first<Pick<StaffRow,'name'>>())?.name
}

export async function forceReassignment({db,code,actor,id,version,push}:TaskAction, to:unknown) {
  if (!actor.admin) return { _status:403, error:'管理者のみ変更できます' }
  if (typeof to !== 'string' || !/^[\w-]{1,64}$/.test(to)) return { _status:400, error:'担当者を選んでください' }
  const later = to === 'none'   // あとで決める（スタッフを止めるときの引き継ぎ・UX-001）
  const name = later ? '未定' : await _assigneeName(db,code,to)
  if (!name) return { _status:400, error:'有効な担当者を選んでください' }
  const where = `shop_code=? AND id=? AND updated_at=?
    AND ((assign_mode='person' AND assignee_id IS NOT NULL AND assignee_id<>?) OR (assign_mode='none' AND ?<>'none')) AND done_at IS NULL AND deleted_at IS NULL
    AND kind IS NULL AND visibility IS NULL AND category IS NOT 'event' AND created_by IS NOT 'pantops'
    AND (? IN ('owner','none') OR EXISTS (SELECT 1 FROM staff WHERE shop_code=tasks.shop_code AND id=? AND status='active' AND name=?))`
  const binds = [code,id,version,to,to,to,to,name]
  const prev = await db.prepare('SELECT assignee_id,assignee_name FROM tasks WHERE '+where).bind(...binds)
    .first<Pick<TaskRow,'assignee_id'|'assignee_name'>>()
  if (!prev) return conflict
  const at = serverUpdatedAt(version)
  const guard = {sql:'SELECT 1 FROM tasks WHERE '+where,binds}
  const logs = logStatements(db, code, actor, [{target:'task',targetId:id,action:'edit',
    changes:{_assignment:'force',assigneeName:[prev.assignee_name,later ? null : name],_from:prev.assignee_id,_to:to}}], { nowIso: at, guard: guard })
  const recipients = [prev.assignee_id,later ? null : to].filter(x=>!!x).map(String)
  const notices = assignmentNotices(db,{code,id,at},recipients,guard)
  // 「あとで決める」は、作った人と管理者の要確認に残す
  const write = later
    ? db.prepare("UPDATE tasks SET assign_mode='none', assignee_id=NULL, assignee_name=NULL, returned_by=?, returned_name=?, return_reason='引き継ぎ先を決めてください', updated_at=? WHERE "+where)
      .bind(actor.id,(actor.name || '管理者').slice(0,40),at,...binds)
    : db.prepare("UPDATE tasks SET assign_mode='person', assignee_id=?, assignee_name=?, updated_at=? WHERE "+where).bind(to,name,at,...binds)
  const result = await db.batch([...logs,...notices,write])
  if (!result.at(-1)?.meta.changes) return conflict
  if (prev.assignee_id) push?.(prev.assignee_id,'管理者が担当を変更しました。担当から外れた業務を確認してください')
  if (!later) push?.(to,'管理者があなたに業務を割り振りました。要確認をご覧ください')
  return {ok:true,updatedAt:at}
}

export function assignmentNotices(db:D1Database,{code,id,at}:{code:string,id:string,at:string},recipients:string[],
  guard:{sql:string,binds:readonly unknown[]}) {
  return recipients.map(person=>db.prepare(`INSERT INTO task_reassign(shop_code,task_id,actor_id,notice_at)
    SELECT ?,?,?,? WHERE EXISTS (${guard.sql})
    ON CONFLICT(shop_code,task_id,actor_id) DO UPDATE SET notice_at=excluded.notice_at`).bind(code,id,person,at,...guard.binds))
}
