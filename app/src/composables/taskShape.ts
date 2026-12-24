// やること1件の形と、端末・サーバーから来たものの確かめ（useTasks が使う）
import type { TaskLike } from '../../../shared/taskRights.js'
import type { TaskStep } from '../services/taskFields'
import { isRecord } from './configShape.js'

/**
 * 1件。端末・サーバーから来た記録は、今ある確かめ（id があり、date が文字）だけを通して持つ。
 * 書いた項目のほかに、サーバーが足した項目もそのまま持つ
 */
export interface Task {
  rework?: string | null
  reworkReason?: string | null
  reopenCount?: number
  // 作業の流れ（migration 0066・UX-001）。対応する Worker のときだけ来る
  startedAt?: string | null
  returnedBy?: string | null, returnReason?: string | null
  closedAt?: string | null, closeReason?: string | null
  reworkDue?: string | null, reworkLimit?: string | null, reworkAnswer?: string | null, reworkEscalated?: boolean
  reopenReason?: string | null
  planId?: string | null
  reassignment?: string | null
  claimed?: boolean
  handoff?: string
  handoffTo?: string | null
  id: string
  date: string
  text: string
  createdBy?: string | null, createdById?: string | null, createdAt?: string | null
  doneAt?: string | null, doneBy?: string | null, doneById?: string | null
  deletedAt?: string | null, updatedAt?: string | null
  assign?: string | null, assigneeId?: string | null, assigneeName?: string | null
  doneList?: { id: string, name?: string, at: string }[] | null
  dueTime?: string | null, endTime?: string | null
  timeMode?: string | null, notifyDone?: boolean
  visibility?: string | null, category?: string | null, kind?: string | null
  progress?: string | null, waitNote?: string | null, deadline?: string | null
  steps?: TaskStep[] | null, lastNote?: { body: unknown, by: unknown, at: unknown } | null, note?: string | null
  prevDoneAt?: string | null, prevDoneById?: string | null
  [k: string]: unknown
}
/** 同じ版でも、見る人や Worker の対応で変わる項目（サーバーが見る人ごとに作る） */
export const LIVE_KEYS = ['rework', 'reworkReason', 'reopenCount', 'reassignment', 'claimed', 'handoff', 'handoffTo', 'startedAt', 'returnedBy', 'returnReason',
  'closedAt', 'closeReason', 'reworkDue', 'reworkLimit', 'reworkAnswer', 'reworkEscalated', 'reopenReason', 'planId']
/** 経過の1件（サーバーが時刻と人を刻む） */
export interface TaskNote { id?: string, body: string, by?: string, at: string }
/** 記録として持てるか（今ある確かめ: id があり、date が文字） */
export const isTask = (t: unknown): t is Task => isRecord(t) && !!t.id && typeof t.date === 'string'

/** 経過の1件として持てるか */
export const isNote = (n: unknown): n is TaskNote => isRecord(n) && typeof n.body === 'string' && typeof n.at === 'string'

// 権限の規則（shared/taskRights）が読むところだけを、文字かどうか確かめて取り出す。
// 画面の下書き・取り寄せた記録など、どの形の1件を渡されても同じ規則で見る
const _s = (v: unknown): string | null => (typeof v === 'string' ? v : null)
export function taskLike(t: unknown): TaskLike | null {
  if (!isRecord(t)) return null
  return {
    id: typeof t.id === 'string' || typeof t.id === 'number' ? t.id : null,
    kind: _s(t.kind), deletedAt: _s(t.deletedAt), doneAt: _s(t.doneAt), doneById: _s(t.doneById),
    doneList: Array.isArray(t.doneList) ? t.doneList.filter(isRecord).map(x => ({ ...x, id: String(x.id ?? ''), at: String(x.at ?? '') })) : null,
    assign: _s(t.assign), assigneeId: _s(t.assigneeId), createdBy: _s(t.createdBy), createdById: _s(t.createdById),
    prevDoneAt: _s(t.prevDoneAt), prevDoneById: _s(t.prevDoneById),
  }
}
