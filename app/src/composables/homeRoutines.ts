// ホームの「ルーティン」に出す今日の回（HomeRoutines と「表示」の絞り込みで同じものを使う・UX-001）
import { checklistsForDay } from './useChecklists.js'
import { isSimple, repeatKind, type SlotRun } from '../services/checklistSchedule.js'

export interface RoutineRow { s: SlotRun, key: string, simple: boolean, name: string, late: boolean }
export const homeRoutines = (today: string, now: string): RoutineRow[] =>
  checklistsForDay(today).filter(d => repeatKind(d.cl) !== 'none').flatMap(d => d.slots.map((s, i) => ({
    s, key: `${d.cl.id}|${s.slot}`, simple: isSimple(d.cl) && s.items.length === 1,
    name: `${d.cl.name ?? ''}${d.slots.length > 1 ? `（${i + 1}回目）` : ''}`, late: !!s.slot && !s.complete && !s.skipped && s.slot < now,
  })))
