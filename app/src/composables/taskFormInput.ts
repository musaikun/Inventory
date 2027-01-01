// 業務を追加が受け取る中身（お気に入り・チェック表・定期・やること・預けた中身）を型に絞る。
// 親（WorkAdd）は子の画面から受けた値をそのまま渡すので、ここで形を確かめる（REF-001）
import { isRecord } from './configShape'
import { frequency } from '../../../shared/monthRules.js'
import { asKind, type TemplateLike, type TextItem, type ChecklistLike, type TaskLike, type FormDraft, type FormItem, type OwnLike } from './taskFormState'

const str = (v: unknown): string | undefined => (typeof v === 'string' ? v : undefined)
const strOrNull = (v: unknown): string | null | undefined => (typeof v === 'string' || v === null ? v : undefined)
const strs = (v: unknown): string[] | undefined => (Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : undefined)

function textItems(v: unknown): TextItem[] | undefined {
  if (!Array.isArray(v)) return undefined
  return v.filter(isRecord).flatMap(x => (typeof x.text === 'string' ? [{ id: str(x.id), text: x.text }] : []))
}
function formItems(v: unknown): FormItem[] | undefined {
  if (!Array.isArray(v)) return undefined
  return v.filter(isRecord).flatMap(x => (typeof x.id === 'string' && typeof x.text === 'string' ? [{ id: x.id, text: x.text }] : []))
}

export function asTemplate(v: unknown): TemplateLike | null {
  if (!isRecord(v) || typeof v.name !== 'string') return null
  const d = v.data
  return {
    kind: str(v.kind), name: v.name,
    data: isRecord(d) ? {
      note: str(d.note), dueTime: str(d.dueTime), dueTimes: strs(d.dueTimes), items: textItems(d.items), repeat: str(d.repeat), repeatDays: d.repeatDays,
      assign: isRecord(d.assign) ? { mode: str(d.assign.mode), id: str(d.assign.id) } : undefined,
    } : undefined,
  }
}

export function asChecklistRef(v: unknown): { name: string; data?: { items?: TextItem[] } } | null {
  if (!isRecord(v) || typeof v.name !== 'string') return null
  return { name: v.name, data: isRecord(v.data) ? { items: textItems(v.data.items) } : undefined }
}

export function asChecklist(v: unknown): ChecklistLike | null {
  if (!isRecord(v) || typeof v.id !== 'string' || typeof v.name !== 'string') return null
  return {
    id: v.id, name: v.name, items: textItems(v.items), repeat: str(v.repeat), repeatDays: v.repeatDays, startDate: str(v.startDate),
    dueTimes: Array.isArray(v.dueTimes) ? v.dueTimes.map(strOrNull).map(x => x ?? null) : undefined,
    assign: str(v.assign), assigneeId: strOrNull(v.assigneeId), assigneeName: strOrNull(v.assigneeName), paused: v.paused === true, createdById: strOrNull(v.createdById), carryFrom: strOrNull(v.carryFrom), endDate: strOrNull(v.endDate),
  }
}

export function asTask(v: unknown): TaskLike | null {
  if (!isRecord(v) || typeof v.id !== 'string' || typeof v.text !== 'string') return null
  return {
    id: v.id, text: v.text, note: str(v.note), date: strOrNull(v.date), dueTime: strOrNull(v.dueTime), endTime: strOrNull(v.endTime), timeMode: strOrNull(v.timeMode), notifyDone: v.notifyDone === true, createdById: strOrNull(v.createdById),
    deadline: strOrNull(v.deadline), progress: strOrNull(v.progress), assign: str(v.assign), assigneeId: strOrNull(v.assigneeId), assigneeName: strOrNull(v.assigneeName), visibility: strOrNull(v.visibility),
  }
}

export function asOwn(v: unknown): OwnLike | null {
  if (!isRecord(v) || typeof v.text !== 'string' || typeof v.day !== 'string' || !frequency(v.repeat)) return null
  return { text: v.text, day: v.day, repeat: v.repeat, end: strOrNull(v.end), locked: Array.isArray(v.completed) && v.completed.length > 0 }
}

export function asDraft(v: unknown): FormDraft | null {
  if (!isRecord(v)) return null
  return {
    kind: asKind(v.kind), name: str(v.name), note: str(v.note), day: str(v.day), time: str(v.time), endTime: str(v.endTime), deadline: str(v.deadline),
    repeat: str(v.repeat), weekdays: Array.isArray(v.weekdays) ? v.weekdays.filter((x): x is number => typeof x === 'number') : undefined,
    monthDays: strs(v.monthDays), times: strs(v.times), who: str(v.who), adminsOnly: v.adminsOnly === true,
    carryOver: v.carryOver === true, timeMode: str(v.timeMode), notifyDone: v.notifyDone === true, items: formItems(v.items), itemsName: str(v.itemsName),
  }
}
