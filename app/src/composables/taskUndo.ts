// 済んだ業務を戻す・再対応。できることは人と状態で違うが、入口は詳細の帯の1つめのボタンだけ（UX-001・User 2027-01-01）
// - 今日済ませた自分の分: 押すだけで戻る（圏外でもよい）。前の日の自分の分も戻せる（再対応として数える）
// - ほかの人の分: 管理者は理由を付けて戻す。ほかの人は再対応を依頼する（worker/src/taskRework.ts と同じ決まり）
import { shopCode } from './storeShopCode.js'
import { currentStaff, isAdmin, isAuthenticated } from './useAuth.js'
import { isMeId } from './useDeviceId.js'
import { canToggleTask, canUndoDone, isAutoTask, isEvent, reopenProgress, toggleTask, type Task } from './useTasks.js'
import { undoDoneWork } from './taskActions.js'
import { hasFlow } from '../services/taskFlow.js'
import { localDateKey } from '../utils/localDate.js'
import type { TaskActionInput } from './useTaskAction.js'

/** 開始・終了などの流れを使える業務か（対応する Worker のときだけ） */
export const flowUsable = (t: Task): boolean => hasFlow(t) && isAuthenticated.value && !t.deletedAt && !t.kind && !t.visibility && t.assign !== 'all' && !isAutoTask(t) && !isEvent(t)
/** 対応不要で終える・それを戻せるか（登録した人と管理者） */
export const canManageFlow = (t: Task): boolean => flowUsable(t) && (isMeId(t.createdById) || !currentStaff.value || isAdmin.value)

export interface ReworkOp { op: string, label: string, done: string, /** 理由を訊く */ why?: { hint: string, ok: string, body: string } }
const REOPEN: ReworkOp = { op: 'reopen', label: '未完了に戻す', done: '未完了に戻しました' }
const _usable = (t: Task) => !!t.doneAt && !!t.rework && isAuthenticated.value && !!shopCode.value

/** 完了した人・依頼した人が選べること */
function _ofMine(t: Task): ReworkOp[] {
  const flow = hasFlow(t)
  if (t.rework === 'mine') return [REOPEN]
  if (t.rework === 'received') return flow ? [{ ...REOPEN, label: '対応する（未完了に戻す）' }, { op: 'declineRework', label: '対応不要と答える', done: '回答を送りました', why: { hint: '対応しなくてよい理由', ok: '送る', body: '依頼した人に理由を伝えます。完了のまま残ります。' } }] : [REOPEN]
  if (t.rework !== 'sent') return []
  const out: ReworkOp[] = [t.reworkAnswer ? { op: 'withdrawRework', label: '回答を確認しました', done: '回答を確認しました' } : { op: 'withdrawRework', label: '依頼を取り消す', done: '依頼を取り消しました' }]
  if (flow && !t.reworkEscalated && !isAdmin.value) out.push({ op: 'escalateRework', label: '管理者に確認を依頼', done: '管理者に依頼しました' })
  return out
}
export function reworkOps(t: Task): ReworkOp[] {
  if (!_usable(t)) return []
  const out = _ofMine(t)
  if (hasFlow(t) && isAdmin.value && t.rework !== 'mine' && t.rework !== 'received') {
    out.push({ op: 'adminReopen', label: '理由を付けて未完了に戻す', done: '未完了に戻しました', why: { hint: '未完了に戻す理由', ok: '戻す', body: '完了した人に理由を伝えます。' } })
    if (t.rework === 'pending') out.push({ op: 'settleRework', label: '完了のまま依頼を終了する', done: '依頼を終了しました' })
  }
  return out
}
export const canRequestRework = (t: Task): boolean => _usable(t) && t.rework === 'other'

/** 再対応の今の様子。無ければ '' */
export const reworkWord = (t: Task): string => !t.doneAt ? ''
  : t.rework === 'received' ? '再対応の依頼' : t.rework !== 'pending' && t.rework !== 'sent' ? ''
    : t.reworkEscalated ? '管理者の確認待ち' : t.reworkAnswer ? '対応不要の回答' : '再対応を依頼中'

const _today = (t: Task) => !!t.doneAt && localDateKey(new Date(t.doneAt)) === localDateKey()
function _undoHere(t: Task): void {
  if (t.assign !== 'all' && !_today(t)) void undoDoneWork(t)   // 前の日の分は、理由（任意）を残せるようにする
  else if (t.progress) reopenProgress(t.id)
  else toggleTask(t.id)
}
/** 済んだ業務の、帯の1つめのボタン。run が無ければ戻せない（名前も「済み」にして、押せるように見せない） */
export function undoUse(t: Task, act: (op: string, done: string, input?: TaskActionInput) => unknown, sheet: () => void): { label: string, sub?: string, pressed: true, run?: () => unknown } {
  const pressed = true as const
  if (t.closedAt) return canManageFlow(t) ? { label: '終了を戻す', pressed, run: () => act('revive', '元に戻しました') } : { label: '終了', pressed }
  const own = !t.rework || (t.rework === 'mine' && _today(t))
  if (own) return (t.progress ? canUndoDone(t) : canToggleTask(t)) ? { label: '済みを戻す', pressed, run: () => _undoHere(t) } : { label: '済み', pressed }
  const ops = reworkOps(t), sub = reworkWord(t)
  if (t.rework === 'mine' && ops.length) return { label: '済みを戻す', pressed, run: () => act(REOPEN.op, REOPEN.done) }
  if (!ops.length && !canRequestRework(t)) return { label: '済み', sub, pressed }
  return { label: t.rework === 'received' || t.rework === 'sent' ? '再対応' : ops.length ? '済みを戻す' : '再対応を依頼', sub, pressed, run: sheet }
}
