// 業務を追加の「追加・保存」と、直すときの消す・お休み。画面は TaskAddSheet.vue（REF-001 で分けた）
import { ref, computed, type ComputedRef } from 'vue'
import { askConfirm } from './askConfirm.js'
import { addTask, editTask, setTaskNote, setTaskAssign, updateProgress, removeTask, canEditTask, taskArrived, type Task } from './useTasks.js'
import { saveChecklist, saveChecklistOnce, saveChecklistFrom, setChecklistPaused, removeChecklist, CL_NAME_MAX } from './useChecklists.js'
import { taskOptions, routineOptions } from './taskFeatures.js'
import { uploadTaskFiles } from './taskUploads.js'
import { isAdmin } from './useAuth.js'
import { isRecord } from './configShape'
import type { TaskForm, ChecklistLike, TaskLike } from './taskFormState'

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

export function useTaskSubmit(o: Options) {
  const { f } = o
  const err = ref(''), busy = ref(false)
  const saved = ref<Sent | null>(null)   // 登録は済み、添付だけ残っている業務
  // 終わりの時刻が始まり以前なら、黙って捨てずに保存を止める（QuickTime が理由を出す）
  const badEnd = computed(() => f.repeat.value === 'none' && !!f.time.value && !!f.endTime.value && f.endTime.value <= f.time.value)
  const canSubmit = computed(() => !!f.name.value.trim() && !badEnd.value && !busy.value && o.evEditable && (!o.editTaskOf || canEditTask(o.editTaskOf))
    && (f.isEventMode.value || f.repeat.value === 'none' || o.repeatOk.value))
  function assignTask() {
    const v = f.who.value
    if(v==='none'||v==='anyone') return {mode:v}
    return v.startsWith('p:') ? { mode: 'person', id: v.slice(2), name: o.whoName.value } : { mode: o.hasStaff.value ? 'all' : 'anyone' }
  }
  function assignChecklist() {
    const v = f.who.value
    return v.startsWith('p:') ? { assign: 'person', assigneeId: v.slice(2), assigneeName: o.whoName.value } : { assign: 'anyone', assigneeId: null, assigneeName: null }
  }
  const rule0 = `${f.repeat.value}|${o.repeatDays.value}|${f.day.value}|${f.carryOver.value}`   // 開いたときの繰り返し
  const endOf = () => (f.time.value && f.endTime.value > f.time.value ? f.endTime.value : null)

  /** 時刻の意味・完了の通知（対応する Worker のときだけ送る） */
  const options = () => ({ ...(taskOptions.value ? { timeMode: f.timeMode.value || null, notifyDone: f.notifyDone.value } : {}), ...(o.planId ? { planId: o.planId } : {}) })

  /** 登録した業務に添付を送る。残ったら画面を閉じず、送れなかった分だけ送り直せるようにする（業務は二重に作らない） */
  async function sendFiles(at: Sent): Promise<boolean> {
    if (!f.files.value.length) return true
    saved.value = at
    if (at.routine || await taskArrived(at.id)) f.files.value = await uploadTaskFiles(at.id, f.files.value, at.routine ? 'routine' : '')
    if (!f.files.value.length) return true
    err.value = `業務は登録しました。添付${f.files.value.length}件を送れませんでした。通信を確認して送り直してください`
    return false
  }
  async function resend(at: Sent): Promise<void> {
    if (busy.value) return
    busy.value = true; err.value = ''
    try {
      if (!await sendFiles(at)) return
      o.added({ kind: at.kind, name: f.name.value.trim() })
      o.close()
    } finally { busy.value = false }
  }

  async function submit(): Promise<void> {
    if (saved.value) return resend(saved.value)
    if (!canSubmit.value) { if (!f.name.value.trim()) err.value = '名前を入れてください'; return }
    err.value = ''
    const text = f.name.value.trim()
    const k = o.kind.value.k
    const visibility = f.adminsOnly.value ? 'admins' : null
    busy.value = true
    try {
      if (o.editTaskOf) { saveTaskEdit(o.editTaskOf, text); o.added({ kind: k, name: text, edited: true }); o.close(); return }
      if (k === 'event') {
        const fields = { text, date: f.day.value || o.today, dueTime: f.time.value || null, endTime: endOf(), category: 'event' }
        const until = f.deadline.value && f.deadline.value > fields.date ? f.deadline.value : null   // 終わりの日（期間）
        const ev = o.editEvent
        if (ev) {
          if (!editTask(ev.id, fields)) throw new Error('直せませんでした')
          if ((ev.note || '') !== f.note.value.trim()) setTaskNote(ev.id, f.note.value)
          if ((ev.deadline || null) !== until) updateProgress(ev.id, { deadline: until })
        } else if (!addTask(fields.date, text, null, fields.dueTime, { note: f.note.value, endTime: fields.endTime, category: fields.category, deadline: until })) throw new Error('足せませんでした')
        o.added({ kind: k, name: text, edited: !!ev })
        o.close()
        return
      }
      if (o.editOf || k === 'repeat' || ((k === 'today' || k === 'plan') && f.items.value.length)) {
        if (o.editOf && f.onlyDate.value) {
          if (rule0 !== `${f.repeat.value}|${o.repeatDays.value}|${f.day.value}|${f.carryOver.value}`) throw new Error('1日だけの変更では、日付・繰り返し・持ち越しは変えられません')
          await saveChecklistOnce(o.editOf.id, f.onlyDate.value, { name: text.slice(0, CL_NAME_MAX), items: f.items.value, dueTimes: f.times.value, ...assignChecklist() })
          o.added({ kind: k, name: text, edited: true }); o.close()
          return
        }
        if (o.editOf && f.fromDate.value) {
          await saveChecklistFrom(o.editOf.id, f.fromDate.value, { name: text.slice(0, CL_NAME_MAX), items: f.items.value, repeat: f.repeat.value, repeatDays: o.repeatDays.value,
            dueTimes: f.times.value, carryOver: f.carryOver.value, ...assignChecklist() })
          o.added({ kind: k, name: text, edited: true }); o.close()
          return
        }
        const cl = await saveChecklist({
          ...(routineOptions.value && k === 'repeat' ? { carryOver: f.carryOver.value } : {}),
          ...(o.editOf ? { id: o.editOf.id } : {}),
          name: text.slice(0, CL_NAME_MAX), items: f.items.value,
          repeat: k === 'repeat' ? f.repeat.value : 'none',
          repeatDays: k === 'repeat' ? o.repeatDays.value : null,
          startDate: f.day.value || undefined,   // 繰り返しも選んだ日付から（今日以前なら今日から）
          dueTimes: k === 'repeat' ? f.times.value : f.time.value ? [f.time.value] : [],
          ...assignChecklist(),
        })
        if (!o.editOf && !await sendFiles({ id: cl.id, kind: k, routine: true })) return
      } else {
        const steps = f.items.value.map(x => ({ text: x.text }))
        const extra = options()
        const made: Task | null = k === 'someday'
          ? addTask('', text, assignTask(), null, { visibility, note: f.note.value, steps, ...extra })
          : k === 'progress'
            ? addTask(f.day.value || o.today, text, assignTask(), null, { visibility, progress: 'doing', deadline: f.deadline.value || null, note: f.note.value, steps, ...extra })
            : addTask(f.day.value, text, assignTask(), f.time.value || null, { visibility, note: f.note.value, endTime: endOf(), ...extra })
        if (!made) throw new Error('足せませんでした')
        if (!await sendFiles({ id: made.id, kind: k })) return
      }
      o.added({ kind: k, name: text, edited: !!o.editOf })
      o.close()
    } catch (e) {
      err.value = msgOf(e, '保存できませんでした')
    } finally {
      busy.value = false
    }
  }

  // 登録したやることを直す: 文・日付・時刻・担当・見せる人・メモ・期限（期限を付けると進行中・＋で足すときと同じ）
  function saveTaskEdit(x: TaskLike, text: string): void {
    const d = f.isProg.value && !f.day.value ? o.today : f.day.value   // 期限（未定を含む）だけなら今日から（＋と同じ）
    const ok = editTask(x.id, {
      text, date: d, dueTime: d ? (f.time.value || null) : null, endTime: d ? endOf() : null,
      ...options(),
      ...(isAdmin.value ? { visibility: f.adminsOnly.value ? 'admins' : null } : {}),
    })
    if (!ok) throw new Error('直せませんでした')
    const was = x.assign === 'person' ? `p:${x.assigneeId}` : 'all'
    if (f.who.value !== was) setTaskAssign(x.id, assignTask())
    if ((x.note || '') !== f.note.value.trim()) setTaskNote(x.id, f.note.value)
    if ((x.deadline || '') !== f.deadline.value || (f.isProg.value && !x.progress)) {
      updateProgress(x.id, { deadline: f.deadline.value || null, ...(f.isProg.value && !x.progress ? { progress: 'doing' } : {}) })
    }
  }
  // イベントを消す
  async function removeEvent(): Promise<void> {
    const ev = o.editEvent
    if (!ev || !await askConfirm({ title: `「${ev.text}」を削除しますか？`, ok: '削除', danger: true })) return
    if (removeTask(ev.id)) { o.added({ kind: 'event', name: ev.text, removed: true }); o.close() }
  }
  // 定期を直すときだけ: お休み・消す（直す画面にあったもの）
  async function togglePause(): Promise<void> {
    const cl = o.editOf
    if (!cl) return
    busy.value = true; err.value = ''
    try { await setChecklistPaused(cl.id, !cl.paused); o.close() } catch (e) { err.value = msgOf(e, '保存できませんでした') } finally { busy.value = false }
  }
  async function removeEdit(): Promise<void> {
    const cl = o.editOf
    if (!cl || !await askConfirm({ title: `「${cl.name}」を削除しますか？`, body: '記録も見えなくなります。30日のうちは、業務管理の「削除済み」から元に戻せます。使わない時期だけなら「一時停止」にしてください。', ok: '削除', danger: true })) return
    busy.value = true; err.value = ''
    try { await removeChecklist(cl.id); o.close() } catch (e) { err.value = msgOf(e, '削除できませんでした') } finally { busy.value = false }
  }
  return { err, busy, saved, canSubmit, submit, removeEvent, togglePause, removeEdit }
}
