import { changeRework, REWORK_ACTIONS } from './taskRework.js'
import { changeFlow, FLOW_ACTIONS } from './taskFlow.js'
import { forceReassignment, confirmReassignment, type AssignmentPush } from './taskReassign.js'
import { changeHandoff } from './taskHandoff.js'
import type { Actor } from './routeGuards.js'
import { logStatements } from './changeLog.js'
import { serverUpdatedAt } from './taskPatch.js'
import { getField } from './unknownField.js'

const ACTIONS = [...REWORK_ACTIONS, ...FLOW_ACTIONS, 'force', 'ack', 'claim', 'release', 'offer', 'accept', 'decline', 'cancel', 'dismiss']

/** 対象の業務・読んだ版・操作が正しい形か（アプリが自動で作った業務は対象外） */
function _validClaim(id: unknown, version: unknown, action: unknown): boolean {
  if (typeof id !== 'string' || !/^[\w-]{1,64}$/.test(id) || id.startsWith('auto_')) return false
  if (typeof version !== 'string' || version.length > 40 || !Number.isFinite(Date.parse(version))) return false
  return typeof action === 'string' && ACTIONS.includes(action)
}

/** 引き受ける・外す（自分の担当にする・誰でもに戻す） */
async function _claimOrRelease(db: D1Database, { code, actor, id, version, claim }: { code: string, actor: Actor, id: string, version: string, claim: boolean }) {
  const at = serverUpdatedAt(version)
  const name = (actor.name || (actor.staff ? 'スタッフ' : 'オーナー')).slice(0,40)
  const predicate = `id = ? AND shop_code = ? AND updated_at = ?
    AND done_at IS NULL AND deleted_at IS NULL AND kind IS NULL
    AND visibility IS NULL AND category IS NOT 'event' AND created_by IS NOT 'pantops'
    AND ${claim ? "COALESCE(assign_mode, 'anyone') = 'anyone' AND assignee_id IS NULL"
      : "assign_mode = 'person' AND assignee_id = ? AND claimed_by = ? AND handoff_to IS NULL"}`
  const params = [id, code, version, ...(claim ? [] : [actor.id,actor.id])]
  const modes = claim ? ['anyone','person'] : ['person','anyone']
  const mine = claim ? actor.id : null
  // D1 batch は直列・全体が1トランザクション。同じ条件で先に履歴を書き、競合時は両方とも0件。
  const logs = logStatements(db, code, actor, [{target:'task', targetId:id, action:'edit',
    changes:{ assign:modes, assigneeName:claim ? [null,name] : [name,null], _assignment:claim ? 'claim' : 'release' }}], { nowIso: at, guard: {sql:'SELECT 1 FROM tasks WHERE '+predicate, binds:params} })
  const write = db.prepare(`UPDATE tasks SET assign_mode=?, assignee_id=?, assignee_name=?, claimed_by=?, updated_at=? WHERE ${predicate}`)
    .bind(modes[1],mine,claim ? name : null,mine,at,...params)
  const results = await db.batch([...logs,write])
  if (!results.at(-1)?.meta.changes) return { _status:409, error:'担当や内容が更新されました。最新の業務を確認してください' }
  return { ok:true, updatedAt:at }
}

// 画面が読んだ版・担当・公開範囲を同じ書き込みで検査する。担当IDは認証からだけ取得。
export async function changeClaim(db: D1Database, code: string, actor: Actor, input: unknown, push?: AssignmentPush) {
  const id = getField(input, 'claimTaskId')
  const version = getField(input, 'expectedAt')
  const action = getField(input, 'assignmentAction')
  if (!actor.ctx || actor.ctx.shopCode !== code || !actor.id) return { _status: 403, error: 'ログインが必要です' }
  if (!_validClaim(id, version, action) || typeof id !== 'string' || typeof version !== 'string' || typeof action !== 'string') return { _status: 400, error: '対象の業務を確認してください' }
  const context = {db,code,actor,id,version,action,push}
  if (REWORK_ACTIONS.includes(action)) return changeRework(context,getField(input,'reason'),getField(input,'due'))
  if (FLOW_ACTIONS.includes(action)) return changeFlow(context,getField(input,'reason'))
  if (action === 'force') return forceReassignment(context,getField(input,'targetId'))
  if (action === 'ack') return confirmReassignment(db,code,actor,id,getField(input,'noticeAt'))
  if (action !== 'claim' && action !== 'release') return changeHandoff(context,getField(input,'targetId'))
  return _claimOrRelease(db, { code, actor, id, version, claim: action === 'claim' })
}
