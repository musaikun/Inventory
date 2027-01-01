// 業務を追加の「追加・保存」と、直すときの消す・お休み。画面は TaskAddSheet.vue（REF-001 で分けた）
import { ref, computed, type ComputedRef } from 'vue'
import { askConfirm } from './askConfirm.js'
import { addTask, findSameTask, editTask, setTaskNote, setTaskAssign, updateProgress, removeTask, canEditTask, taskArrived, type Task } from './useTasks.js'
import { saveChecklist, saveChecklistOnce, saveChecklistFrom, setChecklistPaused, removeChecklist, CL_NAME_MAX } from './useChecklists.js'
import { taskOptions, routineOptions } from './taskFeatures.js'
import { uploadTaskFiles } from './taskUploads.js'
import { isAdmin } from './useAuth.js'
import { isRecord } from './configShape'
import { whoOfTask, type TaskForm, type ChecklistLike, type TaskLike } from './taskFormState'

export interface Added { kind: string; name: string; edited?: boolean; removed?: boolean }

interface Options {
  f: TaskForm
  today: string
  kind: ComputedRef<{ k: string; label: string }>
  whoName: ComputedRef<string>
  hasStaff: ComputedRef<boolean>
  repeatOk: ComputedRef<boolean>
  repeatDays: ComputedRef<string | null>
  editOf: ChecklistLike | null
  editEvent: TaskLike | null
  editTaskOf: TaskLike | null
  evEditable: boolean
  planId?: string   // 関係する予定（UX-001）
  added: (a: Added) => void
  close: () => void
}

interface Sent { id: string, kind: string, routine?: boolean }   // routine: 定期・チェック表（届いてから返るので待たない）
const msgOf = (e: unknown, fallback: string): string => (isRecord(e) && typeof e.message === 'string' && e.message) || fallback

/** 状態と、使う他の composable */
function _taskSubmitSetup(o: Options) {
  const { f } = o
  const err = ref(''), busy = ref(false)
  const saved = ref<Sent | null>(null)   // 登録は済み、添付だけ残っている業務
  // 終わりの時刻が始まり以前なら、黙って捨てずに保存を止める（QuickTime が理由を出す）
  const badEnd = computed(() => f.repeat.value === 'none' && !!f.time.value && !!f.endTime.value && f.endTime.value <= f.time.value)
  const canSubmit = computed(() => !!f.name.value.trim() && !badEnd.value && !busy.value && o.evEditable && (!o.editTaskOf || canEditTask(o.editTaskOf))
    && (f.isEventMode.value || f.repeat.value === 'none' || o.repeatOk.value))
  const rule0 = `${f.repeat.value}|${o.repeatDays.value}|${f.day.value}|${f.carryOver.value}`   // 開いたときの繰り返し
  const endOf = () => (f.time.value && f.endTime.value > f.time.value ? f.endTime.value : null)

  /** 時刻の意味・完了の通知（対応する Worker のときだけ送る） */
  const options = () => ({ ...(taskOptions.value ? { timeMode: f.timeMode.value || null, notifyDone: f.notifyDone.value } : {}), ...(o.planId ? { planId: o.planId } : {}) })
  return {
    o, f, err, busy, saved, badEnd, canSubmit, rule0, endOf, options,
  }
}
type TaskSubmitAx = ReturnType<typeof _taskSubmitSetup>

function assignTask(ax: TaskSubmitAx) {
  const v = ax.f.who.value
  if(v==='none'||v==='anyone') return {mode:v}
  return v.startsWith('p:') ? { mode: 'person', id: v.slice(2), name: ax.o.whoName.value } : { mode: ax.o.hasStaff.value ? 'all' : 'anyone' }
}

function assignChecklist(ax: TaskSubmitAx) {
  const v = ax.f.who.value
  return v.startsWith('p:') ? { assign: 'person', assigneeId: v.slice(2), assigneeName: ax.o.whoName.value } : { assign: 'anyone', assigneeId: null, assigneeName: null }
}

/** 登録した業務に添付を送る。残ったら画面を閉じず、送れなかった分だけ送り直せるようにする（業務は二重に作らない） */
async function sendFiles(ax: TaskSubmitAx, at: Sent): Promise<boolean> {
  if (!ax.f.files.value.length) return true
  ax.saved.value = at
  if (at.routine || await taskArrived(at.id)) ax.f.files.value = await uploadTaskFiles(at.id, ax.f.files.value, at.routine ? 'routine' : '')
  if (!ax.f.files.value.length) return true
  ax.err.value = `業務は登録しました。添付${ax.f.files.value.length}件を送れませんでした。通信を確認して送り直してください`
  return false
}

async function resend(ax: TaskSubmitAx, at: Sent): Promise<void> {
  if (ax.busy.value) return
  ax.busy.value = true; ax.err.value = ''
  try {
    if (!await sendFiles(ax, at)) return
    ax.o.added({ kind: at.kind, name: ax.f.name.value.trim() })
    ax.o.close()
  } finally { ax.busy.value = false }
}

async function submit(ax: TaskSubmitAx): Promise<void> {
  if (ax.saved.value) return resend(ax, ax.saved.value)
  if (!ax.canSubmit.value) { if (!ax.f.name.value.trim()) ax.err.value = '名前を入れてください'; return }
  ax.err.value = ''
  const text = ax.f.name.value.trim()
  const k = ax.o.kind.value.k
  ax.busy.value = true
  try {
    const done = await _submitKind(ax, text, k)
    if (!done) return
    ax.o.added({ kind: k, name: text, edited: done.edited })
    ax.o.close()
  } catch (e) {
    ax.err.value = msgOf(e, '保存できませんでした')
  } finally {
    ax.busy.value = false
  }
}

/** 種類ごとに保存する。null は保存できたが写真を送れなかった（閉じない） */
async function _submitKind(ax: TaskSubmitAx, text: string, k: string): Promise<{ edited: boolean } | null> {
  if (ax.o.editTaskOf) { saveTaskEdit(ax, ax.o.editTaskOf, text); return { edited: true } }
  if (k === 'event') return _submitEvent(ax, text)
  if (ax.o.editOf || k === 'repeat' || ((k === 'today' || k === 'plan') && ax.f.items.value.length)) return _submitChecklist(ax, text, k)
  return _submitTask(ax, text, k)
}

/** イベント（作る・直す） */
function _submitEvent(ax: TaskSubmitAx, text: string): { edited: boolean } {
  const fields = { text, date: ax.f.day.value || ax.o.today, dueTime: ax.f.time.value || null, endTime: ax.endOf(), category: 'event' }
  const until = ax.f.deadline.value && ax.f.deadline.value > fields.date ? ax.f.deadline.value : null   // 終わりの日（期間）
  const ev = ax.o.editEvent
  if (ev) {
    if (!editTask(ev.id, fields)) throw new Error('直せませんでした')
    if ((ev.note || '') !== ax.f.note.value.trim()) setTaskNote(ev.id, ax.f.note.value)
    if ((ev.deadline || null) !== until) updateProgress(ev.id, { deadline: until })
  } else if (!addTask(fields.date, text, null, fields.dueTime, { note: ax.f.note.value, endTime: fields.endTime, category: fields.category, deadline: until })) throw new Error('足せませんでした')
  return { edited: !!ev }
}

/** チェック表・定期（作る・直す・1日だけ・この日から） */
async function _submitChecklist(ax: TaskSubmitAx, text: string, k: string): Promise<{ edited: boolean } | null> {
  const editOf = ax.o.editOf
  if (editOf && ax.f.onlyDate.value) {
    if (ax.rule0 !== `${ax.f.repeat.value}|${ax.o.repeatDays.value}|${ax.f.day.value}|${ax.f.carryOver.value}`) throw new Error('1日だけの変更では、日付・繰り返し・持ち越しは変えられません')
    await saveChecklistOnce(editOf.id, ax.f.onlyDate.value, { name: text.slice(0, CL_NAME_MAX), items: ax.f.items.value, dueTimes: ax.f.times.value, ...assignChecklist(ax) })
    return { edited: true }
  }
  if (editOf && ax.f.fromDate.value) {
    await saveChecklistFrom(editOf.id, ax.f.fromDate.value, { name: text.slice(0, CL_NAME_MAX), items: ax.f.items.value, repeat: ax.f.repeat.value, repeatDays: ax.o.repeatDays.value,
      dueTimes: ax.f.times.value, carryOver: ax.f.carryOver.value, ...assignChecklist(ax) })
    return { edited: true }
  }
  const repeat = k === 'repeat'
  const cl = await saveChecklist({
    ...(routineOptions.value && repeat ? { carryOver: ax.f.carryOver.value } : {}),
    ...(editOf ? { id: editOf.id } : {}),
    name: text.slice(0, CL_NAME_MAX), items: ax.f.items.value,
    repeat: repeat ? ax.f.repeat.value : 'none',
    repeatDays: repeat ? ax.o.repeatDays.value : null,
    startDate: ax.f.day.value || undefined,   // 繰り返しも選んだ日付から（今日以前なら今日から）
    dueTimes: repeat ? ax.f.times.value : ax.f.time.value ? [ax.f.time.value] : [],
    ...assignChecklist(ax),
  })
  if (!editOf && !await sendFiles(ax, { id: cl.id, kind: k, routine: true })) return null
  return { edited: !!editOf }
}

/** やること（いつか・進行中・日付つき） */
/** 同じ日に同じ文面のまだのやることがあれば訊く（2人が同時に同じものを足すのを防ぐ・SYNC-1・sync-spec.md）。やめたら false */
async function _okIfSame(ax: TaskSubmitAx, text: string, k: string): Promise<boolean> {
  const same = findSameTask(k === 'someday' ? '' : k === 'progress' ? (ax.f.day.value || ax.o.today) : ax.f.day.value, text)
  if (!same) return true
  return askConfirm({ title: `「${text}」はもうあります`, body: same.createdBy ? `${same.createdBy}さんが足しています。` : '', ok: 'それでも足す', cancel: 'やめる' })
}

async function _submitTask(ax: TaskSubmitAx, text: string, k: string): Promise<{ edited: boolean } | null> {
  if (!await _okIfSame(ax, text, k)) return null
  const visibility = ax.f.adminsOnly.value ? 'admins' : null
  const steps = ax.f.items.value.map(x => ({ text: x.text }))
  const extra = ax.options()
  const made: Task | null = k === 'someday'
    ? addTask('', text, assignTask(ax), null, { visibility, note: ax.f.note.value, steps, ...extra })
    : k === 'progress'
      ? addTask(ax.f.day.value || ax.o.today, text, assignTask(ax), null, { visibility, progress: 'doing', deadline: ax.f.deadline.value || null, note: ax.f.note.value, steps, ...extra })
      : addTask(ax.f.day.value, text, assignTask(ax), ax.f.time.value || null, { visibility, note: ax.f.note.value, endTime: ax.endOf(), ...extra })
  if (!made) throw new Error('足せませんでした')
  if (!await sendFiles(ax, { id: made.id, kind: k })) return null
  return { edited: !!ax.o.editOf }
}

// 登録したやることを直す: 文・日付・時刻・担当・見せる人・メモ・期限（期限を付けると進行中・＋で足すときと同じ）
function saveTaskEdit(ax: TaskSubmitAx, x: TaskLike, text: string): void {
  const d = ax.f.isProg.value && !ax.f.day.value ? ax.o.today : ax.f.day.value   // 期限（未定を含む）だけなら今日から（＋と同じ）
  const ok = editTask(x.id, {
    text, date: d, dueTime: d ? (ax.f.time.value || null) : null, endTime: d ? ax.endOf() : null,
    ...ax.options(),
    ...(isAdmin.value ? { visibility: ax.f.adminsOnly.value ? 'admins' : null } : {}),
  })
  if (!ok) throw new Error('直せませんでした')
  if (ax.f.who.value !== whoOfTask(x)) setTaskAssign(x.id, assignTask(ax))
  if ((x.note || '') !== ax.f.note.value.trim()) setTaskNote(x.id, ax.f.note.value)
  if ((x.deadline || '') !== ax.f.deadline.value || (ax.f.isProg.value && !x.progress)) {
    updateProgress(x.id, { deadline: ax.f.deadline.value || null, ...(ax.f.isProg.value && !x.progress ? { progress: 'doing' } : {}) })
  }
}

// イベントを消す
async function removeEvent(ax: TaskSubmitAx): Promise<void> {
  const ev = ax.o.editEvent
  if (!ev || !await askConfirm({ title: `「${ev.text}」を削除しますか？`, ok: '削除', danger: true })) return
  if (removeTask(ev.id)) { ax.o.added({ kind: 'event', name: ev.text, removed: true }); ax.o.close() }
}

// 定期を直すときだけ: お休み・消す（直す画面にあったもの）
async function togglePause(ax: TaskSubmitAx): Promise<void> {
  const cl = ax.o.editOf
  if (!cl) return
  ax.busy.value = true; ax.err.value = ''
  try { await setChecklistPaused(cl.id, !cl.paused); ax.o.close() } catch (e) { ax.err.value = msgOf(e, '保存できませんでした') } finally { ax.busy.value = false }
}

async function removeEdit(ax: TaskSubmitAx): Promise<void> {
  const cl = ax.o.editOf
  if (!cl || !await askConfirm({ title: `「${cl.name}」を削除しますか？`, body: '記録も見えなくなります。30日のうちは、業務管理の「削除済み」から元に戻せます。使わない時期だけなら「一時停止」にしてください。', ok: '削除', danger: true })) return
  ax.busy.value = true; ax.err.value = ''
  try { await removeChecklist(cl.id); ax.o.close() } catch (e) { ax.err.value = msgOf(e, '削除できませんでした') } finally { ax.busy.value = false }
}

export function useTaskSubmit(...args: Parameters<typeof _taskSubmitSetup>) {
  const ax = _taskSubmitSetup(...args)
  const bind = <A extends unknown[], R>(f: (ax: TaskSubmitAx, ...a: A) => R) => (...a: A): R => f(ax, ...a)
  return {
    err: ax.err, busy: ax.busy, saved: ax.saved, canSubmit: ax.canSubmit, submit: bind(submit), removeEvent: bind(removeEvent),
    togglePause: bind(togglePause), removeEdit: bind(removeEdit),
  }
}
