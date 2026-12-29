import type { TaskRow } from './d1Rows.js'
import type { TaskAction } from './taskReassign.js'
import { logStatements } from './changeLog.js'
import { serverUpdatedAt } from './taskPatch.js'
import { responsibleAdmin } from './staffJoinTask.js'
import { COMMON } from './taskFlow.js'
import { REWORK_LIMIT_MS } from './taskFlowRow.js'

export const REWORK_ACTIONS: readonly string[] = ['requestRework', 'reopen', 'withdrawRework', 'declineRework', 'escalateRework', 'adminReopen', 'settleRework']
/** 理由が要る操作 */
const NEED_REASON = ['requestRework', 'declineRework', 'adminReopen']

const CLEAR_REWORK = 'rework_by=NULL,rework_reason=NULL'
const REOPEN = CLEAR_REWORK + ',done_at=NULL,done_by=NULL,done_by_id=NULL,prev_done_at=NULL,prev_done_by_id=NULL,reopen_count=reopen_count+1'

type Op = { who:string, set:string, values?:unknown[] }
/** 操作ごとに、できる人（条件）と書く列 */
function _ops(actorId: string, reason: string, at: string, due: string | null): Record<string, Op> {
  return {
    requestRework: { who:'done_by_id<>? AND rework_by IS NULL', set:'rework_by=?,rework_reason=?,rework_at=?,rework_due=?', values:[actorId,reason,at,due] },
    reopen: { who:'done_by_id=?', set:REOPEN },
    withdrawRework: { who:'rework_by=?', set:CLEAR_REWORK },
    declineRework: { who:'done_by_id=? AND rework_by IS NOT NULL AND rework_answer IS NULL', set:'rework_answer=?', values:[reason] },
    escalateRework: { who:'rework_by=? AND rework_escalated_at IS NULL', set:'rework_escalated_at=?', values:[at] },
    adminReopen: { who:'done_by_id<>?', set:REOPEN+',reopen_to=done_by_id,reopen_reason=?', values:[reason] },
    settleRework: { who:'?<>\'\' AND rework_by IS NOT NULL', set:CLEAR_REWORK },
  }
}

/** 理由・期限・管理者だけの操作を確かめる。断るなら応答、通せば期限（無ければ null） */
function _reworkInput(action: string, reason: string, rawDue: unknown, admin: boolean): { due: string | null } | { _status: number, error: string } {
  if ((NEED_REASON.includes(action) && !reason) || reason.length > 200) return {_status:400,error:'再対応の理由を200文字以内で入力してください'}
  let due: string | null = null
  if (action === 'requestRework' && rawDue) {
    const ms = typeof rawDue === 'string' && rawDue.length <= 40 ? Date.parse(rawDue) : NaN
    if (!Number.isFinite(ms) || ms <= Date.now()) return {_status:400,error:'期限は未来の日時を選んでください'}
    due = new Date(ms).toISOString()
  }
  if (['adminReopen','settleRework'].includes(action) && !admin) return {_status:403,error:'管理者のみ操作できます'}
  return { due }
}

type ReworkRow = Pick<TaskRow,'done_by_id'|'done_at'|'rework_by'|'reopen_count'>
/** 書けた後、関係する人へ知らせる（自分には送らない） */
async function _tellRework({ db, code, actor, action, push }: Pick<TaskAction, 'db' | 'code' | 'actor' | 'action' | 'push'>, row: ReworkRow): Promise<void> {
  const tell = (to:string|null|undefined,message:string) => { if (to && to !== actor.id) push?.(to,message) }
  const undo = action === 'reopen' || action === 'adminReopen'
  const messages: Record<string, [string|null|undefined, string][]> = {
    requestRework: [[row.done_by_id,'再対応の依頼が届きました。要確認をご覧ください']],
    adminReopen: [[row.done_by_id,'管理者が業務を未完了に戻しました。要確認をご覧ください']],
    declineRework: [[row.rework_by,'再対応の依頼に「対応不要」の回答が届きました。要確認をご覧ください']],
    settleRework: [[row.rework_by,'管理者が再対応の依頼を確認しました'], [row.done_by_id,'管理者が再対応の依頼を確認しました']],
  }
  if (undo) tell(row.rework_by,'再対応の依頼を受けて業務が未完了に戻りました')
  for (const [to, message] of messages[action] ?? []) tell(to, message)
  if (action === 'escalateRework') tell(await _admin(db,code),'再対応の確認を頼まれました。要確認をご覧ください')
  // 2回目からは管理者にも知らせる
  if (undo && row.reopen_count >= 1) tell(await _admin(db,code),`${row.reopen_count+1}回目の再対応です。業務を確認してください`)
}

// changeClaim が認証・店舗・IDと版の形式を検査。依頼者は完了を解除できない（戻せるのは完了した本人と、理由を付けた管理者）。
export async function changeRework(context:TaskAction, raw:unknown, rawDue?:unknown) {
  const {db,code,actor,id,version,action} = context
  const reason = typeof raw === 'string' ? raw.trim() : ''
  const input = _reworkInput(action, reason, rawDue, !!actor.admin)
  if ('error' in input) return input
  const at = serverUpdatedAt(version)
  const op = _ops(actor.id, reason, at, input.due)[action]
  if (!op) return {_status:400,error:'対象の業務を確認してください'}
  const where = `shop_code=? AND id=? AND updated_at=? AND done_at IS NOT NULL AND closed_at IS NULL
    AND done_by_id IS NOT NULL AND done_by_id<>'' AND ${COMMON} AND ${op.who}`
  const binds = [code,id,version,actor.id]
  const row = await db.prepare('SELECT done_by_id,done_at,rework_by,reopen_count FROM tasks WHERE '+where)
    .bind(...binds).first<ReworkRow>()
  const conflict = {_status:409,error:'完了状態や依頼が変わりました。最新の業務を確認してください'}
  if (!row?.done_by_id) return conflict
  const undo = action === 'reopen' || action === 'adminReopen'
  const changes = { _rework:action,
    ...(action === 'declineRework' || action === 'adminReopen' ? {reason:[null,reason]} : {}),
    ...(undo ? {doneAt:[row.done_at,null],_previousBy:row.done_by_id} : {}) }
  const logs = logStatements(db, code, actor, [{target:'task',targetId:id,action:undo ? 'undo' : 'edit',changes}], { nowIso: at, guard: {sql:'SELECT 1 FROM tasks WHERE '+where,binds} })
  const write = db.prepare('UPDATE tasks SET updated_at=?, '+op.set+' WHERE '+where).bind(at,...(op.values ?? []),...binds)
  const result = await db.batch([...logs,write])
  if (!result.at(-1)?.meta.changes) return conflict
  await _tellRework(context, row)
  return {ok:true,updatedAt:at}
}
const _admin = async (db:D1Database, code:string) => String((await responsibleAdmin(db,code)).id)

/** 期限（無ければ依頼から24時間）を過ぎた再対応を、管理者へ1回だけ知らせる（毎時の cron） */
export async function remindRework(db:D1Database, notify:(code:string,to:string,body:string)=>Promise<void>, nowMs:number=Date.now()):Promise<number> {
  const now = new Date(nowMs).toISOString()
  const rows = (await db.prepare(`SELECT id,shop_code,body FROM tasks
    WHERE rework_by IS NOT NULL AND rework_at IS NOT NULL AND rework_answer IS NULL AND rework_alerted_at IS NULL AND done_at IS NOT NULL AND deleted_at IS NULL
      AND (rework_due<=? OR (rework_due IS NULL AND rework_at<=?)) LIMIT 100`)
    .bind(now,new Date(nowMs-REWORK_LIMIT_MS).toISOString()).all<Pick<TaskRow,'id'|'shop_code'|'body'>>()).results ?? []
  for (const t of rows) {
    await db.prepare('UPDATE tasks SET rework_alerted_at=? WHERE id=? AND shop_code=?').bind(now,t.id,t.shop_code).run()
    await notify(t.shop_code,await _admin(db,t.shop_code),`再対応の期限を過ぎています：${t.body}`)
  }
  return rows.length
}
