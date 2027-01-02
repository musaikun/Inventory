// 自分のみ・複数人の業務の、時刻・メモ・サブタスク（UX-001・0072・0073）
import { isRecord } from '../composables/configShape.js'
import { timeWords } from '../../../shared/taskTime.js'

export interface DetailFields { time?: string | null, endTime?: string | null, note?: string | null, steps?: { id: string, text: string }[] }
export const isTexts = (v: unknown): v is string[] => Array.isArray(v) && v.every(x => typeof x === 'string')
/** 受け取った形（欄の無い古い Worker もある） */
export const hasDetails = (v: Record<string, unknown>): boolean => [v.time, v.endTime, v.note].every(x => x == null || typeof x === 'string') &&
  (v.steps === undefined || (Array.isArray(v.steps) && v.steps.every(x => isRecord(x) && typeof x.id === 'string' && typeof x.text === 'string')))
/** 「9:00」「9:00〜10:00」。無ければ '' */
export const clock = (t: DetailFields): string => timeWords(t.time, t.endTime, null, s => s.replace(/^0/, ''))
/** サブタスクに✓を合わせる */
export const ticked = (t: DetailFields, ids: readonly string[] = []) => (t.steps ?? []).map(s => ({ ...s, done: ids.includes(s.id) }))
