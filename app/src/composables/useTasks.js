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
import { serverNow, serverIso } from '../utils/clock.js'
import { reactive, ref, computed } from 'vue'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { localDateKey } from '../utils/localDate.js'
import { deviceName, actorId, isMeId } from './useDeviceId.js'
import { isAdmin, can, currentStaff } from './useAuth.js'
import * as R from '../../../shared/taskRights.js'
import { playDone } from './useDoneFx.js'
import { loadTasksFromD1, saveTaskToD1, markTaskInD1, loadTaskNotesFromD1, addTaskNoteToD1, setTaskResultHook } from './useStore.js'
import { ownPushEndpoint } from './usePush.js'
import { AUTO_BY } from '../services/autoTasks.js'

export const TASK_TEXT_MAX = 200
export const TASK_NOTE_MAX = 500

const _data = reactive({ list: [] })
const _seenAt = ref('')
// 開いて確かめた業務（「新」の既読・端末ごと・User 2026-12-06）
const _seenIds = ref(new Set())

function _load() {
  try {
    const parsed = JSON.parse(localStorage.getItem(STORAGE_KEYS.tasks) || '[]')
    if (Array.isArray(parsed)) _data.list = parsed.filter(t => t && t.id && typeof t.date === 'string')
  } catch (_) { /* 壊れていたら空から */ }
  try { _seenAt.value = localStorage.getItem(STORAGE_KEYS.tasksSeen) || '' } catch (_) { _seenAt.value = '' }
  // はじめて開いた端末は、今までのものを「新」にしない（ここから後に足されたものだけ）
  if (!_seenAt.value) { _seenAt.value = new Date().toISOString(); try { localStorage.setItem(STORAGE_KEYS.tasksSeen, _seenAt.value) } catch (_) {} }
  try { const a = JSON.parse(localStorage.getItem(STORAGE_KEYS.tasksSeenIds) || '[]'); _seenIds.value = new Set(Array.isArray(a) ? a : []) } catch (_) { _seenIds.value = new Set() }
}
function _persist() {
  try { localStorage.setItem(STORAGE_KEYS.tasks, JSON.stringify(_data.list)) } catch (_) { /* 保存できなくても今の画面には出る */ }
}
_load()

/** アカウント切替時のローカル全消去 */
export function resetLocalData() {
  _data.list = []
  _seenAt.value = ''
  try { localStorage.removeItem(STORAGE_KEYS.tasks); localStorage.removeItem(STORAGE_KEYS.tasksSeen) } catch (_) {}
}

function _uid() { return 't_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 8) }
const _now = () => serverIso()
const _alive = t => !t.deletedAt
/** イベント（やることではない出来事。済みの印は付けず、数にも入れない・過去の日にも入れられる・User決定 2026-11-11） */
export const EVENT_CATEGORIES = ['event']
export const isEvent = t => EVENT_CATEGORIES.includes(t?.category)
const _todo = t => _alive(t) && !isEvent(t)
const _DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const _dateOk = d => d === '' || _DATE_RE.test(d)

async function _send(task) {
  const pushEndpoint = await ownPushEndpoint()
  return saveTaskToD1(pushEndpoint ? { ...task, pushEndpoint } : task)
}

const _byTime = (a, b) =>
  (a.dueTime ? 0 : 1) - (b.dueTime ? 0 : 1) || (a.dueTime || '').localeCompare(b.dueTime || '') || (a.createdAt || '').localeCompare(b.createdAt || '')

/** その日のやること（時刻の順、時刻なしは追加した順で後ろ） */
export function tasksOn(date) {
  return _data.list.filter(t => t.date === date && _todo(t)).sort(_byTime)
}
/** その日にかかるイベント（期間のあるものは 始まりの日〜終わりの日（deadline）のどの日にも。時刻の順） */
export function eventsOn(date) {
  return _data.list.filter(t => _alive(t) && isEvent(t) && t.date && t.date <= date && date <= (t.deadline && t.deadline > t.date ? t.deadline : t.date)).sort(_byTime)
}
/** イベントすべて（月のカレンダーの線） */
export const aliveEvents = computed(() => _data.list.filter(t => _alive(t) && isEvent(t) && t.date))

/**
 * 期限切れ: today より前の日付で、まだ終わっていないもの（古い日から）。進行中は済むまで毎日出すので入れない。
 * 期限つき（deadline・連絡のタスク化 2026-10-26）は期限を過ぎてから
 */
export function overdueTasks(today = localDateKey()) {
  return _data.list
    .filter(t => _todo(t) && !t.doneAt && t.date && t.date < today && !t.progress && (!t.deadline || t.deadline < today))
    .sort((a, b) => a.date.localeCompare(b.date) || _byTime(a, b))
}
/** 期限つきで、前の日に作ってまだ期限の来ていないもの（今日の「終日」に「期限 m/d」で出す） */
export function carriedTasks(today = localDateKey()) {
  return _data.list
    .filter(t => _todo(t) && !t.doneAt && t.date && t.date < today && !t.progress && t.deadline && t.deadline >= today)
    .sort((a, b) => a.deadline.localeCompare(b.deadline) || _byTime(a, b))
}

/** 消していないやることすべて（やること画面の「これから」「完了」で日ごとにまとめる） */
export const aliveTasks = computed(() => _data.list.filter(_alive))
/** 1件（消したものも）。変更の記録から戻すときに使う */
export function taskById(id) { return _data.list.find(t => t.id === id) ?? null }
/** いつか（日付なし）の、まだ終わっていないもの（追加した順） */
export const somedayTasks = computed(() => _data.list
  .filter(t => _todo(t) && t.date === '' && !t.doneAt)
  .sort((a, b) => (a.createdAt || '').localeCompare(b.createdAt || '')))

export const TIME_RE = /^([01]\d|2[0-3]):[0-5]\d$/
const _time = v => (typeof v === 'string' && TIME_RE.test(v) ? v : null)

/** 日付 → まだ終わっていないやることの数。カレンダーの印に使う */
export const openTaskCounts = computed(() => {
  const m = new Map()
  for (const t of _data.list) if (_todo(t) && !t.doneAt && t.date) m.set(t.date, (m.get(t.date) || 0) + 1)
  return m
})
/** 日付 → { total: その日のやることの数, open: まだ終わっていない数 }。月のマスの件数と状態に使う（2026-10-14） */
export const taskDayStats = computed(() => {
  const m = new Map()
  for (const t of _data.list) {
    if (!_todo(t) || !t.date) continue
    const s = m.get(t.date) ?? m.set(t.date, { total: 0, open: 0 }).get(t.date)
    s.total++
    if (!t.doneAt) s.open++
  }
  return m
})

export const TASK_ASSIGNS = ['anyone', 'all', 'person', 'none']
function _assignFields(a) {
  const mode = TASK_ASSIGNS.includes(a?.mode) ? a.mode : 'anyone'
  if (mode === 'person' && !a?.id) return { assign: 'anyone', assigneeId: null, assigneeName: null }
  return { assign: mode, assigneeId: mode === 'person' ? a.id : null, assigneeName: mode === 'person' ? (a.name || '') : null }
}

export const TASK_CATEGORIES = ['prep', 'clean', 'order', ...EVENT_CATEGORIES]   // 予定ボードの色（null＝やること・migration 0036）とイベント
/** 同じ日に同じ文面の、まだ済んでいないもの（2人が同じものを足すのを防ぐ・SYNC-1） @param {string} date @param {string} text @returns {{ id: string, text: string, createdBy?: string } | null} */
export function findSameTask(date, text) {
  const n = String(text ?? '').trim()
  if (!n) return null
  return _data.list.find(t => _todo(t) && !t.doneAt && t.date === date && String(t.text).trim() === n) || null
}
/** @param {string} date @param {string} text @param {{ mode: string, id?: string, name?: string } | null} [assign] 担当（省略は「誰でも」） @param {string | null} [dueTime]
 * @param {{ visibility?: string | null, progress?: string | null, deadline?: string | null, note?: string | null, endTime?: string | null, category?: string | null, steps?: { text: string }[] | null }} [opts] visibility の 'admins' ＝ 管理者だけに見せる（管理者だけが付けられる・2026-10-15） */
export function addTask(date, text, assign = null, dueTime = null, opts = {}) {
  const t = _build(date, text, assign, dueTime, opts)
  if (!t) return null
  _data.list.push(t)
  _persist()
  _dirty.add(t.id)
  _send(t)
  return t
}
function _build(date, text, assign, dueTime, { visibility = null, progress = null, deadline = null, note = null, endTime = null, category = null, steps = null } = {}) {
  const body = String(text ?? '').trim().slice(0, TASK_TEXT_MAX)
  if (!body || !_dateOk(date)) return null
  const now = _now()
  const t = {
    id: _uid(), date, text: body,
    createdBy: deviceName.value || '', createdById: actorId(), createdAt: now,
    doneAt: null, doneBy: null, deletedAt: null, updatedAt: now,
    ..._assignFields(assign), doneList: [], dueTime: date ? _time(dueTime) : null,
    // 予定ボード（2026-11-05）: 終わりの時刻（始まりより後のときだけ）と中身の種類
    endTime: null, category: TASK_CATEGORIES.includes(category) ? category : null,
    visibility: visibility === 'admins' && isAdmin.value ? 'admins' : null,
    ...(PROGRESS.includes(progress) ? { progress, waitNote: null, steps: [], lastNote: null } : {}),
    // 子タスク（チェック表から・2026-11-07）。進行中でなくても持てる
    ...(Array.isArray(steps) && steps.length ? { steps: _cleanSteps(steps) } : {}),
    // 期限（進行中の本当の期限・期限つきのやること）
    ...(_DATE_RE.test(deadline || '') ? { deadline } : {}),
    // 備考（2026-10-26）
    ...(String(note ?? '').trim() ? { note: String(note).trim().slice(0, TASK_NOTE_MAX) } : {}),
  }
  const end = _time(endTime)
  if (t.dueTime && end && end > t.dueTime) t.endTime = end
  return t
}

// ── アプリが自動で作るやること（はじめにやること・導線に入っていない品目・User決定 2026-11-29）──
// 中身は人のやることと同じ（管理者だけに見せる）。人は済みにするだけ（直す・消すは不可・D-070）。id が 'auto_' で始まり、作った人は AUTO_BY。
// 決め方は services/autoTasks.js（前に消した行は無いものとして、別の id で出し直す）
export { AUTO_BY }
export const isAutoTask = t => typeof t?.id === 'string' && t.id.startsWith('auto_')
export function autoTasksOf(prefix) { return _data.list.filter(t => t.id.startsWith(prefix)) }
export function addAutoTask(id, date, text, note = '') {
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
export function patchAutoTask(id, fields) {
  const t = _data.list.find(x => x.id === id)
  if (!t || !isAutoTask(t) || t.deletedAt || !isAdmin.value) return null
  return _patch(id, fields)
}
export function completeAutoTask(id, fields = {}) {
  return patchAutoTask(id, { ...fields, doneAt: _now(), doneBy: AUTO_BY, doneById: actorId() })
}

// ── 変えたところだけ送る（SYNC-1・User決定 2026-12-03）──
// 1件を丸ごと送ると、別の人が別のところを同時に直したときに先の変更が消え、古い画面からの保存で「済み」が
// 取り消されることがあった。変えた項目（changed）と、変える前に見ていた値（base）を付けて送り、
// サーバーが今の1件に重ねる。順番はサーバーの時刻。
const _dirty = new Set()   // 送った変更の返事をまだ受けていない1件（取り込みで手元の変更を戻さない）
let _onNotice = null
/** 他の人の変更とぶつかった・消されていたときの知らせ（App が下の帯に出す） */
export function setTaskNoticeCallback(fn) { _onNotice = typeof fn === 'function' ? fn : null }
const _say = m => { try { _onNotice?.(m) } catch (_) {} }
const _SERVER_KEYS = ['date', 'text', 'createdBy', 'createdById', 'createdAt', 'doneAt', 'doneBy', 'doneById', 'deletedAt', 'assign', 'assigneeId',
  'assigneeName', 'dueTime', 'endTime', 'category', 'visibility', 'progress', 'waitNote', 'deadline', 'steps', 'note', 'updatedAt']

function _patch(id, fields, extra = null) {
  const t = _data.list.find(x => x.id === id)
  if (!t) return null
  const changed = Object.keys(fields)
  const base = {}
  for (const k of changed) base[k] = t[k] ?? null
  Object.assign(t, fields, { updatedAt: _now() })
  _persist()
  _dirty.add(t.id)
  _send({ ...t, changed, base, ...(extra ?? {}) })   // extra: 記録にだけ渡すもの（取り消しの理由など）
  return t
}

// 保存の返事: サーバーが重ねた今の1件にそろえる。消されていたら消し、同じところを先に直されていたら知らせる
setTaskResultHook((sent, res) => {
  const t = _data.list.find(x => x.id === sent?.id)
  if (!t) return
  if (t.updatedAt === sent.updatedAt) _dirty.delete(t.id)   // 送った後にさらに変えていなければ、手元の変更は届いた
  if (!Array.isArray(sent?.changed)) return
  if (res?.deleted) {
    if (!t.deletedAt) { t.deletedAt = _now(); _persist() }
    _say(`「${t.text}」は他の人が消していました`)
    return
  }
  if (res?.task && t.updatedAt === sent.updatedAt) {
    for (const k of _SERVER_KEYS) if (res.task[k] !== undefined) t[k] = res.task[k]
    _persist()
  }
  if (Array.isArray(res?.conflicts) && res.conflicts.length) _say(`「${t.text}」は他の人も直していました。こちらの内容にしました`)
})
// ── 権限（User決定 2026-10-14・規則は shared/taskRights.js。サーバーも同じファイルで確かめる）──
const _dayLocal = iso => (iso ? localDateKey(new Date(iso)) : '')
function _me() { return { id: actorId(), admin: isAdmin.value, owner: !currentStaff.value, canCreate: can('task.create') } }
/** 完了の印を押せるか（未完了なら付ける、完了なら取り消す。「全員」は自分の印） */
export function canToggleTask(t) {
  if (!t || t.deletedAt || isEvent(t)) return false   // イベントは済みにしない
  if (t.assign === 'all') return isMarkedByMe(t) ? R.canUnmark({ doneList: (t.doneList || []).map(x => (isMeId(x.id) ? { ...x, id: actorId() } : x)) }, _me(), localDateKey(), _dayLocal) : true
  return t.doneAt ? R.canUndo(t, _me(), localDateKey(), _dayLocal) : R.canComplete(t, _me())
}
/** 文面・日付・時刻・担当・メモを直せるか（未完了の間だけ、作った人とオーナー・D-070） */
export function canEditTask(t) { return R.canEdit(t, _me()) }
/** 消せるか（直せる人と同じ。完了したものは誰も消せない） */
export function canRemoveTask(t) { return R.canRemove(t, _me()) }
/** 押せないときの一言 */
export function toggleDenyReason(t) {
  if (!t || canToggleTask(t)) return ''
  if (t.kind === 'staff_join') return 'スタッフの画面で承認・お断りすると自動で完了します'
  if (t.assign === 'all' || t.doneAt) return '完了を取り消せるのは、完了した人がその日のうちだけです（それ以降は管理者）'
  return '担当の人だけが完了にできます'
}

export function toggleTask(id) {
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
export function canUndoDone(t) {
  return !!t?.doneAt && !t.deletedAt && t.assign !== 'all' && !t.kind && _data.list.some(x => x.id === t.id) && canToggleTask(t)
}
export function undoDone(id, reason = '') {
  const t = _data.list.find(x => x.id === id)
  if (!canUndoDone(t)) return null
  const r = String(reason ?? '').trim().slice(0, 200)
  return _patch(id, { doneAt: null, doneBy: null, doneById: null, ...R.undoKeep(t, _me()) }, r ? { undoReason: r } : null)
}

/** 「全員」のやることで、自分が印を付けたか */
export function isMarkedByMe(t) { return !!t?.doneList?.some(x => isMeId(x.id)) }

/** 「全員」の印を付ける・外す。まず画面に出し、サーバーの結果（完了したか）で揃える。届かなければ戻す */
async function markTask(t) {
  const before = [...(t.doneList || [])]
  const done = !isMarkedByMe(t)
  const me = actorId()
  t.doneList = done ? [...before.filter(x => !isMeId(x.id)), { id: me, name: deviceName.value || '', at: _now() }] : before.filter(x => !isMeId(x.id))
  _persist()
  try {
    const r = await markTaskInD1(t.id, done, deviceName.value || '', me)
    if (!r?.ok) throw new Error(r?.error || 'mark failed')
    if (!r.skipped) { t.doneList = r.doneList ?? t.doneList; t.doneAt = r.doneAt ?? null }
  } catch (_) {
    t.doneList = before
  }
  _persist()
}

/** 文面・日付・時刻を直す（作る権限のある人。TODO 本格化 A）。日付を変えると別の日へ移る */
export function editTask(id, { text, date, dueTime, visibility, endTime, category } = {}) {
  const t = _data.list.find(x => x.id === id)
  if (!t || !canEditTask(t)) return null
  const fields = {}
  if (text !== undefined) {
    const body = String(text ?? '').trim().slice(0, TASK_TEXT_MAX)
    if (!body) return null
    fields.text = body
  }
  if (date !== undefined) {
    if (!_dateOk(date)) return null
    fields.date = date
    if (date === '') fields.dueTime = null   // いつかに時刻は持たせない
  }
  if (dueTime !== undefined && fields.date !== '') fields.dueTime = _time(dueTime)
  if (visibility !== undefined && isAdmin.value) fields.visibility = visibility === 'admins' ? 'admins' : null
  if (category !== undefined) fields.category = TASK_CATEGORIES.includes(category) ? category : null
  // 終わりの時刻は始まりより後のときだけ。時刻を外したら終わりも外す
  const start = 'dueTime' in fields ? fields.dueTime : t.dueTime
  const end = endTime !== undefined ? _time(endTime) : (t.endTime ?? null)
  fields.endTime = start && end && end > start ? end : null
  return _patch(id, fields)
}

/** メモの本文を直せるか（作った人とオーナー・User 2026-12-06）。ほかの人は追記（addNote）*/
export function canNoteTask(t) { return !!t && !t.deletedAt && !t.kind && R.canEdit(t, _me()) }
export function setTaskNote(id, note) {
  const t = _data.list.find(x => x.id === id)
  if (!t || !canNoteTask(t)) return null
  return _patch(id, { note: String(note ?? '').trim().slice(0, TASK_NOTE_MAX) || null })
}

/** 担当を変える（作る権限のある人。段 2-4） */
export function setTaskAssign(id, assign) {
  const t = _data.list.find(x => x.id === id)
  return t && canEditTask(t) ? _patch(id, _assignFields(assign)) : null
}
export function removeTask(id) {
  const t = _data.list.find(x => x.id === id)
  return t && canRemoveTask(t) ? _patch(id, { deletedAt: _now() }) : null
}

// ── 削除した業務（履歴の「削除した業務」・User 2026-12-02）。30日まで出し、消せる人（作った人・オーナー）が戻せる ──
export const RESTORE_DAYS = 30
const _restorable = t => !!t?.deletedAt && serverNow() - Date.parse(t.deletedAt) <= RESTORE_DAYS * 86400_000
export const deletedTasks = computed(() => _data.list.filter(t => _restorable(t) && !t.kind)
  .sort((a, b) => String(b.deletedAt).localeCompare(String(a.deletedAt))))
export function canRestoreTask(t) { return _restorable(t) && R.canRemove({ ...t, deletedAt: null }, _me()) }
/** 元に戻す。サーバーには restore を明示して送る（消したものへの書き込みは、明示が無ければ捨てられる） */
export function restoreTask(id) {
  const t = _data.list.find(x => x.id === id)
  if (!canRestoreTask(t)) return null
  const base = { deletedAt: t.deletedAt }
  t.deletedAt = null
  t.updatedAt = _now()
  _persist()
  _dirty.add(t.id)
  _send({ ...t, restore: true, changed: ['deletedAt'], base })
  return t
}

/** サーバーの一覧を取り込む（同じ1件は updatedAt の新しい方） */
export function applyRemoteTasks(remote) {
  if (!Array.isArray(remote)) return
  const byId = new Map(_data.list.map(t => [t.id, t]))
  let changed = false
  for (const r of remote) {
    if (!r?.id || typeof r.date !== 'string') continue
    const cur = byId.get(r.id)
    if (!cur) { _data.list.push({ ...r }); changed = true; continue }
    // サーバーが正（順番はサーバーの時刻）。手元に送り途中の変更がある1件だけ、時刻の新しい方を残す
    // （端末の時計が進んでいると、以前は他の人の変更をずっと取り込めなかった）
    const newer = (r.updatedAt || '') > (cur.updatedAt || '')
    if (newer || (!_dirty.has(r.id) && (r.updatedAt || '') !== (cur.updatedAt || ''))) { Object.assign(cur, r); changed = true }
  }
  // 初めて読んだ端末では、すでにあるものを「新着」にしない
  if (!_seenAt.value) markTasksSeen()
  if (changed) _persist()
}

export async function pullTasks() {
  const list = await loadTasksFromD1()
  if (Array.isArray(list)) {
    applyRemoteTasks(list)
    // サーバーに無い「いつか」は送り直す。いつかに対応する前の Worker は日付なしを 400 で断り、
    // 断られた保存は捨てられるので、端末にだけ残ったままになる（2026-10-13）
    const onServer = new Set(list.map(r => r?.id))
    for (const t of _data.list) if (t.date === '' && !onServer.has(t.id)) _send({ ...t })
  }
  return Array.isArray(list)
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
export function isNewTask(t) { return !!t && newTasks.value.some(x => x.id === t.id) }
/** 1件を開いて確かめた（「新」を消す） */
export function markTaskSeen(id) {
  if (!id || _seenIds.value.has(id)) return
  const next = new Set(_seenIds.value); next.add(id)
  _seenIds.value = next
  try { localStorage.setItem(STORAGE_KEYS.tasksSeenIds, JSON.stringify([...next].slice(-500))) } catch (_) {}
}

export function markTasksSeen() {
  _seenAt.value = _now()
  try { localStorage.setItem(STORAGE_KEYS.tasksSeen, _seenAt.value) } catch (_) {}
}

export function isMyTask(t) { return !!t && isMeId(t.createdById) }
/** 自分が担当のやること（特定の人で自分） */
export function isAssignedToMe(t) { return t?.assign === 'person' && isMeId(t.assigneeId) }

// ── 進行中（2026-10-23）──
export const PROGRESS = ['doing', 'waiting']
export const STALE_DAYS = 5
/** 進行中・待ちのもの（まだ済んでいない） */
export const progressTasks = computed(() => _data.list.filter(t => _alive(t) && !t.doneAt && t.progress))
/** 今日見るもの: 始める日（date）から済むまで毎日（「次に見る日」はやめた・User決定 2026-10-28／日付＋締め切りで先の日から始める・2026-11-07） */
export function dueProgress(today = localDateKey()) { return progressTasks.value.filter(t => !t.date || t.date <= today) }
/** 最後に動いた日からの日数（経過・状態の変更・作った日のうち新しいもの） */
export function idleDays(t, now = serverNow()) {
  const last = [t?.lastNote?.at, t?.updatedAt, t?.createdAt].filter(Boolean).sort().pop()
  return last ? Math.floor((now - Date.parse(last)) / 86400_000) : 0
}
export const isStale = t => !!t?.progress && !t.doneAt && idleDays(t) >= STALE_DAYS
/** 進み具合を変えられるか（担当の人・作った人・管理者。サーバーも同じ規則） */
export function canProgress(t) { return !!t && !t.doneAt && !t.deletedAt && (R.canEdit(t, _me()) || R.canComplete(t, _me())) }
/**
 * 状態・待っているもの・期限・手順を変える
 * @param {{ progress?: 'doing'|'waiting', waitNote?: string|null, date?: string, deadline?: string|null, steps?: object[] }} f
 */
export function updateProgress(id, f = {}) {
  const t = _data.list.find(x => x.id === id)
  if (!t || !canProgress(t)) return null
  const fields = {}
  if (f.progress !== undefined && PROGRESS.includes(f.progress)) fields.progress = f.progress
  if (f.waitNote !== undefined) fields.waitNote = String(f.waitNote ?? '').trim().slice(0, 60) || null
  if (f.date !== undefined && _DATE_RE.test(f.date)) fields.date = f.date
  if (f.deadline !== undefined) fields.deadline = _DATE_RE.test(f.deadline || '') ? f.deadline : null
  if (f.steps !== undefined) fields.steps = _cleanSteps(f.steps)
  return _patch(id, fields)
}
/** いつかのものを始める: 今日から進行中（済むまで毎日出る・User決定 2026-11-07） */
export function startTask(id) {
  const t = _data.list.find(x => x.id === id)
  if (!t || t.progress || !canProgress(t)) return null
  return _patch(id, { progress: 'doing', waitNote: null, date: localDateKey(), lastNote: t.lastNote ?? null, steps: t.steps ?? [] })
}
/** 済みにする（進行中から） */
export function finishProgress(id) {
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
export function canReopenProgress(t) { return !!t?.progress && !!t.doneAt && _data.list.some(x => x.id === t.id) && canToggleTask(t) }   // 取り寄せただけの古い記録は戻さない
export function reopenProgress(id) {
  const t = _data.list.find(x => x.id === id)
  if (!t || !canReopenProgress(t)) return null
  return _patch(id, { doneAt: null, doneBy: null, doneById: null, ...R.undoKeep(t, _me()) })
}
function _cleanSteps(a) {
  return (a ?? []).map(x => ({ id: x?.id || newStepId(), text: String(x?.text ?? '').trim().slice(0, 100), done: !!x?.done })).filter(x => x.text).slice(0, 20)
}
export const newStepId = () => 's_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)
/** 経過を読む（新しい順） */
export async function loadNotes(id) {
  const r = await loadTaskNotesFromD1(id)
  return Array.isArray(r?.notes) ? r.notes : []
}
/** 経過を書く（時刻と人はサーバーが刻む）。最後の経過をすぐカードに出す */
export async function addNote(id, body) {
  const text = String(body ?? '').trim().slice(0, 300)
  if (!text) throw new Error('経過を入れてください')
  const r = await addTaskNoteToD1(id, { body: text, by: deviceName.value || '', byId: actorId() })
  const t = _data.list.find(x => x.id === id)
  if (t && r?.note) { t.lastNote = { body: r.note.body, by: r.note.by, at: r.note.at }; _persist() }
  return r?.note ?? null
}

// テスト用：保存先から読み直す
export function _reloadTasks() { _load() }
