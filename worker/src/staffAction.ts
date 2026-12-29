// POST /store/:code/staff/:id/:action（承認・断る・停止・再開・削除・役割・まとまり）。ほかのスタッフの処理は staffHandler.ts
import { logStatements, batchWithLog } from './changeLog.js'
import { resolveJoinTask } from './staffJoinTask.js'
import { _now } from './workerUtils.js'
import { normalizeGroups, groupsOf } from '../../shared/permissions.js'
import { getField } from './unknownField.js'
import type { StaffRow } from './d1Rows.js'
import { STAFF_ROLES, _requireAdmin, _adminTaken, _ADMIN_TAKEN, _grants, _staffView, _markDeletedInRecords } from './staffHandler.js'
import type { StaffDeny, StaffView } from './staffHandler.js'

type After = { status?: string, role?: string, grants_json?: string }   // 書いた後（記録と画面のため）
type StaffPlan = { set: [string, ...unknown[]], after: After, dropTokens?: true }
interface PlanCtx { code: string, id: string, st: StaffRow, body: { role?: unknown, groups?: unknown } | null | undefined, now: string, by: string }

/** 状態を変える操作（承認・断る・停止・再開・削除）。今の状態で合わなければ断る応答 */
async function _statusPlan(db: D1Database, { code, id, st, now, by }: PlanCtx, action: string): Promise<StaffPlan | StaffDeny | null> {
  const need = (status: string, error: string): StaffDeny | null => (st.status === status ? null : { _status: 409, error })
  switch (action) {
    case 'approve': {
      const bad = need('pending', '承認待ちではありません')
      if (bad) return bad
      if (st.role === 'admin' && await _adminTaken(db, code, id)) return _ADMIN_TAKEN
      return { set: ['status = ?, approved_at = ?, approved_by = ?', 'active', now, by], after: { status: 'active' } }
    }
    case 'reject':
      return need('pending', '承認待ちではありません') ?? { set: ['status = ?, pin_hash = NULL, pending_key_hash = NULL', 'rejected'], after: { status: 'rejected' } }
    case 'stop':
      return need('active', '使える状態ではありません') ?? { set: ['status = ?', 'stopped'], after: { status: 'stopped' }, dropTokens: true }
    case 'resume':
      return need('stopped', '停止中ではありません') ?? { set: ['status = ?', 'active'], after: { status: 'active' } }
    case 'delete':
      return { set: ['status = ?, pin_hash = NULL, pending_key_hash = NULL, deleted_at = ?', 'deleted', now], after: { status: 'deleted' }, dropTokens: true }
    default:
      return null
  }
}

/** 役割・まとまりを変える操作 */
async function _grantPlan(db: D1Database, { code, id, st, body }: PlanCtx, action: string): Promise<StaffPlan | StaffDeny> {
  if (action === 'role') {
    const role = STAFF_ROLES.find(r => r === body?.role) ?? null
    if (!role) return { _status: 400, error: '役割を選んでください' }
    if (role === 'admin' && await _adminTaken(db, code, id)) return _ADMIN_TAKEN
    // 肩書き（社員・アルバイト）を変えてもできることは変えない: 今のまとまりを新しい形で残す
    const grants = JSON.stringify(normalizeGroups(groupsOf(st.role, _grants(st))))
    return { set: ['role = ?, grants_json = ?', role, grants], after: { role, grants_json: grants } }
  }
  if (action === 'grants') {
    // 人ごとの4つのまとまり（User決定 2026-10-15）
    const grants = JSON.stringify(normalizeGroups(body?.groups))
    return { set: ['grants_json = ?', grants], after: { grants_json: grants } }
  }
  return { _status: 404, error: 'Not found' }
}

async function _staffPlan(db: D1Database, c: PlanCtx, action: string): Promise<StaffPlan | StaffDeny> {
  return await _statusPlan(db, c, action) ?? _grantPlan(db, c, action)
}

/** 変更の記録（AUDIT-001）: 誰を・どう変えたか */
function _staffChanges(st: StaffRow, after: After): Record<string, unknown> {
  const changes: Record<string, unknown> = { name: [st.name, st.name] }
  if (after.status && st.status !== after.status) changes.status = [st.status, after.status]
  if (after.role && st.role !== after.role) changes.role = [st.role, after.role]
  if (after.grants_json !== undefined && (st.grants_json ?? null) !== after.grants_json) changes.groups = [st.grants_json ?? null, after.grants_json]
  return changes
}

/** 付け足し（名前の印・参加申請のやること）は表示のため。失敗しても操作は済んでいる */
async function _afterStaffAction(db: D1Database, { code, id, st, now, actor }: { code: string, id: string, st: StaffRow, now: string, actor: { id: string, name: string | null } }, action: string): Promise<void> {
  const join = (result: string) => resolveJoinTask(db, code, { id, name: st.name }, result, actor).catch(() => {})
  if (action === 'approve') await join('承認しました')
  if (action === 'reject') await join('お断りしました')
  if (action === 'delete') {
    await _markDeletedInRecords(db, code, id, st.name, now).catch((e: unknown) => console.warn('[staff] mark deleted failed:', getField(e, 'message') ?? e))
    if (st.status === 'pending') await join('取り消しました')
  }
}

/**
 * POST /store/:code/staff/:id/:action … approve / reject / stop / resume / delete / role
 * 停止・削除・断るは、その人のトークンを即座に消す。
 */
export async function handleStaffAction(
  db: D1Database, request: Request, { code, id }: { code: string, id: string }, action: string, body: { role?: unknown, groups?: unknown } | null | undefined = {},
): Promise<StaffDeny | { staff: StaffView }> {
  const { deny, ctx } = await _requireAdmin(db, request, code)
  if (deny) return deny
  const st = await db.prepare('SELECT * FROM staff WHERE id = ? AND shop_code = ?').bind(id, code).first<StaffRow>()
  if (!st || st.status === 'deleted') return { _status: 404, error: 'スタッフが見つかりません' }
  if (ctx.staffId && ctx.staffId === id && ['stop', 'delete', 'role', 'grants'].includes(action)) {
    return { _status: 400, error: '自分自身は変えられません。オーナーか他の管理者に頼んでください' }
  }
  const now = _now()
  const plan = await _staffPlan(db, { code, id, st, body, now, by: ctx.staffId ?? 'owner' }, action)
  if ('error' in plan) return plan
  // 1回の操作の書き込み（状態・トークンの取り消し・変更の記録）は1つの batch で書く（DATA-001）。
  // 以前は別々で、途中で切れると「止めたのにトークンが残る」「止めたのに記録が無い」になり得た
  const [sql, ...args] = plan.set
  const stmts: D1PreparedStatement[] = [db.prepare(`UPDATE staff SET ${sql}, updated_at = ? WHERE id = ? AND shop_code = ?`).bind(...args, now, id, code)]
  if (plan.dropTokens) stmts.push(db.prepare('DELETE FROM auth_tokens WHERE staff_id = ?').bind(id))
  if (action === 'delete') {
    stmts.push(db.prepare('DELETE FROM personal_tasks WHERE shop_code=? AND actor_id=?').bind(code,id))
    stmts.push(db.prepare('DELETE FROM task_reminders WHERE shop_code=? AND actor_id=?').bind(code,id))
  }
  const actor = ctx.staffId ? { id: ctx.staffId, name: ctx.name } : { id: 'owner', name: ctx.name || 'オーナー' }
  await batchWithLog(db, stmts, logStatements(db, code, actor, [{ target: 'staff', targetId: id, action, changes: _staffChanges(st, plan.after) }], { nowIso: now }))
  await _afterStaffAction(db, { code, id, st, now, actor }, action)
  // 上で読んだ行（消しても行は残す）
  const row = await db.prepare('SELECT * FROM staff WHERE id = ?').bind(id).first<StaffRow>()
  return { staff: _staffView(row!) }
}
