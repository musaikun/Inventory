// 作業の流れ（開始・差し戻し・対応不要・再対応）の読み方（UX-001・モック docs/mocks/ux-01-home.html の reason）
import type { Task } from '../composables/taskShape.js'

/** 見る人とこの1件の関係 */
export interface Viewer { admin: boolean, creator: boolean, assigned: boolean }

/** 作業の流れに対応する Worker が返した1件か（返さない間は入口を出さない） */
export const hasFlow = (t: Task): boolean => t.startedAt !== undefined
/** 待ちか。進行中として登録したものは状態で、「作業を開始」したものは待っているもの（waitNote）があるかで分かる */
export const isWaiting = (t: Task): boolean => (t.progress ? t.progress === 'waiting' : !!t.startedAt && !!t.waitNote)
/** 「待ち 業者の見積もり」 */
export const waitWords = (t: Task): string => `待ち ${t.waitNote ?? ''}`.trim()
/** 差し戻された・引き継ぎ先が未定で、担当を決めるのを待っている */
export const isReturned = (t: Task): boolean => !!t.returnedBy && t.assign === 'none' && !t.doneAt
const REPEATED = 3

/** 再対応・未完了に戻されたこと（attentionOf の先に見るもの）。無ければ '' */
function _reworkAttention(t: Task, me: Viewer, now: number): string {
  if (t.rework === 'received') return '再対応の依頼'
  if (t.rework === 'sent' && t.reworkAnswer && !t.reworkEscalated) return '対応不要の回答'
  if (t.reopenReason != null) return '未完了に戻されました'
  if (me.admin && t.reworkEscalated) return '再対応の確認依頼'
  if (me.admin && t.doneAt && t.reworkLimit && Date.parse(t.reworkLimit) <= now) return '再対応の期限超過'
  return ''
}

/** 「要確認」に出す理由。無ければ '' */
export function attentionOf(t: Task, me: Viewer, now: number): string {
  const rework = _reworkAttention(t, me, now)
  if (rework) return rework
  if (isReturned(t) && (me.creator || me.admin)) return '差し戻し・担当を決めてください'
  if (t.reassignment) return me.assigned ? '担当変更・あなたが担当です' : '担当変更・担当から外れました'
  if (t.doneAt) return ''
  if (t.handoff === 'received') return '引き継ぎ依頼'
  if (t.handoff === 'declined') return '辞退されました・あなたが担当です'
  if (me.admin && (t.reopenCount ?? 0) >= REPEATED) return `再対応 ${t.reopenCount}回目`
  return ''
}
