import type { TaskAction } from './taskReassign.js'
import type { TaskRow } from './d1Rows.js'
import { logStatements } from './changeLog.js'
import { serverUpdatedAt } from './taskPatch.js'

type Kind = { offer: boolean, accept: boolean, recipient: boolean, action: string }

/** 今の業務がこの引き継ぎの操作をしてよい状態かを見る条件と、その値 */
function _where(k: Kind, { code, id, version, me, to }: { code: string, id: string, version: string, me: string, to: string }): { where: string, binds: unknown[] } {
  const staffCheck = (k.offer || k.accept) && to !== 'owner'
  const where = `shop_code=? AND id=? AND updated_at=? AND assign_mode='person'
    AND done_at IS NULL AND deleted_at IS NULL AND kind IS NULL AND visibility IS NULL
    AND category IS NOT 'event' AND created_by IS NOT 'pantops'
    AND ${k.recipient ? 'handoff_to=? AND handoff_declined=0' : 'assignee_id=?'}
    ${k.offer ? 'AND handoff_to IS NULL' : 'AND handoff_to IS NOT NULL'}
    ${k.action === 'dismiss' ? 'AND handoff_declined=1' : ''}
    ${k.action === 'cancel' ? 'AND handoff_declined=0' : ''}
    ${staffCheck ? "AND EXISTS (SELECT 1 FROM staff WHERE shop_code=tasks.shop_code AND id=? AND status='active')" : ''}`
  return { where, binds: [code, id, version, me, ...(staffCheck ? [to] : [])] }
}

/** 書き換える列とその値（依頼・辞退・それ以外は依頼を消し、承諾なら担当を移す） */
function _set(k: Kind, { to, me, name }: { to: string, me: string, name: string }): { set: string, values: unknown[] } {
  if (k.offer) return { set: 'handoff_to=?', values: [to] }
  if (k.action === 'decline') return { set: 'handoff_declined=1', values: [] }
  if (k.accept) return { set: 'handoff_to=NULL, handoff_declined=0, assignee_id=?, assignee_name=?, claimed_by=NULL', values: [me, name] }
  return { set: 'handoff_to=NULL, handoff_declined=0', values: [] }
}

const _validTarget = (target: unknown, me: string): target is string => typeof target === 'string' && /^[\w-]{1,64}$/.test(target) && target !== me

// 認証・対象IDと版の形式は changeClaim で検査済み。
export async function changeHandoff({db,code,actor,id,version,action,push}:TaskAction, target:unknown) {
  const k: Kind = { offer: action === 'offer', accept: action === 'accept', recipient: action === 'accept' || action === 'decline', action }
  const conflict = { _status:409, error:'依頼や担当が更新されました' }
  if (k.offer && !_validTarget(target, actor.id)) return { _status:400, error:'自分以外のスタッフを選んでください' }
  const to = k.offer && typeof target === 'string' ? target : actor.id
  const { where, binds } = _where(k, { code, id, version, me: actor.id, to })
  const row = await db.prepare('SELECT assignee_id,assignee_name FROM tasks WHERE '+where).bind(...binds)
    .first<Pick<TaskRow,'assignee_name'|'assignee_id'>>()
  if (!row) return conflict
  const at = serverUpdatedAt(version)
  const name = actor.name || (actor.staff ? 'スタッフ' : 'オーナー')
  const changes = { _assignment:action, ...(k.accept ? {assigneeName:[row.assignee_name,name]} : {}) }
  const logs = logStatements(db, code, actor, [{target:'task',targetId:id,action:'edit',changes}], { nowIso: at, guard: {sql:'SELECT 1 FROM tasks WHERE '+where,binds} })
  const { set, values } = _set(k, { to, me: actor.id, name })
  const write = db.prepare('UPDATE tasks SET updated_at=?, '+set+' WHERE '+where).bind(at,...values,...binds)
  const results = await db.batch([...logs,write])
  if (!results.at(-1)?.meta.changes) return conflict
  if (k.offer) push?.(to,'引き継ぎ依頼が届きました。要確認をご覧ください')
  if (k.recipient && row.assignee_id) push?.(row.assignee_id,k.accept ? '引き継ぎが承諾されました' : '引き継ぎが辞退されました。要確認をご覧ください')
  return {ok:true,updatedAt:at}
}
