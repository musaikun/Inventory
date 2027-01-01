// 業務と、お気に入り・チェック表のつながり（UX-001・User 2027-01-01）。
// どちらも登録のときに中身を写すだけで元の id を残していないので、お気に入りは名前、チェック表は項目の並びが同じものをつながりとみなす
import { computed } from 'vue'
import { aliveTasks, isAutoTask, isEvent, type Task } from './useTasks.js'
import { checklists, type Checklist } from './useChecklists.js'
import { addTemplate, findFavorite, isFavorite, templates, TEMPLATE_NAME_MAX, type TaskTemplate } from './useTemplates.js'
import { checklistWithSameSteps, sameSteps } from './stepsToChecklist.js'
import { sameAssign } from './taskActions.js'
import { isRecord } from './configShape.js'

const _name = (v: unknown) => String(v ?? '').trim().slice(0, TEMPLATE_NAME_MAX)
const _items = (cl: Checklist) => (Array.isArray(cl.items) ? cl.items.filter(isRecord) : [])
const _taskKind = (t: Task) => (t.progress ? 'progress' : t.date === '' ? 'someday' : 'task')
const _shared = (t: Task) => !t.kind && !isEvent(t) && !isAutoTask(t)

export const favorites = computed(() => templates.value.filter(isFavorite))

export const favOfTask = (t: Task): TaskTemplate | null => (_shared(t) ? findFavorite(t.text, false) : null)
export const favOfRoutine = (cl: Checklist): TaskTemplate | null => findFavorite(cl.name, true)
export const sheetOf = (items: readonly unknown[] | null | undefined): TaskTemplate | null => checklistWithSameSteps(items)

export const addTaskFav = (t: Task) => addTemplate(_taskKind(t), t.text, { dueTime: t.dueTime || undefined, note: t.note || undefined, items: t.steps?.length ? t.steps.map(s => ({ id: s.id, text: s.text })) : undefined, assign: sameAssign(t) })
export function addRoutineFav(cl: Checklist) {
  const assign = cl.assign === 'person' ? { mode: 'person', id: cl.assigneeId, name: cl.assigneeName || '' } : { mode: 'anyone' }
  return addTemplate(_items(cl).length ? 'checklist' : 'routine', cl.name, { items: _items(cl).map(x => ({ ...x, text: String(x.text ?? '') })), repeat: cl.repeat, repeatDays: cl.repeatDays ?? null, dueTimes: cl.dueTimes ?? [], assign })
}

export interface WorkRow { type: 'task' | 'routine', id: string, name: string, task?: Task, cl?: Checklist }
/** このお気に入り・チェック表と同じ中身の、今ある業務 */
export function worksOf(t: TaskTemplate): WorkRow[] {
  const fav = isFavorite(t), routine = t.kind === 'routine' || t.kind === 'checklist'
  const hitTask = (x: Task) => (fav ? !routine && _name(x.text) === t.name : sameSteps(x.steps, t.data?.items))
  const hitList = (c: Checklist) => (fav ? routine && _name(c.name) === t.name : sameSteps(_items(c), t.data?.items))
  return [
    ...checklists.value.filter(hitList).map((c): WorkRow => ({ type: 'routine', id: c.id, name: String(c.name ?? ''), cl: c })),
    ...aliveTasks.value.filter(x => _shared(x) && !x.doneAt && hitTask(x)).map((x): WorkRow => ({ type: 'task', id: x.id, name: x.text, task: x })),
  ]
}
