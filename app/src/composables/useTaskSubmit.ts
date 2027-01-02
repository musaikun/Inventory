// 業務の登録・保存。画面は TaskAddSheet.vue、中身は taskFormState.ts
import { ref, computed, type ComputedRef } from 'vue'
import { frequency } from '../../../shared/monthRules.js'
import { askConfirm } from './askConfirm.js'
import { addTask, findSameTask, editTask, setTaskNote, setTaskAssign, updateProgress, canEditTask, taskArrived, type Task } from './useTasks.js'
import { saveChecklist, saveChecklistOnce, saveChecklistFrom, CL_NAME_MAX } from './useChecklists.js'
import { taskOptions, routineOptions, routineEnd, groupDetails, ownDetails, ownMore, workPeriods } from './taskFeatures.js'
import { uploadTaskFiles, type FileOwner } from './taskUploads.js'
import { isAdmin, staffNames } from './useAuth.js'
import { isMeId } from './useDeviceId.js'
import { isRecord } from './configShape'
import { whoOfTask, type TaskForm, type ChecklistLike, type TaskLike, type OwnLike } from './taskFormState'
import type { OwnDetails, RegistrationTargets } from './registrationTargets.js'

/** 親への知らせ。kind は入った場所（today・plan・progress・someday・repeat・event・own・group） */
export interface Added { kind: string; name: string; edited?: boolean }

interface Options {
  f: TaskForm
  today: string
  whoName: ComputedRef<string>
  /** 登録できない理由があるか（画面が文を出す） */
  blocked: ComputedRef<boolean>
  repeatDays: ComputedRef<string | null>
  ruleText: ComputedRef<string>
  targets: () => RegistrationTargets
  editOf: ChecklistLike | null
  editEvent: TaskLike | null
  editTaskOf: TaskLike | null
  editOwn: OwnLike | null
  planId?: string   // 関係する予定（UX-001）
  added: (a: Added) => void
  close: () => void
}

interface Sent { id: string, kind: string, of: FileOwner }   // id が '' なら、登録はできたがどれか分からない
const msgOf = (e: unknown, fallback: string): string => (isRecord(e) && typeof e.message === 'string' && e.message) || fallback

/** 状態と、使う他の composable */
function _taskSubmitSetup(o: Options) {
  const { f } = o
  const err = ref(''), busy = ref(false)
  const saved = ref<Sent | null>(null)   // 登録は済み、添付だけ残っている業務
  const canSubmit = computed(() => !!f.name.value.trim() && !o.blocked.value && !busy.value && (!o.editTaskOf || canEditTask(o.editTaskOf)) && (!o.editEvent || canEditTask(o.editEvent)))
  const rule0 = `${f.repeat.value}|${o.repeatDays.value}|${f.day.value}|${f.carryOver.value}`   // 開いたときの繰り返し
  const endOf = () => (f.time.value && f.endTime.value > f.time.value ? f.endTime.value : null)
  /** 時刻の意味・完了の通知（対応する Worker のときだけ送る） */
  const options = () => ({ ...(taskOptions.value ? { timeMode: f.timeMode.value || null, notifyDone: f.notifyDone.value } : {}), ...(o.planId ? { planId: o.planId } : {}) })
  return { o, f, err, busy, saved, canSubmit, rule0, end0: f.deadline.value, endOf, options }
}
type TaskSubmitAx = ReturnType<typeof _taskSubmitSetup>

function assignTask(ax: TaskSubmitAx) {
  const v = ax.f.who.value
  return v.startsWith('p:') ? { mode: 'person', id: v.slice(2), name: ax.o.whoName.value } : { mode: v || 'anyone' }
}

function assignChecklist(ax: TaskSubmitAx) {
  const v = ax.f.who.value
  return v.startsWith('p:') ? { assign: 'person', assigneeId: v.slice(2), assigneeName: ax.o.whoName.value } : { assign: 'anyone', assigneeId: null, assigneeName: null }
}

/** 登録した業務に添付を送る。残ったら画面を閉じず、送れなかった分だけ送り直せるようにする（業務は二重に作らない） */
async function sendFiles(ax: TaskSubmitAx, at: Sent): Promise<boolean> {
  const files = ax.f.files
  if (!files.value.length) return true
  ax.saved.value = at
  if (!at.id) { ax.err.value = '業務は登録しました。添付は、登録した業務を開いて足してください'; return false }
  if (at.of || await taskArrived(at.id)) files.value = await uploadTaskFiles(at.id, files.value, at.of)
  if (!files.value.length) return true
  ax.err.value = `業務は登録しました。添付${files.value.length}件を送れませんでした。通信を確認して送り直してください`
  return false
}

async function resend(ax: TaskSubmitAx, at: Sent): Promise<void> {
  if (!at.id) return ax.o.close()
  ax.busy.value = true; ax.err.value = ''
  try {
    if (!await sendFiles(ax, at)) return
    ax.o.added({ kind: at.kind, name: ax.f.name.value.trim() })
    ax.o.close()
  } finally { ax.busy.value = false }
}

async function submit(ax: TaskSubmitAx): Promise<void> {
  if (ax.busy.value) return
  if (ax.saved.value) return resend(ax, ax.saved.value)
  const text = ax.f.name.value.trim()
  if (!ax.canSubmit.value) { if (!text) ax.err.value = '名前を入れてください'; return }
  ax.err.value = ''
  ax.busy.value = true
  try {
    const done = await _submitKind(ax, text)
    if (!done) return
    ax.o.added({ kind: placeOf(ax), name: text, edited: done.edited })
    ax.o.close()
  } catch (e) {
    ax.err.value = msgOf(e, '保存できませんでした')
  } finally {
    ax.busy.value = false
  }
}

/** 入る場所 */
function placeOf(ax: TaskSubmitAx): string {
  const { kind, day, deadline, who } = ax.f, mine = staffNames.value.length < 2 || (who.value.startsWith('p:') && isMeId(who.value.slice(2)))
  if (kind.value === 'task' && day.value === ax.o.today && deadline.value > day.value && mine) return 'progress'   // 何日も続く自分の業務は、今日の一番上の「進行中」
  return kind.value !== 'task' ? kind.value : !day.value ? 'someday' : day.value === ax.o.today ? 'today' : 'plan'
}

/** 種類ごとに保存する。null は、登録できたが添付が残った・同じ業務があってやめた（閉じない） */
async function _submitKind(ax: TaskSubmitAx, text: string): Promise<{ edited: boolean } | null> {
  const { kind } = ax.f
  if (ax.o.editTaskOf) { saveTaskEdit(ax, ax.o.editTaskOf, text); return { edited: true } }
  if (kind.value === 'event') return _submitEvent(ax, text)
  if (kind.value === 'own' || kind.value === 'group') return _submitTarget(ax, text)
  if (ax.o.editOf || kind.value === 'repeat') return _submitChecklist(ax, text)
  return _submitTask(ax, text)
}

/** 自分のみ・複数人の時刻・メモ・サブタスク（対応する Worker のときだけ送る） */
function _details({ f, endOf }: TaskSubmitAx, own: boolean): OwnDetails {
  if (!(own ? ownDetails.value : groupDetails.value)) return {}
  return { time: f.time.value || null, note: f.note.value.trim() || null, steps: f.items.value.map(({ id, text }) => ({ id, text })),
    ...(own && !ownMore.value ? {} : { endTime: endOf() }) }
}

/** 自分のみ・複数人（保存するのは、それぞれの一覧を持つ画面） */
async function _submitTarget(ax: TaskSubmitAx, text: string): Promise<{ edited: boolean } | null> {
  const own = ax.f.kind.value === 'own', to = ax.o.targets(), was = ax.o.editOwn
  const repeat = was?.locked ? was.repeat : ax.o.ruleText.value, day = was?.locked ? was.day : ax.f.day.value
  if (!frequency(repeat)) throw new Error('繰り返しの日を選んでください')
  const item = { text, day, repeat, ...(workPeriods.value ? { end: ax.f.deadline.value || null } : {}) }
  const more = _details(ax, own)
  const ok = own ? await to.personal?.({ ...item, ...more }) : await to.group?.({ ...item, ...more, ids: ax.f.ids.value })
  if (!ok) throw new Error('保存できませんでした。通信と内容を確認してください')
  if (!was && !await sendFiles(ax, { id: typeof ok === 'string' ? ok : '', kind: ax.f.kind.value, of: own ? 'personal' : 'group' })) return null
  return { edited: !!was }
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
  } else if (!addTask(fields.date, text, null, fields.dueTime, { note: ax.f.note.value, endTime: fields.endTime, category: fields.category, deadline: until })) throw new Error('追加できませんでした')
  return { edited: !!ev }
}

/** 繰り返し方と時刻（1回きりのチェック表は、繰り返さない） */
function _rule({ f, o }: TaskSubmitAx) {
  if (f.kind.value !== 'repeat') return { repeat: 'none', repeatDays: null, dueTimes: f.time.value ? [f.time.value] : [] }
  return {
    repeat: f.repeat.value, repeatDays: o.repeatDays.value, dueTimes: f.times.value,
    ...(routineOptions.value ? { carryOver: f.carryOver.value } : {}), ...(routineEnd.value ? { endDate: f.deadline.value } : {}),
  }
}

/** チェック表・定期（作る・直す・1日だけ・この日から） */
async function _submitChecklist(ax: TaskSubmitAx, text: string): Promise<{ edited: boolean } | null> {
  const editOf = ax.o.editOf
  if (editOf && (ax.f.onlyDate.value || ax.f.fromDate.value) && ax.f.deadline.value !== ax.end0) throw new Error('終わる日を変えるときは、「これから全部」を選んでください')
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
  const cl = await saveChecklist({
    ...(editOf ? { id: editOf.id } : {}),
    name: text.slice(0, CL_NAME_MAX), items: ax.f.items.value,
    startDate: ax.f.day.value || undefined,   // 繰り返しも選んだ日付から（今日以前なら今日から）
    ..._rule(ax), ...assignChecklist(ax),
  })
  if (!editOf && !await sendFiles(ax, { id: cl.id, kind: placeOf(ax), of: 'routine' })) return null
  return { edited: !!editOf }
}

/** 同じ日に同じ文面のまだのやることがあれば訊く（2人が同時に同じものを足すのを防ぐ・SYNC-1・sync-spec.md）。やめたら false */
async function _okIfSame(text: string, day: string): Promise<boolean> {
  const same = findSameTask(day, text)
  if (!same) return true
  return askConfirm({ title: `「${text}」はもうあります`, body: same.createdBy ? `${same.createdBy}さんが追加しています。` : '', ok: 'それでも追加' })
}

/** やること（いつか・進行中・日付つき） */
async function _submitTask(ax: TaskSubmitAx, text: string): Promise<{ edited: boolean } | null> {
  const { f } = ax, progress = f.kind.value === 'progress'
  const day = f.day.value || (progress ? ax.o.today : '')
  if (!await _okIfSame(text, day)) return null
  const made: Task | null = addTask(day, text, assignTask(ax), progress ? null : f.time.value || null, {
    visibility: f.adminsOnly.value ? 'admins' : null, note: f.note.value, endTime: progress ? null : ax.endOf(),
    ...(f.items.value.length ? { steps: f.items.value.map(x => ({ text: x.text })) } : {}),
    ...(progress ? { progress: 'doing' } : {}), deadline: f.deadline.value || null, ...ax.options(),
  })
  if (!made) throw new Error('追加できませんでした')
  if (!await sendFiles(ax, { id: made.id, kind: placeOf(ax), of: '' })) return null
  return { edited: false }
}

// 登録したやることを直す: 文・日付・時刻・担当・メモ・期限（見せる人・完了の通知は詳細の「設定」）
function saveTaskEdit(ax: TaskSubmitAx, x: TaskLike, text: string): void {
  const { f } = ax, progress = f.kind.value === 'progress'
  const d = f.day.value || (progress ? ax.o.today : '')
  const ok = editTask(x.id, { text, date: d, dueTime: d ? (f.time.value || null) : null, endTime: d ? ax.endOf() : null, ...ax.options(), ...(isAdmin.value ? { visibility: f.adminsOnly.value ? 'admins' : null } : {}) })
  if (!ok) throw new Error('直せませんでした')
  if (f.who.value !== whoOfTask(x)) setTaskAssign(x.id, assignTask(ax))
  if ((x.note || '') !== f.note.value.trim()) setTaskNote(x.id, f.note.value)
  if ((x.deadline || '') !== f.deadline.value || (progress && !x.progress)) updateProgress(x.id, { deadline: f.deadline.value || null, ...(progress && !x.progress ? { progress: 'doing' } : {}) })
}

export function useTaskSubmit(o: Options) {
  const ax = _taskSubmitSetup(o)
  return { err: ax.err, busy: ax.busy, saved: ax.saved, canSubmit: ax.canSubmit, submit: () => submit(ax) }
}
