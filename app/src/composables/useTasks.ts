// カレンダーの「やること」（店で共有するTODO・User決定 2026-10-04）。
//
// - いつか（2026-10-13）: date = ''（日付を決めていない）。日誌のリストの下にだけ出し、月・1日・期限切れ・バッジには数えない
// - 1件 = { id, date(YYYY-MM-DD か ''), text, createdBy, createdById, createdAt, doneAt, doneBy, deletedAt, updatedAt,
//          assign, assigneeId, assigneeName, doneList, dueTime }
// - 時刻（dueTime 'HH:MM'・TODO 本格化 A）: その日の中は時刻の順、時刻なしは後ろ
// - 期限切れ: 日付が過ぎても終わっていないもの。今日の一覧の上に残す（繰り返し（B）は持ち越さない予定）
// - 担当（段 2-4）: assign = 'anyone'（誰でも・誰か1人が完了）/ 'all'（全員・一人ひとりが印）/ 'person'（特定の人）/ 'none'（未定）
//   「全員」の印は端末どうしで上書きし合わないよう、サーバーの /mark で合流させる。完了（doneAt）はサーバーが決める
// - 端末に置いて（localStorage）すぐ出し、サーバーへは保存の列（useStore の _save）で送る。
//   他の端末の変更は loadTasksFromD1 で取り込み、同じ1件は updatedAt の新しい方を残す
// - 消すときも行は残し deletedAt を立てる（他の端末へ「消した」を届けるため）
// - 「誰が」はスタッフなら本人の名前、オーナーなら端末名（段 2-2）。自分のものかは ID（createdById＝スタッフ ID か端末 ID）で見る
// - 新着: 他の端末が追加した、まだ確認していないもの。確認した時刻は端末ごとに覚える
// - 進行中（2026-10-23・migration 0031）: progress = 'doing' | 'waiting'。日付は作った日（済むまで毎日出す・期限切れにしない。「次に見る日」は 2026-10-28 にやめた）。
//   waitNote（何を待つか）・deadline（本当の期限）・steps（小さな手順）・lastNote（最後の経過）。経過は別の表で足していくだけ
import { notePull } from './pullState.js'
import { serverNow, serverIso } from '../utils/clock.js'
import { reactive, ref, computed } from 'vue'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { localDateKey } from '../utils/localDate.js'
import { deviceName, actorId, isMeId } from './useDeviceId.js'
import { isAdmin, can, currentStaff } from './useAuth.js'
import { timeModeOf } from '../../../shared/taskTime.js'
import { routineEnd } from './taskFeatures.js'
import * as R from '../../../shared/taskRights.js'
import { playDone } from './useDoneFx.js'
import { loadTasksFromD1, saveTaskToD1, markTaskInD1, loadTaskNotesFromD1, addTaskNoteToD1, setTaskResultHook } from './useStore.js'
import { ownPushEndpoint } from './usePush.js'
import { AUTO_BY, canReopenAuto } from './autoTaskState.js'
import { TASK_TEXT_MAX, TASK_NOTE_MAX, EVENT_CATEGORIES, isEvent, TASK_CATEGORIES, TASK_ASSIGNS, PROGRESS, DATE_RE as _DATE_RE, dateOk as _dateOk,
  TIME_RE, timeOrNull as _time, byTime as _byTime, assignFields as _assignFields, cleanSteps as _cleanSteps, newStepId, idleDays,
  buildTask, SERVER_KEYS as _SERVER_KEYS, type BuildOpts } from '../services/taskFields'
import { isRecord } from './configShape.js'
import { markSent, markSettled, isPending, keepsLocal, changedSince, pullStart } from './taskPending'
import { type Task, type TaskNote, isTask as _isTask, isNote as _isNote, taskLike as _like, LIVE_KEYS } from './taskShape'

// 1件の形と整え方（文面・担当・時刻・手順・進行中など）は services/taskFields.ts
export type { Task, TaskNote }
export { TASK_TEXT_MAX, TASK_NOTE_MAX, EVENT_CATEGORIES, isEvent, TASK_CATEGORIES, TASK_ASSIGNS, PROGRESS, TIME_RE, newStepId, idleDays }

const _data = reactive<{ list: Task[] }>({ list: [] })
const _seenAt = ref('')
// 開いて確かめた業務（「新」の既読・端末ごと・User 2026-12-06）
const _seenIds = ref(new Set<unknown>())

function _load(): void {
  try {
    const parsed: unknown = JSON.parse(localStorage.getItem(STORAGE_KEYS.tasks) || '[]')
    if (Array.isArray(parsed)) _data.list = parsed.filter(_isTask)
  } catch { /* 壊れていたら空から */ }
  try { _seenAt.value = localStorage.getItem(STORAGE_KEYS.tasksSeen) || '' } catch { _seenAt.value = '' }
  // はじめて開いた端末は、今までのものを「新」にしない（ここから後に足されたものだけ）
  if (!_seenAt.value) { _seenAt.value = new Date().toISOString(); try { localStorage.setItem(STORAGE_KEYS.tasksSeen, _seenAt.value) } catch { /* 端末に保存できない・読めないときは諦める */ } }
  try { const a: unknown = JSON.parse(localStorage.getItem(STORAGE_KEYS.tasksSeenIds) || '[]'); _seenIds.value = new Set<unknown>(Array.isArray(a) ? a : []) } catch { _seenIds.value = new Set() }
}
function _persist(): void {
  try { localStorage.setItem(STORAGE_KEYS.tasks, JSON.stringify(_data.list)) } catch { /* 保存できなくても今の画面には出る */ }
}
_load()

/** アカウント切替時のローカル全消去 */
export function resetLocalData(): void {
  _data.list = []
  _seenAt.value = ''
  try { localStorage.removeItem(STORAGE_KEYS.tasks); localStorage.removeItem(STORAGE_KEYS.tasksSeen) } catch { /* 端末に保存できない・読めないときは諦める */ }
}

function _uid(): string { return 't_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8) }
const _now = () => serverIso()
const _alive = (t: Task) => !t.deletedAt
const _todo = (t: Task) => _alive(t) && !isEvent(t)
async function _send(task: Task | Record<string, unknown>): Promise<boolean> {
  const pushEndpoint = await ownPushEndpoint()
  return saveTaskToD1(pushEndpoint ? { ...task, pushEndpoint } : task)
}

/** その日のやること（時刻の順、時刻なしは追加した順で後ろ） */
export function tasksOn(date: string): Task[] {
  return _data.list.filter(t => t.date === date && _todo(t)).sort(_byTime)
}
/** その日にかかるイベント（期間のあるものは 始まりの日〜終わりの日（deadline）のどの日にも。時刻の順） */
export function eventsOn(date: string): Task[] {
  return _data.list.filter(t => _alive(t) && isEvent(t) && t.date && t.date <= date && date <= (t.deadline && t.deadline > t.date ? t.deadline : t.date)).sort(_byTime)
}
/** イベントすべて（月のカレンダーの線） */
export const aliveEvents = computed(() => _data.list.filter(t => _alive(t) && isEvent(t) && t.date))

/**
 * 期限切れ: today より前の日付で、まだ終わっていないもの（古い日から）。進行中は済むまで毎日出すので入れない。
 * 期限つき（deadline・連絡のタスク化 2026-10-26）は期限を過ぎてから
 */
export function overdueTasks(today: string = localDateKey()): Task[] {
  return _data.list
    .filter(t => _todo(t) && !t.doneAt && t.date && t.date < today && !t.progress && (!t.deadline || t.deadline < today))
    .sort((a, b) => a.date.localeCompare(b.date) || _byTime(a, b))
}
/** 期限つきで、前の日に作ってまだ期限の来ていないもの（今日の「終日」に「期限 m/d」で出す） */
export function carriedTasks(today: string = localDateKey()): Task[] {
  return _data.list
    .filter(t => _todo(t) && !t.doneAt && t.date && t.date < today && !t.progress && t.deadline && t.deadline >= today)
    .sort((a, b) => (a.deadline || '').localeCompare(b.deadline || '') || _byTime(a, b))
}

/** 消していないやることすべて（やること画面の「これから」「完了」で日ごとにまとめる） */
export const aliveTasks = computed(() => _data.list.filter(_alive))
/** 1件（消したものも）。変更の記録から戻すときに使う */
export function taskById(id: unknown): Task | null { return _data.list.find(t => t.id === id) ?? null }
/** いつか（日付なし）の、まだ終わっていないもの（追加した順） */
export const somedayTasks = computed(() => _data.list
  .filter(t => _todo(t) && t.date === '' && !t.doneAt)
  .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || '')))

/** 日付 → まだ終わっていないやることの数。カレンダーの印に使う */
export const openTaskCounts = computed(() => {
  const m = new Map<string, number>()
  for (const t of _data.list) if (_todo(t) && !t.doneAt && t.date) m.set(t.date, (m.get(t.date) || 0) + 1)
  return m
})
/** 日付 → { total: その日のやることの数, open: まだ終わっていない数 }。月のマスの件数と状態に使う（2026-10-14） */
export const taskDayStats = computed(() => {
  const m = new Map<string, { total: number, open: number }>()
  for (const t of _data.list) {
    if (!_todo(t) || !t.date) continue
    const s = m.get(t.date) ?? { total: 0, open: 0 }
    m.set(t.date, s)
    s.total++
    if (!t.doneAt) s.open++
  }
  return m
})

/** 同じ日に同じ文面の、まだ済んでいないもの（2人が同じものを足すのを防ぐ・SYNC-1） @param {string} date @param {string} text @returns {{ id: string, text: string, createdBy?: string } | null} */
export function findSameTask(date: string, text: unknown): Task | null {
  const n = String(text ?? '').trim()
  if (!n) return null
  return _data.list.find(t => _todo(t) && !t.doneAt && t.date === date && String(t.text).trim() === n) || null
}
/** @param {string} date @param {string} text @param {{ mode: string, id?: string, name?: string } | null} [assign] 担当（省略は「誰でも」） @param {string | null} [dueTime]
 * @param {{ visibility?: string | null, progress?: string | null, deadline?: string | null, note?: string | null, endTime?: string | null, category?: string | null, steps?: { text: string }[] | null }} [opts] visibility の 'admins' ＝ 管理者だけに見せる（管理者だけが付けられる・2026-10-15） */
export function addTask(date: unknown, text: unknown, assign: unknown = null, dueTime: unknown = null, opts: BuildOpts = {}): Task | null {
  const t = _build(date, text, assign, dueTime, opts)
  if (!t) return null
  _data.list.push(t)
  _persist()
  markSent(t.id)
  _firstSave.set(t.id, _send(t).then(ok => { if (!ok) _firstSave.delete(t.id); return ok }))
  return t
}
/** 登録がサーバーに届くまで待つ（添付は届いてから送る）。届かなければ false */
const _firstSave = new Map<string, Promise<boolean>>()
export async function taskArrived(id: string): Promise<boolean> { return (await _firstSave.get(id)?.catch(() => false)) ?? !isPending(id) }
function _build(date: unknown, text: unknown, assign: unknown, dueTime: unknown, opts: BuildOpts = {}): Task | null {
  const t = buildTask({ date, text, assign, dueTime }, opts, { by: deviceName.value || '', byId: actorId(), admin: isAdmin.value, at: _now(), id: _uid() })
  return _isTask(t) ? t : null
}

// ── アプリが自動で作るやること（はじめにやること・導線に入っていない品目・User決定 2026-11-29）──
// 中身は人のやることと同じ（管理者だけに見せる）。人は済みにするだけ（直す・消すは不可・D-070）。id が 'auto_' で始まり、作った人は AUTO_BY。
// 決め方は services/autoTasks.ts（前に消した行は無いものとして、別の id で出し直す）
export { AUTO_BY }
export const isAutoTask = (t: unknown): boolean => isRecord(t) && typeof t.id === 'string' && t.id.startsWith('auto_')
export function autoTasksOf(prefix: string): Task[] { return _data.list.filter(t => t.id.startsWith(prefix)) }
export function addAutoTask(id: string, date: string, text: string, note = ''): Task | null {
  if (!id.startsWith('auto_') || _data.list.some(x => x.id === id) || !isAdmin.value) return null
  const t = _build(date, text, null, null, { visibility: 'admins', note })
  if (!t) return null
  Object.assign(t, { id, createdBy: AUTO_BY })
  _data.list.push(t)
  _persist()
  _send(t)
  return t
}
/** 自動のやることを、アプリが直す（文面・日付）・済みにする。管理者の端末だけ */
export function patchAutoTask(id: unknown, fields: Partial<Task>): Task | null {
  const t = _data.list.find(x => x.id === id)
  if (!t || !isAutoTask(t) || t.deletedAt || !isAdmin.value) return null
  return _patch(id, fields)
}
export function completeAutoTask(id: unknown, fields: Partial<Task> = {}): Task | null {
  return patchAutoTask(id, { ...fields, doneAt: _now(), doneBy: AUTO_BY, doneById: actorId() })
}

// ── 変えたところだけ送る（SYNC-1・User決定 2026-12-03）──
// 1件を丸ごと送ると、別の人が別のところを同時に直したときに先の変更が消え、古い画面からの保存で「済み」が
// 取り消されることがあった。変えた項目（changed）と、変える前に見ていた値（base）を付けて送り、
// サーバーが今の1件に重ねる。順番はサーバーの時刻。
export function isTaskSyncing(id: string): boolean { return isPending(id) }   // 送った変更の返事をまだ受けていない1件 → taskPending
let _onNotice: ((m: string) => void) | null = null
/** 他の人の変更とぶつかった・消されていたときの知らせ（App が下の帯に出す） */
export function setTaskNoticeCallback(fn: ((m: string) => void) | null): void { _onNotice = typeof fn === 'function' ? fn : null }
const _say = (m: string) => { try { _onNotice?.(m) } catch { /* 呼び先の失敗でここを止めない */ } }

function _patch(id: unknown, fields: Partial<Task>, extra: Record<string, unknown> | null = null): Task | null {
  const t = _data.list.find(x => x.id === id)
  if (!t) return null
  const changed = Object.keys(fields)
  const base: Record<string, unknown> = {}
  for (const k of changed) base[k] = t[k] ?? null
  Object.assign(t, fields, { updatedAt: _now() })
  _persist()
  markSent(t.id)
  _send({ ...t, changed, base, ...(extra ?? {}) })   // extra: 記録にだけ渡すもの（取り消しの理由など）
  return t
}

// 保存の返事: サーバーが重ねた今の1件にそろえる。消されていたら消し、同じところを先に直されていたら知らせる
setTaskResultHook((sent, res) => {
  if (!isRecord(sent)) return
  const t = _data.list.find(x => x.id === sent.id)
  if (!t) return
  const latest = t.updatedAt === sent.updatedAt
  if (latest) markSettled(t.id)   // 送った後に、さらに変えていない
  if (!Array.isArray(sent.changed) || !isRecord(res)) return
  // 消せなかった（断られた・サーバーに書かれなかった）: 消えたままに見せず、すぐ戻して知らせる
  if (latest && t.deletedAt && sent.changed.includes('deletedAt') && (res.rejected || (res.stale && !res.deleted))) {
    t.deletedAt = null; _persist()
    return _say(`「${t.text}」を消せませんでした`)
  }
  if (res.deleted) {
    if (!t.deletedAt) { t.deletedAt = _now(); _persist() }
    if (!sent.deletedAt) _say(`「${t.text}」は他の人が消していました`)
    return
  }
  const task = res.task
  if (isRecord(task) && t.updatedAt === sent.updatedAt) {
    const wasDone = !!t.doneAt
    for (const k of _SERVER_KEYS) if (task[k] !== undefined) t[k] = task[k]
    // 完了直後の履歴にも本人の操作を表示。依頼の状態は一覧の取得時に更新する。
    if (typeof t.reopenCount === 'number' && (sent.changed.includes('doneAt') || wasDone !== !!t.doneAt)) {
      t.rework = t.doneAt && isMeId(t.doneById) && t.assign !== 'all' && !t.kind && !t.visibility &&
        !isAutoTask(t) && !isEvent(t) ? 'mine' : null
      t.reworkReason = null
    }
    _persist()
  }
  if (Array.isArray(res.conflicts) && res.conflicts.length) _say(`「${t.text}」は他の人も直していました。こちらの内容にしました`)
})
// ── 権限（User決定 2026-10-14・規則は shared/taskRights.js。サーバーも同じファイルで確かめる）──
const _dayLocal = (iso: string) => (iso ? localDateKey(new Date(iso)) : '')
function _me(): R.Me { return { id: actorId(), admin: isAdmin.value, owner: !currentStaff.value, canCreate: can('task.create'), editOthers: routineEnd.value && can('task.editOthers') } }
/** 完了の印を押せるか（未完了なら付ける、完了なら取り消す。「全員」は自分の印） */
export function canToggleTask(t: unknown): boolean {
  const x = _like(t)
  if (!x || x.deletedAt || isEvent(t) || (isRecord(t) && t.closedAt)) return false   // イベントは済みにしない。対応不要で終えたものは詳細の「元に戻す」
  if (x.assign === 'all') return isMarkedByMe(t) ? R.canUnmark({ doneList: (x.doneList || []).map(d => (isMeId(d.id) ? { ...d, id: actorId() } : d)) }, _me(), localDateKey(), _dayLocal) : true
  if (x.doneAt && isRecord(t) && (t.rework && t.rework !== 'mine' || _isTask(t) && isAutoTask(t) && !canReopenAuto(t, _data.list))) return false
  return x.doneAt ? R.canUndo(x, _me(), localDateKey(), _dayLocal) : R.canComplete(x, _me())
}
/** 文面・日付・時刻・担当・メモを直せるか（未完了の間だけ、作った人とオーナー・D-070） */
export function canEditTask(t: unknown): boolean { return R.canEdit(_like(t), _me()) }
/** 消せるか（直せる人と同じ。完了したものは誰も消せない） */
export function canRemoveTask(t: unknown): boolean { return R.canRemove(_like(t), _me()) }
/** 押せないときの一言 */
export function toggleDenyReason(t: unknown): string {
  const x = _like(t)
  if (!x || canToggleTask(t)) return ''
  if (isRecord(t) && t.closedAt) return ''
  if (x.kind === 'staff_join') return 'スタッフの画面で承認・お断りすると自動で完了します'
  if (x.assign === 'all' || x.doneAt) return '完了を取り消せるのは、完了した人がその日のうちだけです（それ以降は管理者）'
  return '担当の人だけが完了にできます'
}

export function toggleTask(id: unknown): Task | null {
  const t = _data.list.find(x => x.id === id)
  if (!t || !canToggleTask(t)) return null
  if (t.assign === 'all') { if (!isMarkedByMe(t)) playDone(); markTask(t); return t }
  const me = _me()
  if (t.doneAt) return _patch(id, { doneAt: null, doneBy: null, doneById: null, ...R.undoKeep(t, me) })
  playDone()   // 済んだ感（音・ふるえ・User 2026-12-06）
  // その日のうちに取り消した本人が付け直したら、元の完了時刻に戻す
  return _patch(id, { doneAt: R.redoDoneAt(t, me, _now(), localDateKey(), _dayLocal), doneBy: deviceName.value || '', doneById: me.id, prevDoneAt: null, prevDoneById: null })
}

/**
 * 履歴から済みを取り消す（User 2026-12-07）。済みの記録は消さず、サーバーの変更の記録に「取り消した」と理由（任意）を足す。
 * 「全員」のやること・申請・取り寄せただけの古い記録は対象にしない。できる人は ○ の取り消しと同じ（完了した人がその日のうち・管理者）
 */
export function canUndoDone(t: unknown): boolean {
  const x = _like(t)
  return !!x?.doneAt && !x.deletedAt && x.assign !== 'all' && !x.kind && _data.list.some(y => y.id === x.id) && canToggleTask(t)
}
export function undoDone(id: unknown, reason: unknown = ''): Task | null {
  const t = _data.list.find(x => x.id === id)
  if (!t || !canUndoDone(t)) return null
  const r = String(reason ?? '').trim().slice(0, 200)
  return _patch(id, { doneAt: null, doneBy: null, doneById: null, ...R.undoKeep(t, _me()) }, r ? { undoReason: r } : null)
}

/** 「全員」のやることで、自分が印を付けたか */
export function isMarkedByMe(t: unknown): boolean { return !!_like(t)?.doneList?.some(x => isMeId(x.id)) }

/** 「全員」の印を付ける・外す。まず画面に出し、サーバーの結果（完了したか）で揃える。届かなければ戻す */
async function markTask(t: Task): Promise<void> {
  const before = [...(t.doneList || [])]
  const done = !isMarkedByMe(t)
  const me = actorId()
  t.doneList = done ? [...before.filter(x => !isMeId(x.id)), { id: me, name: deviceName.value || '', at: _now() }] : before.filter(x => !isMeId(x.id))
  _persist()
  try {
    const r = await markTaskInD1(t.id, done, deviceName.value || '', me)
    if (!isRecord(r) || !r.ok) throw new Error(String((isRecord(r) && r.error) || 'mark failed'))
    if (!r.skipped) { t.doneList = Array.isArray(r.doneList) ? r.doneList : t.doneList; t.doneAt = typeof r.doneAt === 'string' ? r.doneAt : null }
  } catch {
    t.doneList = before
  }
  _persist()
}

/** 文面・日付・時刻を直す（作る権限のある人。TODO 本格化 A）。日付を変えると別の日へ移る */
export function editTask(id: unknown, { text, date, dueTime, visibility, endTime, category, timeMode, notifyDone }: { text?: unknown, date?: unknown, dueTime?: unknown, visibility?: unknown, endTime?: unknown, category?: unknown, timeMode?: unknown, notifyDone?: unknown } = {}): Task | null {
  const t = _data.list.find(x => x.id === id)
  if (!t || !canEditTask(t)) return null
  const fields: Partial<Task> = {}
  if (text !== undefined) {
    const body = String(text ?? '').trim().slice(0, TASK_TEXT_MAX)
    if (!body) return null
    fields.text = body
  }
  if (date !== undefined) {
    if (!_dateOk(date) || typeof date !== 'string') return null
    fields.date = date
    if (date === '') fields.dueTime = null   // いつかに時刻は持たせない
  }
  if (dueTime !== undefined && fields.date !== '') fields.dueTime = _time(dueTime)
  if (visibility !== undefined && isAdmin.value) fields.visibility = visibility === 'admins' ? 'admins' : null
  if (category !== undefined) fields.category = typeof category === 'string' && TASK_CATEGORIES.includes(category) ? category : null
  // 終わりの時刻は始まりより後のときだけ。時刻を外したら終わりも外す
  const start = 'dueTime' in fields ? fields.dueTime : t.dueTime
  const end = endTime !== undefined ? _time(endTime) : (t.endTime ?? null)
  fields.endTime = start && end && end > start ? end : null
  if (timeMode !== undefined) fields.timeMode = timeModeOf(timeMode, start, fields.endTime)
  if (notifyDone !== undefined) fields.notifyDone = notifyDone === true
  return _patch(id, fields)
}

/** メモの本文を直せるか（作った人とオーナー・User 2026-12-06）。ほかの人は追記（addNote）*/
export function canNoteTask(t: unknown): boolean { const x = _like(t); return !!x && !x.deletedAt && !x.kind && R.canEdit(x, _me()) }
export function setTaskNote(id: unknown, note: unknown): Task | null {
  const t = _data.list.find(x => x.id === id)
  if (!t || !canNoteTask(t)) return null
  return _patch(id, { note: String(note ?? '').trim().slice(0, TASK_NOTE_MAX) || null })
}

/** 担当を変える（作る権限のある人。段 2-4） */
export function setTaskAssign(id: unknown, assign: unknown): Task | null {
  const t = _data.list.find(x => x.id === id)
  return t && canEditTask(t) ? _patch(id, { ..._assignFields(assign) }) : null
}
export function removeTask(id: unknown): Task | null {
  const t = _data.list.find(x => x.id === id)
  return t && canRemoveTask(t) ? _patch(id, { deletedAt: _now() }) : null
}

// ── 削除した業務（履歴の「削除した業務」・User 2026-12-02）。30日まで出し、消せる人（作った人・オーナー）が戻せる ──
export const RESTORE_DAYS = 30
const _restorable = (t: unknown): boolean => { const d = _like(t)?.deletedAt; return !!d && serverNow() - Date.parse(d) <= RESTORE_DAYS * 86400_000 }
export const deletedTasks = computed(() => _data.list.filter(t => _restorable(t) && !t.kind)
  .sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt))))
export function canRestoreTask(t: unknown): boolean { const x = _like(t); return !!x && _restorable(t) && R.canRemove({ ...x, deletedAt: null }, _me()) }
/** 元に戻す。サーバーには restore を明示して送る（消したものへの書き込みは、明示が無ければ捨てられる） */
export function restoreTask(id: unknown): Task | null {
  const t = _data.list.find(x => x.id === id)
  if (!t || !canRestoreTask(t)) return null
  const base = { deletedAt: t.deletedAt }
  t.deletedAt = null
  t.updatedAt = _now()
  _persist()
  markSent(t.id)
  _send({ ...t, restore: true, changed: ['deletedAt'], base })
  return t
}

/** サーバーの一覧を取り込む。since ＝ 取りに行く直前の pullStart()。その後に手元で変えたものは残す（→ taskPending） */
export function applyRemoteTasks(remote: unknown, since = pullStart()): void {
  if (!Array.isArray(remote)) return
  const byId = new Map(_data.list.map(t => [t.id, t]))
  let changed = false
  for (const r of remote) {
    if (!_isTask(r)) continue
    const cur = byId.get(r.id)
    if (!cur) { _data.list.push({ ...r }); changed = true; continue }
    if (changedSince(cur.id, since)) continue
    // 同じ版でも、ログインした人や Worker の対応状況で担当操作は変わる。
    if (!isPending(r.id)) for (const k of LIVE_KEYS) if (cur[k] !== r[k]) { cur[k] = r[k]; changed = true }
    if (!keepsLocal(cur, r)) { Object.assign(cur, r); changed = true }
  }
  // 初めて読んだ端末では、すでにあるものを「新着」にしない
  if (!_seenAt.value) markTasksSeen()
  if (changed) _persist()
}

export async function pullTasks(): Promise<boolean> {
  const since = pullStart()
  const list = await loadTasksFromD1()
  if (Array.isArray(list)) {
    applyRemoteTasks(list, since)
    // サーバーに無い「いつか」は送り直す。いつかに対応する前の Worker は日付なしを 400 で断り、
    // 断られた保存は捨てられるので、端末にだけ残ったままになる（2026-10-13）
    const onServer = new Set(list.map(r => (isRecord(r) ? r.id : undefined)))
    for (const t of _data.list) if (t.date === '' && !onServer.has(t.id)) _send({ ...t })
  }
  return notePull('tasks', Array.isArray(list))
}

/** 他の人が追加して、この端末ではまだ開いていないもの（追加した順）。14日を過ぎたら新しくない */
const NEW_DAYS = 14
export const newTasks = computed(() => {
  const seen = _seenAt.value
  if (!seen) return []
  const ids = _seenIds.value
  const since = new Date(Date.now() - NEW_DAYS * 86400_000).toISOString()
  return _data.list
    .filter(t => _alive(t) && !isMeId(t.createdById) && t.createdBy !== AUTO_BY && (t.createdAt || '') > seen && (t.createdAt || '') > since && !ids.has(t.id))
    .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || ''))
})
export function isNewTask(t: unknown): boolean { return isRecord(t) && newTasks.value.some(x => x.id === t.id) }
/** 1件を開いて確かめた（「新」を消す） */
export function markTaskSeen(id: unknown): void {
  if (!id || _seenIds.value.has(id)) return
  const next = new Set(_seenIds.value); next.add(id)
  _seenIds.value = next
  try { localStorage.setItem(STORAGE_KEYS.tasksSeenIds, JSON.stringify([...next].slice(-500))) } catch { /* 端末に保存できない・読めないときは諦める */ }
}

export function markTasksSeen(): void {
  _seenAt.value = _now()
  try { localStorage.setItem(STORAGE_KEYS.tasksSeen, _seenAt.value) } catch { /* 端末に保存できない・読めないときは諦める */ }
}

export function isMyTask(t: unknown): boolean { return isRecord(t) && isMeId(t.createdById) }
/** 自分が担当のやること（特定の人で自分） */
export function isAssignedToMe(t: unknown): boolean { return isRecord(t) && t.assign === 'person' && isMeId(t.assigneeId) }

// ── 進行中（2026-10-23）──
export const STALE_DAYS = 5
/** 進行中・待ちのもの（まだ済んでいない） */
export const progressTasks = computed(() => _data.list.filter(t => _alive(t) && !t.doneAt && t.progress))
/** 今日見るもの: 始める日（date）から済むまで毎日（「次に見る日」はやめた・User決定 2026-10-28／日付＋締め切りで先の日から始める・2026-11-07） */
export function dueProgress(today: string = localDateKey()): Task[] { return progressTasks.value.filter(t => !t.date || t.date <= today) }
export const isStale = (t: unknown): boolean => isRecord(t) && !!t.progress && !t.doneAt && idleDays(t) >= STALE_DAYS
/** 進み具合を変えられるか（担当の人・作った人・管理者。サーバーも同じ規則） */
export function canProgress(t: unknown): boolean { const x = _like(t); return !!x && !x.doneAt && !x.deletedAt && (R.canEdit(x, _me()) || R.canComplete(x, _me())) }
/**
 * 状態・待っているもの・期限・手順を変える
 * @param {{ progress?: 'doing'|'waiting', waitNote?: string|null, date?: string, deadline?: string|null, steps?: object[] }} f
 */
export function updateProgress(id: unknown, f: { progress?: unknown, waitNote?: unknown, date?: unknown, deadline?: unknown, steps?: unknown } = {}): Task | null {
  const t = _data.list.find(x => x.id === id)
  if (!t || !canProgress(t)) return null
  const fields: Partial<Task> = {}
  if (typeof f.progress === 'string' && PROGRESS.includes(f.progress)) fields.progress = f.progress
  if (f.waitNote !== undefined) fields.waitNote = String(f.waitNote ?? '').trim().slice(0, 60) || null
  if (typeof f.date === 'string' && _DATE_RE.test(f.date)) fields.date = f.date
  if (f.deadline !== undefined) fields.deadline = typeof f.deadline === 'string' && _DATE_RE.test(f.deadline) ? f.deadline : null
  if (f.steps !== undefined) fields.steps = _cleanSteps(f.steps)
  return _patch(id, fields)
}
/** いつかのものを始める: 今日から進行中（済むまで毎日出る・User決定 2026-11-07） */
export function startTask(id: unknown): Task | null {
  const t = _data.list.find(x => x.id === id)
  if (!t || t.progress || !canProgress(t)) return null
  return _patch(id, { progress: 'doing', waitNote: null, date: localDateKey(), lastNote: t.lastNote ?? null, steps: t.steps ?? [] })
}
/** 済みにする（進行中から） */
export function finishProgress(id: unknown): Task | null {
  const t = _data.list.find(x => x.id === id)
  if (!t || !canProgress(t)) return null
  playDone()
  return _patch(id, { doneAt: _now(), doneBy: deviceName.value || '', doneById: actorId() })
}
/**
 * 済みにした進行中を、進行中へ戻す（User 2026-11-28）。権限は完了の取り消しと同じ
 * （済みにした本人はその日のうち、管理者はいつでも・shared/taskRights.js。サーバーも同じファイルで確かめる）。
 * 状態（進行中／待ち）・手順・経過はそのまま残る
 */
export function canReopenProgress(t: unknown): boolean { return isRecord(t) && !!t.progress && !!t.doneAt && _data.list.some(x => x.id === t.id) && canToggleTask(t) }   // 取り寄せただけの古い記録は戻さない
export function reopenProgress(id: unknown): Task | null {
  const t = _data.list.find(x => x.id === id)
  if (!t || !canReopenProgress(t)) return null
  return _patch(id, { doneAt: null, doneBy: null, doneById: null, ...R.undoKeep(t, _me()) })
}
/** 経過を読む（新しい順） */
export async function loadNotes(id: string): Promise<TaskNote[]> {
  const r = await loadTaskNotesFromD1(id)
  return isRecord(r) && Array.isArray(r.notes) ? r.notes.filter(_isNote) : []
}
/** 経過を書く（時刻と人はサーバーが刻む）。最後の経過をすぐカードに出す */
export async function addNote(id: string, body: unknown): Promise<TaskNote | null> {
  const text = String(body ?? '').trim().slice(0, 300)
  if (!text) throw new Error('経過を入れてください')
  const r = await addTaskNoteToD1(id, { body: text, by: deviceName.value || '', byId: actorId() })
  const t = _data.list.find(x => x.id === id)
  const note = isRecord(r) && _isNote(r.note) ? r.note : null
  if (t && note) { t.lastNote = { body: note.body, by: note.by, at: note.at }; _persist() }
  return note
}

// テスト用：保存先から読み直す
export function _reloadTasks(): void { _load() }
