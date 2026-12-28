import type { TaskRow } from './d1Rows.js'

/** tasks のうち、作業の流れの列（migration 0066・UX-001） */
export interface TaskFlowCols {
  started_at: string | null
  returned_by: string | null
  returned_name: string | null
  return_reason: string | null
  closed_at: string | null
  close_reason: string | null
  rework_at: string | null
  rework_due: string | null
  rework_answer: string | null
  rework_escalated_at: string | null
  rework_alerted_at: string | null
  reopen_to: string | null
  reopen_reason: string | null
  plan_id: string | null
}
export const FLOW_COLS = `started_at, returned_by, returned_name, return_reason, closed_at, close_reason,
      rework_at, rework_due, rework_answer, rework_escalated_at, reopen_to, reopen_reason, plan_id`

/** 期限の無い再対応の依頼は、24時間で管理者の確認に上げる */
export const REWORK_LIMIT_MS = 24 * 3600_000

type Row = Omit<TaskFlowCols, 'rework_alerted_at'> & Pick<TaskRow, 'done_by_id' | 'rework_by' | 'created_by_id'>
/** 再対応の依頼の中身（当事者と管理者だけに見せる） */
function _reworkView(r: Row, party: boolean) {
  if (!party) return { reworkDue: null, reworkLimit: null, reworkAnswer: null, reworkEscalated: false }
  const at = r.rework_at ? Date.parse(r.rework_at) : NaN
  return {
    reworkDue: r.rework_due ?? null,
    reworkLimit: Number.isFinite(at) && !r.rework_answer ? r.rework_due ?? new Date(at + REWORK_LIMIT_MS).toISOString() : null,
    reworkAnswer: r.rework_answer ?? null,
    reworkEscalated: !!r.rework_escalated_at,
  }
}
/** 端末へ返す形。理由・回答は、当事者（依頼した人・完了した人・作った人）と管理者だけ */
export function taskFlowView(r: Row, viewer: string, admin: boolean) {
  const party = !!viewer && (admin || viewer === r.done_by_id || viewer === r.rework_by)
  return {
    startedAt: r.started_at ?? null,
    returnedBy: r.returned_by ? r.returned_name || 'スタッフ' : null, returnReason: r.return_reason ?? null,
    closedAt: r.closed_at ?? null, closeReason: r.close_reason ?? null,
    ..._reworkView(r, party),
    reopenReason: viewer && viewer === r.reopen_to ? r.reopen_reason ?? '' : null,
    planId: r.plan_id ?? null,
  }
}
