// 自分のみ（personal_tasks）と複数人（group_tasks・group_rules）の、時刻・メモ・サブタスク（UX-001・0072・0073）
import { getField } from './unknownField.js'
import { readSteps } from './taskStore.js'

/** 行の列（自分のみ・複数人・繰り返しの決まりで同じ） */
export interface DetailCols { due_time: string | null, end_time: string | null, note: string | null, steps_json: string | null }
export interface Details { time: string | null, endTime: string | null, note: string | null, steps: string | null }

const NOTE_MAX = 500, HHMM = /^([01]\d|2[0-3]):[0-5]\d$/
const validTime = (v: unknown): v is string | null => v === null || (typeof v === 'string' && HHMM.test(v))
const validNote = (v: unknown): v is string | null => v === null || (typeof v === 'string' && v.length <= NOTE_MAX)
/** サブタスクを保存する文字に（無ければ null）。1つでも形が違えば undefined */
function stepsJson(v: unknown): string | null | undefined {
  const list = readSteps(v)
  if (!Array.isArray(v) || list.length !== v.length) return
  return list.length ? JSON.stringify(list.map(s => ({ id: s.id, text: s.text }))) : null
}
/** 終わりの時刻。送ってこない古い端末では、始まりより後のままなら残す。始まりより前・始まりが無いものは undefined */
function endTimeOf(sent: unknown, time: string | null, was: string | null): string | null | undefined {
  if (sent === undefined) return time && was && was > time ? was : null
  if (!validTime(sent)) return
  return sent === null || (time && sent > time) ? sent : undefined
}
/** 送ってきた中身。送ってこない欄は前のまま（was）。形が違えば undefined */
export function readDetails(input: unknown, was: DetailCols = { due_time: null, end_time: null, note: null, steps_json: null }): Details | undefined {
  const or = (k: string, old: unknown) => { const v = getField(input, k); return v === undefined ? old : v }
  const time = or('time', was.due_time), note = or('note', was.note), sent = getField(input, 'steps')
  const steps = sent === undefined ? was.steps_json : stepsJson(sent)
  if (!validTime(time) || !validNote(note) || steps === undefined) return
  const endTime = endTimeOf(getField(input, 'endTime'), time, was.end_time)
  return endTime === undefined ? undefined : { time, endTime, note: note?.trim() || null, steps }
}
/** 端末へ返す形 */
export const detailsView = (r: DetailCols) => ({ time: r.due_time, endTime: r.end_time, note: r.note, steps: readSteps(r.steps_json).map(s => ({ id: s.id, text: s.text })) })
/** 送ってきた✓のうち、今あるサブタスクの id */
export function pickTicks(stepsJson: string | null, sent: unknown): string[] | undefined {
  return Array.isArray(sent) ? readSteps(stepsJson).map(s => s.id).filter(id => sent.includes(id)) : undefined
}
