// ホームの行に出す進み具合のバー（UX-001・User 2027-01-02）。サブタスクと期限、両方あれば2本。
// 期限は「過ぎた分」を伸ばす。どちらも右へ伸びるので、期限の方が長ければ遅れぎみと分かる。残りの日数は言葉で出す
import { isEvent } from './taskFields.js'
import type { Task } from '../composables/taskShape.js'

export interface HomeBar { k: 'steps' | 'due', label: string, pct: number, words: string, near: boolean }

const _days = (from: string, to: string): number => Math.round((Date.parse(to) - Date.parse(from)) / 86400_000)
/** 何日も続く業務か。進行中として登録したものか、終わる日が始まりより後のもの */
export const isLong = (t: Task): boolean => !!t.progress || (!isEvent(t) && !!t.date && !!t.deadline && t.deadline > t.date)

/** サブタスクの進み具合（無ければ空） */
export function stepsBar(steps: readonly { done?: unknown }[]): HomeBar[] {
  const done = steps.filter(x => x.done).length
  return steps.length ? [{ k: 'steps', label: 'サブタスク', pct: done / steps.length * 100, words: `${done}/${steps.length}`, near: false }] : []
}
export function homeBars(t: Task, today: string): HomeBar[] {
  const out = stepsBar(t.steps ?? [])
  // 期限: 始まっていて、まだ過ぎていない期間だけ（1日の業務・期限超過には出さない）
  if (!t.deadline || !isLong(t) || !t.date || t.date > today || t.deadline < today) return out
  const left = _days(today, t.deadline)
  out.push({ k: 'due', label: '期限', pct: (_days(t.date, today) + 1) / (_days(t.date, t.deadline) + 1) * 100, words: left ? `あと${left}日` : '今日まで', near: left < 2 })
  return out
}
