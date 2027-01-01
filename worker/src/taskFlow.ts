import type { TaskRow } from './d1Rows.js'
import type { TaskAction } from './taskReassign.js'
import { logStatements } from './changeLog.js'
import { serverUpdatedAt } from './taskPatch.js'
import { responsibleAdmin } from './staffJoinTask.js'

// 作業の開始・差し戻し・対応不要で終了（UX-001・migration 0066）。認証・店舗・IDと版の形式は changeClaim で検査済み。
export const FLOW_ACTIONS: readonly string[] = ['start', 'stop', 'return', 'close', 'revive', 'ackReopen']
const REASON_MAX = 100
const CONFLICT = { _status: 409, error: '担当や内容が更新されました。最新の業務を確認してください' }
/** 人が作った共有の業務だけ（参加申請・管理者だけ・イベント・アプリが作ったもの・「全員」は除く） */
export const COMMON = `deleted_at IS NULL AND kind IS NULL AND visibility IS NULL AND category IS NOT 'event'
    AND created_by IS NOT 'pantops' AND assign_mode IS NOT 'all'`

interface Plan { where: string, binds: unknown[], set: string, values: unknown[], log: string, changes: Record<string, unknown> }

/** 記録に残す名前（名前が無ければ役目） */
const _actorName = (actor: TaskAction['actor']): string => (actor.name || (actor.staff ? 'スタッフ' : 'オーナー')).slice(0, 40)

export async function changeFlow({ db, code, actor, id, version, action, push }: TaskAction, raw: unknown) {
  const reason = typeof raw === 'string' ? raw.trim() : ''
  if (reason.length > REASON_MAX || (action === 'return' && !reason)) return { _status: 400, error: `理由を${REASON_MAX}文字以内で入力してください` }
  const at = serverUpdatedAt(version)
  const name = _actorName(actor)
  const admin = actor.admin ? 1 : 0
  const why = reason ? { reason: [null, reason] } : {}
  const mine = "done_at IS NULL AND assign_mode='person' AND assignee_id=?"
  const plans: Record<string, Plan> = {
    start: { where: mine + ' AND started_at IS NULL AND progress IS NULL', binds: [actor.id],
      set: 'started_at=?,wait_note=NULL', values: [at], log: 'edit', changes: {} },
    stop: { where: mine + ' AND started_at IS NOT NULL AND progress IS NULL', binds: [actor.id],
      set: 'started_at=NULL,wait_note=NULL', values: [], log: 'edit', changes: {} },
    // 引き受けたものは「誰でも」へ、割り振られたものは「未定」にして作った人へ返す
    return: { where: mine + ' AND handoff_to IS NULL AND (claimed_by IS NOT NULL OR created_by_id<>?)', binds: [actor.id, actor.id],
      set: "assign_mode=CASE WHEN claimed_by IS NOT NULL THEN 'anyone' ELSE 'none' END,assignee_id=NULL,assignee_name=NULL,returned_by=?,returned_name=?,return_reason=?",
      values: [actor.id, name, reason], log: 'edit', changes: { assigneeName: [name, null], ...why } },
    // 終えられるのは作った人と管理者
    close: { where: 'done_at IS NULL AND (created_by_id=? OR ?=1)', binds: [actor.id, admin],
      set: 'done_at=?,done_by=?,done_by_id=?,closed_at=?,close_reason=?,prev_done_at=NULL,prev_done_by_id=NULL',
      values: [at, name, actor.id, at, reason || null], log: 'done', changes: why },
    revive: { where: 'closed_at IS NOT NULL AND done_at IS NOT NULL AND (created_by_id=? OR ?=1)', binds: [actor.id, admin],
      set: 'done_at=NULL,done_by=NULL,done_by_id=NULL', values: [], log: 'undo', changes: {} },
    ackReopen: { where: 'reopen_to=?', binds: [actor.id], set: 'reopen_to=NULL,reopen_reason=NULL', values: [], log: 'edit', changes: {} },
  }
  const p = plans[action]
  if (!p) return { _status: 400, error: '対象の業務を確認してください' }
  const where = `shop_code=? AND id=? AND updated_at=? AND ${COMMON} AND ${p.where}`
  const binds = [code, id, version, ...p.binds]
  const row = await db.prepare('SELECT body,created_by_id,claimed_by,assignee_id FROM tasks WHERE ' + where).bind(...binds)
    .first<Pick<TaskRow, 'body' | 'created_by_id' | 'claimed_by' | 'assignee_id'>>()
  if (!row) return CONFLICT
  const logs = logStatements(db, code, actor, [{ target: 'task', targetId: id, action: p.log, changes: { ...p.changes, _flow: action, _name: row.body } }], { nowIso: at, guard: { sql: 'SELECT 1 FROM tasks WHERE ' + where, binds } })
  const write = db.prepare(`UPDATE tasks SET ${p.set},updated_at=? WHERE ${where}`).bind(...p.values, at, ...binds)
  const result = await db.batch([...logs, write])
  if (!result.at(-1)?.meta.changes) return CONFLICT
  if (action === 'return' && !row.claimed_by) push?.(await _creator(db, code, row.created_by_id), '業務が差し戻されました。要確認をご覧ください')
  if (action === 'close' && row.assignee_id && row.assignee_id !== actor.id) push?.(row.assignee_id, '担当の業務が「対応不要」で終わりました')
  return { ok: true, updatedAt: at }
}

/** 作った人が今も使えるならその人、いなければ管理者（差し戻しを受け取る人） */
async function _creator(db: D1Database, code: string, id: string): Promise<string> {
  if (id === 'owner') return id
  const ok = await db.prepare("SELECT 1 AS ok FROM staff WHERE shop_code=? AND id=? AND status='active'").bind(code, id).first()
  return ok ? id : String((await responsibleAdmin(db, code)).id)
}
