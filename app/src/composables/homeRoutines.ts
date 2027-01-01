// ホームの「繰り返し」に出す、チェック表の今日の回（UX-001）
import { checklistsForDay } from './useChecklists.js'
import { isSimple, repeatKind, repeatLabel, type SlotRun } from '../services/checklistSchedule.js'

export interface RoutineRow { s: SlotRun, key: string, simple: boolean, name: string, late: boolean, when: string }
/** 毎日でなければ、いつ出るかを添える（「毎週木」「毎月末日」） */
const when = (cl: unknown) => ({ daily: '', weekly: `毎週${repeatLabel(cl)}` })[repeatKind(cl)] ?? repeatLabel(cl)
export const homeRoutines = (today: string, now: string): RoutineRow[] =>
  checklistsForDay(today).filter(d => repeatKind(d.cl) !== 'none').flatMap(d => d.slots.map((s, i) => ({
    s, when: when(d.cl), key: `${d.cl.id}|${s.slot}`, simple: isSimple(d.cl) && s.items.length === 1,
    name: `${d.cl.name ?? ''}${d.slots.length > 1 ? `（${i + 1}回目）` : ''}`, late: !!s.slot && !s.complete && !s.skipped && s.slot < now,
  })))
