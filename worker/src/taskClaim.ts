import { changeRework, REWORK_ACTIONS } from './taskRework.js'
import { changeFlow, FLOW_ACTIONS } from './taskFlow.js'
import { forceReassignment, confirmReassignment, type AssignmentPush } from './taskReassign.js'
import { changeHandoff } from './taskHandoff.js'
import type { Actor } from './routeGuards.js'
import { logStatements } from './changeLog.js'
import { serverUpdatedAt } from './taskPatch.js'
import { getField } from './unknownField.js'

// 画面が読んだ版・担当・公開範囲を同じ書き込みで検査する。担当IDは認証からだけ取得。
export async function changeClaim(db: D1Database, code: string, actor: Actor, input: unknown, push?: AssignmentPush) {
  const id = getField(input, 'claimTaskId')
  const version = getField(input, 'expectedAt')
  const action = getField(input, 'assignmentAction')
  if (!actor.ctx || actor.ctx.shopCode !== code || !actor.id) return { _status: 403, error: 'ログインが必要です' }
  if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id) || id.startsWith('auto_') ||
      typeof version !== 'string' || version.length > 40 || !Number.isFinite(Date.parse(version)) ||
      typeof action !== 'string' || ![...REWORK_ACTIONS,...FLOW_ACTIONS,'force','ack','claim','release','offer','accept','decline','cancel','dismiss'].includes(action)) return { _status: 400, error: '対象の業務を確認してください' }
  const context = {db,code,actor,id,version,action,push}
  if (REWORK_ACTIONS.includes(action)) return changeRework(context,getField(input,'reason'),getField(input,'due'))
  if (FLOW_ACTIONS.includes(action)) return changeFlow(context,getField(input,'reason'))
  if (action === 'force') return forceReassignment(context,getField(input,'targetId'))
  if (action === 'ack') return confirmReassignment(db,code,actor,id,getField(input,'noticeAt'))
  if (action !== 'claim' && action !== 'release') return changeHandoff(context,getField(input,'targetId'))
  const claim = action === 'claim'
  const at = serverUpdatedAt(version)
  const name = (actor.name || (actor.staff ? 'スタッフ' : 'オーナー')).slice(0,40)
  const predicate = `id = ? AND shop_code = ? AND updated_at = ?
    AND done_at IS NULL AND deleted_at IS NULL AND kind IS NULL
    AND visibility IS NULL AND category IS NOT 'event' AND created_by IS NOT 'pantops'
    AND ${claim ? "COALESCE(assign_mode, 'anyone') = 'anyone' AND assignee_id IS NULL"
      : "assign_mode = 'person' AND assignee_id = ? AND claimed_by = ? AND handoff_to IS NULL"}`
  const params = [id, code, version, ...(claim ? [] : [actor.id,actor.id])]
  const modes = claim ? ['anyone','person'] : ['person','anyone']
  // D1 batch は直列・全体が1トランザクション。同じ条件で先に履歴を書き、競合時は両方とも0件。
  const logs = logStatements(db, code, actor, [{target:'task', targetId:id, action:'edit',
    changes:{ assign:modes, assigneeName:claim ? [null,name] : [name,null], _assignment:action }}], { nowIso: at, guard: {sql:'SELECT 1 FROM tasks WHERE '+predicate, binds:params} })
  const write = db.prepare(`UPDATE tasks SET assign_mode=?, assignee_id=?, assignee_name=?, claimed_by=?, updated_at=? WHERE ${predicate}`)
    .bind(modes[1],claim ? actor.id : null,claim ? name : null,claim ? actor.id : null,at,...params)
  const results = await db.batch([...logs,write])
  if (!results.at(-1)?.meta.changes) return { _status:409, error:'担当や内容が更新されました。最新の業務を確認してください' }
  return { ok:true, updatedAt:at }
}
