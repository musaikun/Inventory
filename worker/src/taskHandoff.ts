import type { AssignmentPush } from './taskReassign.js'
import type { Actor } from './routeGuards.js'
import type { TaskRow } from './d1Rows.js'
import { logStatements } from './changeLog.js'
import { serverUpdatedAt } from './taskPatch.js'

// 認証・対象IDと版の形式は changeClaim で検査済み。
export async function changeHandoff(db:D1Database, code:string, actor:Actor, id:string,
  version:string, action:string, target:unknown, push?:AssignmentPush) {
  const offer = action === 'offer'
  const accept = action === 'accept'
  const recipient = accept || action === 'decline'
  const conflict = { _status:409, error:'依頼や担当が更新されました' }
  if (offer && (typeof target !== 'string' || !/^[\w-]{1,64}$/.test(target) || target === actor.id))
    return { _status:400, error:'自分以外のスタッフを選んでください' }
  const to = typeof target === 'string' && offer ? target : actor.id
  const where = `shop_code=? AND id=? AND updated_at=? AND assign_mode='person'
    AND done_at IS NULL AND deleted_at IS NULL AND kind IS NULL AND visibility IS NULL
    AND category IS NOT 'event' AND created_by IS NOT 'pantops'
    AND ${recipient ? 'handoff_to=? AND handoff_declined=0' : 'assignee_id=?'}
    ${offer ? 'AND handoff_to IS NULL' : 'AND handoff_to IS NOT NULL'}
    ${action === 'dismiss' ? 'AND handoff_declined=1' : ''}
    ${action === 'cancel' ? 'AND handoff_declined=0' : ''}
    ${(offer || accept) && to !== 'owner' ? "AND EXISTS (SELECT 1 FROM staff WHERE shop_code=tasks.shop_code AND id=? AND status='active')" : ''}`
  const binds = [code,id,version,actor.id,...((offer || accept) && to !== 'owner' ? [to] : [])]
  const row = await db.prepare('SELECT assignee_id,assignee_name FROM tasks WHERE '+where).bind(...binds)
    .first<Pick<TaskRow,'assignee_name'|'assignee_id'>>()
  if (!row) return conflict
  const at = serverUpdatedAt(version)
  const name = actor.name || (actor.staff ? 'スタッフ' : 'オーナー')
  const changes = { _assignment:action, ...(accept ? {assigneeName:[row.assignee_name,name]} : {}) }
  const logs = logStatements(db,code,actor,[{target:'task',targetId:id,action:'edit',changes}],
    at,{sql:'SELECT 1 FROM tasks WHERE '+where,binds})
  const set = offer ? 'handoff_to=?' : action === 'decline' ? 'handoff_declined=1'
    : 'handoff_to=NULL, handoff_declined=0' + (accept ? ', assignee_id=?, assignee_name=?, claimed_by=NULL' : '')
  const write = db.prepare('UPDATE tasks SET updated_at=?, '+set+' WHERE '+where)
    .bind(at,...(offer ? [to] : accept ? [actor.id,name] : []),...binds)
  const results = await db.batch([...logs,write])
  if (!results.at(-1)?.meta.changes) return conflict
  if (offer) push?.(to,'引き継ぎ依頼が届きました。要確認をご覧ください')
  if (recipient && row.assignee_id) push?.(row.assignee_id,accept ? '引き継ぎが承諾されました' : '引き継ぎが辞退されました。要確認をご覧ください')
  return {ok:true,updatedAt:at}
}
