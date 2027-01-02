import { notePull } from './pullState.js'
import {extendedTasks,taskOptions,routineOptions,routineEnd,routinePlan, reminderOk,taskStop,audioFiles} from './taskFeatures.js'
// ルーティン（毎日・毎週・毎月の決まった仕事。中の項目は任意＋1日に何回も・User決定 2026-10-19 / 2026-10-22・モック docs/mocks/journal-routine.html）。
// 以前の名前は「毎日のチェック」（コードの名前は checklist のまま）。
//
// - 表は店ごと（サーバーが正）。作るのは「やることを作る」を持つ人（スタッフも・2026-11-05）、直す・お休み・消すのは作った人と管理者。
//   その場で送る（届かなければ戻して知らせる）
// - ✓・「今日はなし」は誰でも（担当の人がいれば担当と管理者）。まず画面に出し、サーバーの結果（記録の1日分）で揃える。
//   圏外なら未送信の列に残し、戻ったら送る（checklistMarks.ts）
// - 外せるのは付けた人がその日のうち（管理者はいつでも）。サーバーも同じ規則で確かめる
// - 端末には写し（localStorage）を置いて、開いたときすぐ出す
import { serverIso, serverNow } from '../utils/clock.js'
import { RESTORE_DAYS } from './useTasks.js'
import { reactive, computed } from 'vue'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { localDateKey } from '../utils/localDate.js'
import { deviceName, actorId, isMeId } from './useDeviceId.js'
import { isAdmin, can } from './useAuth.js'
import { loadChecklistsFromD1, saveChecklistToD1, saveClosedToD1, saveMarkToD1 } from './useStore.js'
import { runKey, checklistsOn, dayRun, dayChecklist, carriedSlots, nextFreeDays } from '../services/checklistSchedule.js'
import { isRecord } from './configShape.js'
import { EVERY, forgetSending, markKey, pulled, readMark, refused, sent, startSending, unsent, type MarkReq } from './checklistMarks.js'
import { setMarkResultHook } from './storeQueue.js'
import { validClosed, type ClosedDays } from '../../../shared/closedDays.js'

/** 定期・チェック表の1件。サーバーの形をそのまま持ち、知らない列も送り返す（中の値は読むところで確かめる） */
export interface Checklist { id: string, [k: string]: unknown }
/** 1日（1回）分の記録。runKey(表, 日, 回) で引く */
export type ChecklistRun = Record<string, unknown>
/** 画面から渡す表（id は文字で持っている） */
type ChecklistLike = Record<string, unknown>
/** 保存するときに画面から渡す中身 */
export interface ChecklistFields {
  id?: string | null
  name?: unknown
  repeat?: unknown
  repeatDays?: unknown
  startDate?: string
  dueTimes?: readonly unknown[]
  items?: readonly { id?: unknown, text?: unknown }[]
  [k: string]: unknown
}
/** 送り直しの競合（サーバーが今の表を返した） */
class ChecklistConflictError extends Error {
  code = 'checklist_conflict'
}

/** 店の休業日（0068）。定期の「どの日に出すか」が読めるよう、読んだ表の全部に同じ物を付ける */
export type Closed = ClosedDays & { updatedAt: string | null }
const _noClosed = (): Closed => ({ week: [], dates: [], updatedAt: null })
let _closed: Closed = _noClosed()
const _toClosed = (v: unknown): Closed => (validClosed(v) ? { week: v.week, dates: v.dates, updatedAt: 'updatedAt' in v && typeof v.updatedAt === 'string' ? v.updatedAt : null } : _noClosed())

// 端末の写し・サーバーの答えは unknown で受ける。id の無い表は落とす
const _lists = (v: unknown): Checklist[] => {
  const list: unknown[] = Array.isArray(v) ? v : []
  return list.filter(isRecord).filter(x => x.id).map(x => ({ ...x, id: String(x.id), closed: _closed }))
}
const _str = (v: unknown): string => (typeof v === 'string' ? v : '')

export { EVERY }
export const CL_NAME_MAX = 60
export const CL_ITEM_MAX = 100
export const CL_ITEMS_MAX = 50
export const CL_TIMES_MAX = 8

const _data: { lists: Checklist[], runs: Record<string, ChecklistRun>, closed: Closed } = reactive({ lists: [], runs: {}, closed: _noClosed() })
function _setClosed(v: unknown): void { _closed = _toClosed(v); _data.closed = _closed }

function _runs(v: unknown): Record<string, ChecklistRun> {
  const out: Record<string, ChecklistRun> = {}
  if (isRecord(v)) for (const [k, r] of Object.entries(v)) if (isRecord(r)) out[k] = r
  return out
}
function _load(): void {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(STORAGE_KEYS.checklists) || 'null')
    _setClosed(isRecord(v) ? v.closed : null)
    _data.lists = isRecord(v) ? _lists(v.lists) : []
    _data.runs = isRecord(v) ? _runs(v.runs) : {}
  } catch { _data.lists = []; _data.runs = {} }
}
function _persist(): void {
  try { localStorage.setItem(STORAGE_KEYS.checklists, JSON.stringify({ lists: _data.lists.map(x => ({ ...x, closed: undefined })), runs: _data.runs, closed: _data.closed })) } catch { /* 端末に保存できない・読めないときは諦める */ }
}
_load()

export function resetLocalData(): void {
  extendedTasks.value=false
  taskOptions.value=false
  routineOptions.value=false
  routineEnd.value=false
  routinePlan.value=false
  reminderOk.value=false
  taskStop.value=false
  audioFiles.value=false
  _setClosed(null)
  _data.lists = []; _data.runs = {}
  forgetSending()
  try { localStorage.removeItem(STORAGE_KEYS.checklists) } catch { /* 端末に保存できない・読めないときは諦める */ }
}

const _uid = (p: string): string => p + Date.now().toString(36) + Math.random().toString(36).slice(2, 8)
export const newItemId = (): string => _uid('i_')
const _now = (): string => serverIso()

/** 使っている表（消したものは除く） */
export const checklists = computed(() => _data.lists.filter(x => !x.deletedAt))
export const closedDays = computed(() => _data.closed)
export const checklistRuns = computed(() => _data.runs)
/** その日に出す表。消した表は、✓の記録が残っていても出さない（直すことも✓もできない行がホームに残っていた・User 2026-12-24） */
export function checklistsForDay(date: string) { return checklistsOn(checklists.value, _data.runs, date) }
export function runOf(cl: unknown, date: string, slot = '') { return dayRun(cl, _data.runs, date, slot) }
export function dayOf(cl: unknown, date: string) { return dayChecklist(cl, _data.runs, date) }

export async function pullChecklists(): Promise<boolean> {
  const r = await loadChecklistsFromD1()
  if (!notePull('checklists', isRecord(r) && !!r.ok) || !isRecord(r)) return false
  extendedTasks.value=r.extendedTasks===true
  taskOptions.value=r.taskOptions===true
  routineOptions.value=r.routineOptions===true
  routineEnd.value=r.routineEnd===true
  routinePlan.value=r.routinePlan===true
  reminderOk.value=r.reminders===true
  taskStop.value=r.taskStop===true
  audioFiles.value=r.audioFiles===true
  _setClosed(r.closed)
  _data.lists = _lists(r.checklists)
  const runs = { ..._data.runs }
  const got: unknown[] = Array.isArray(r.runs) ? r.runs : []
  for (const x of got.filter(isRecord)) if (x.checklistId && x.date) { const k = runKey(x.checklistId, x.date, String(x.slot ?? '')); runs[k] = pulled(k, x, runs[k]) }
  _data.runs = runs
  _persist()
  return true
}

// ── 表を作る（やることを作れる人）・直す（作った人と管理者）──
export const canEditChecklists = computed(() => can('task.create'))
export function canEditChecklist(cl: ChecklistLike | null | undefined): boolean { return !!cl && (isAdmin.value || isMeId(cl.createdById)) }

/** 中身を直せるか（作った人・管理者・他の人の業務の編集を許された人。止める・終える・消すは canEditChecklist） */
export function canReviseChecklist(cl: ChecklistLike | null | undefined): boolean { return canEditChecklist(cl) || (!!cl && routineEnd.value && can('task.editOthers')) }

/**
 * 保存。繰り返し（種類・曜日・日）を変えたら、予定を数え始める日を今日にする（過去の「手つかず」を作り直さない）。
 * 先の日（startDate > 今日）を渡したら、繰り返しもその日から
 * 返すのは保存した表。届かなければ投げる（画面で知らせる）
 */
/** 時刻（HH:MM だけ・重ならず・早い順・上限まで） */
const _cleanTimes = (v: ChecklistFields['dueTimes']): string[] =>
  [...new Set((v ?? []).filter((t): t is string => typeof t === 'string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(t)))].sort().slice(0, CL_TIMES_MAX)
/** 項目（文面を整えて、空は落とし、上限まで） */
const _cleanItems = (v: ChecklistFields['items']) =>
  (v ?? []).map(x => ({ id: x.id || newItemId(), text: String(x.text ?? '').trim().slice(0, CL_ITEM_MAX) })).filter(x => x.text).slice(0, CL_ITEMS_MAX)

/** 始まりの日。繰り返しは、先の日を選んで作ったらその日から（追加の画面で日付を選んだとき・2026-11-09 触診）。それ以外は今まで通り */
function _startDateOf(fields: ChecklistFields, prev: Checklist | null): unknown {
  const today = localDateKey()
  if (fields.repeat === 'none') return fields.startDate || today
  if (fields.startDate && fields.startDate > today) return fields.startDate
  const schedChanged = !prev || prev.repeat !== fields.repeat || (prev.repeatDays ?? null) !== (fields.repeatDays ?? null)
  return schedChanged || !prev ? today : prev.startDate
}

export async function saveChecklist(fields: ChecklistFields): Promise<Checklist> {
  const prev = fields.id ? _data.lists.find(x => x.id === fields.id) : null
  if (prev ? !canReviseChecklist(prev) : !canEditChecklists.value) throw new Error(prev ? 'このチェック表を直すのは、作った人と管理者だけです' : 'チェック表・繰り返しを作る権限がありません')
  const cl: Checklist = {
    ...(prev ?? {}),
    ...fields,
    id: prev?.id ?? _uid('cl_'),
    name: String(fields.name ?? '').trim().slice(0, CL_NAME_MAX),
    dueTimes: _cleanTimes(fields.dueTimes),
    items: _cleanItems(fields.items),
    startDate: _startDateOf(fields, prev ?? null),
    createdBy: prev?.createdBy ?? (deviceName.value || ''), createdById: prev?.createdById ?? actorId(),
    updatedAt: _now(),
  }
  if (!cl.name) throw new Error('名前を入れてください')   // 項目なし＝押せば済む1件
  return _send(cl, prev)
}
async function _send(cl: Checklist, prev: Checklist | null | undefined): Promise<Checklist> {
  const i = _data.lists.findIndex(x => x.id === cl.id)
  if (i >= 0) _data.lists.splice(i, 1, cl); else _data.lists.push(cl)
  _persist()
  let r: unknown
  try {
    // 前に見ていた版（CLOCK-001）。その間に他の人が直していたら、サーバーは上書きせず今の表を返す
    r = await saveChecklistToD1({ ...cl, baseUpdatedAt: prev?.updatedAt ?? null })
  } catch (e) {
    const j = _data.lists.findIndex(x => x.id === cl.id)
    if (prev) _data.lists.splice(j, 1, prev); else if (j >= 0) _data.lists.splice(j, 1)
    _persist()
    throw e
  }
  const saved = isRecord(r) && isRecord(r.checklist) ? _lists([r.checklist])[0] : undefined
  if (saved) { const j = _data.lists.findIndex(x => x.id === cl.id); if (j >= 0) _data.lists.splice(j, 1, saved) }
  _persist()
  if (isRecord(r) && r.conflict) {
    throw new ChecklistConflictError('ほかの人が先に直していました。今の内容にしました。もう一度直してください')
  }
  return saved ?? cl
}
/** 持ち越している回（前の日の分・まだ済んでいない） */
export function carriedRoutines(today: string) { return carriedSlots(_data.lists, _data.runs, today) }
/** 1日だけ直せる、これからの予定の日 */
export function editableDays(id: string, today: string) { return nextFreeDays(_data.lists.find(x => x.id === id), _data.runs, today) }

/** 定期を1日だけ直す。サーバーが元の定期のその日を休みにし、同じ日に1回だけの表を作る（両方か、どちらもしないか） */
export async function saveChecklistOnce(id: string, onlyDate: string, fields: ChecklistFields): Promise<void> {
  const prev = _data.lists.find(x => x.id === id)
  if (!prev || !canReviseChecklist(prev)) throw new Error('この繰り返しを編集できるのは、作った人と管理者だけです')
  const r = await saveChecklistToD1({ ...fields, id, onlyDate, onceId: _uid('cl_'), baseUpdatedAt: prev.updatedAt ?? null })
  _take(r, 'once')
}
/** サーバーが返した2つの表（元の定期と、新しく作った表）を手元に入れる */
function _take(r: unknown, made: string): void {
  if (!isRecord(r)) throw new Error('保存できませんでした')
  for (const cl of _lists([r.checklist, r[made]])) {
    const i = _data.lists.findIndex(x => x.id === cl.id)
    if (i >= 0) _data.lists.splice(i, 1, cl); else _data.lists.push(cl)
  }
  _persist()
  if (r.conflict) throw new ChecklistConflictError('ほかの人が先に直していました。今の内容にしました。もう一度直してください')
}
/** 定期を「この日から」変える。サーバーが元の定期を前の日で終わりにし、その日から新しい定期を始める（両方か、どちらもしないか） */
export async function saveChecklistFrom(id: string, fromDate: string, fields: ChecklistFields): Promise<void> {
  const prev = _data.lists.find(x => x.id === id)
  if (!prev || !canReviseChecklist(prev)) throw new Error('この繰り返しを編集できるのは、作った人と管理者だけです')
  _take(await saveChecklistToD1({ ...fields, id, fromDate, nextId: _uid('cl_'), baseUpdatedAt: prev.updatedAt ?? null }), 'next')
}
/** 店の休業日を変える（管理者） */
export async function saveClosedDays(next: ClosedDays): Promise<void> {
  const r = await saveClosedToD1({ ...next, baseUpdatedAt: _data.closed.updatedAt })
  if (!isRecord(r) || !validClosed(r.closed)) throw new Error('保存できませんでした')
  _setClosed(r.closed)
  _data.lists = _lists(_data.lists)
  _persist()
  if (r.conflict) throw new ChecklistConflictError('ほかの人が先に変えていました。今の休業日にしました。もう一度変えてください')
}
export async function saveBreaks(cl:Checklist,breaks:[string,string][]){
  const prev=_data.lists.find(x=>x.id===cl.id)
  if(!prev||!canEditChecklist(prev)||cl.updatedAt!==prev.updatedAt) throw new Error('最新の内容を確認してください')
  return _send({...prev,breaks,updatedAt:_now()},prev)
}
export function setChecklistPaused(id: string, paused: unknown): Promise<Checklist> {
  const prev = _data.lists.find(x => x.id === id)
  if (!prev || !canEditChecklist(prev)) return Promise.reject(new Error('この繰り返しを編集できるのは、作った人と管理者だけです'))
  return _send({ ...prev, paused: !!paused, updatedAt: _now() }, prev)
}
/** 終了日（'' で取り消し）・担当者のスキップの許可・担当の人だけを変える（UX-001） */
export function setRoutineOption(id: string, fields: { endDate?: string, allowSkip?: boolean, onClosed?: boolean, assign?: string, assigneeId?: string | null, assigneeName?: string | null }): Promise<Checklist> {
  const prev = _data.lists.find(x => x.id === id)
  if (!prev || !canEditChecklist(prev)) return Promise.reject(new Error('この繰り返しを編集できるのは、作った人と管理者だけです'))
  return _send({ ...prev, ...fields, updatedAt: _now() }, prev)
}
/** 項目だけを入れ替える（チェック表を付ける・替える。UX-001） */
export function setChecklistItems(id: string, items: readonly { id: string, text: string }[]): Promise<Checklist> {
  const prev = _data.lists.find(x => x.id === id)
  if (!prev || !canReviseChecklist(prev)) return Promise.reject(new Error('この繰り返しを編集できるのは、作った人と管理者だけです'))
  return _send({ ...prev, items: _cleanItems(items), updatedAt: _now() }, prev)
}
export function removeChecklist(id: string): Promise<Checklist> {
  const prev = _data.lists.find(x => x.id === id)
  if (!prev || !canEditChecklist(prev)) return Promise.reject(new Error('この繰り返しを削除できるのは、作った人と管理者だけです'))
  return _send({ ...prev, deletedAt: _now(), updatedAt: _now() }, prev)
}

// ── 消した表（業務管理の「削除済み」・UX-05）。30日のうちは、作った人と管理者が元に戻せる。記録と添付も残っている ──
export const deletedChecklists = computed(() => _data.lists.filter(x => typeof x.deletedAt === 'string' && serverNow() - Date.parse(x.deletedAt) <= RESTORE_DAYS * 86400_000))
export function restoreChecklist(id: string): Promise<Checklist> {
  const prev = _data.lists.find(x => x.id === id)
  if (!prev?.deletedAt || !canEditChecklist(prev)) return Promise.reject(new Error('元に戻せるのは、作った人と管理者だけです'))
  return _send({ ...prev, deletedAt: null, updatedAt: _now() }, prev)
}

// ── ✓ ──
const _dayOf = (iso: unknown): string => (typeof iso === 'string' || typeof iso === 'number' ? (iso ? localDateKey(new Date(iso)) : '') : '')
/** この表に✓を付けられるか（担当の人がいれば担当と管理者） */
export function canMarkChecklist(cl: ChecklistLike | null | undefined): boolean {
  if (!cl || cl.deletedAt) return false
  return cl.assign !== 'person' || isAdmin.value || isMeId(cl.assigneeId)
}
/** この回をスキップできるか（担当者のスキップを止めた表は管理者だけ） */
export function canSkipRun(cl: ChecklistLike | null | undefined): boolean {
  return routineEnd.value && canMarkChecklist(cl) && (cl?.allowSkip !== false || isAdmin.value)
}
/** 付いている印を外せるか（付けた人がその日のうち・管理者はいつでも） */
export function canUnmark(mark: unknown): boolean {
  if (!isRecord(mark)) return true
  return isAdmin.value || (isMeId(mark.byId) && _dayOf(mark.at) === localDateKey())
}

/**
 * 項目に✓（'done'）・今日はなし（'skip'）・外す（null）。slot は回（'HH:MM'。時刻なしは ''）
 * 項目に EVERY（'*'）を渡すと、まだの項目をまとめて見送る・見送った印をまとめて外す（スキップ・UX-001）
 * 圏外・サーバーの不具合なら未送信として端末に残る。断られたら投げる（画面で知らせる）
 */
export async function markChecklistItem(cl: ChecklistLike, { date, slot }: { date: string, slot: string }, itemId: string, state: string | null, reason = ''): Promise<void> {
  if (date > localDateKey()) throw new Error('その日になってから✓を付けてください')
  if (!canMarkChecklist(cl)) throw new Error('この繰り返しに✓を付けられるのは、担当の人と管理者だけです')
  const id = _str(cl.id)
  const key = runKey(id, date, slot)
  const before = _data.runs[key]
  const items: unknown[] = Array.isArray(before?.items) && before.items.length ? before.items : Array.isArray(cl.items) ? cl.items : []
  const item = items.filter(isRecord).find(x => x.id === itemId)
  const req: MarkReq = {
    id, date, slot, itemId, state, reason, by: deviceName.value || '', byId: actorId(), at: _now(),
    label: [cl.name, item?.text].filter(Boolean).join('・'),
  }
  const { sending, run } = startSending(req, { ...before, checklistId: id, date, slot, items, updatedAt: _now() })
  _putRun(key, run)
  try {
    const r = await saveMarkToD1(req)
    if (r.rejected) throw new Error(r.rejected.message)
    _putRun(key, sent(sending, _data.runs[key], _runIn(r.result, req)))
  } catch (e) {
    _putRun(key, unsent(sending, _data.runs[key], !!before))
    throw e
  } finally { _persist() }
}
function _putRun(key: string, run: ChecklistRun | undefined): void {
  const runs = { ..._data.runs }
  if (run) runs[key] = run; else delete runs[key]
  _data.runs = runs
}
/** 答えの中の、その回の記録 */
const _runIn = (result: unknown, q: MarkReq): ChecklistRun | null =>
  (isRecord(result) && isRecord(result.run) ? { ...result.run, checklistId: q.id, date: q.date, slot: q.slot } : null)

// 未送信だった✓を送り直した結果。断られたら外して、サーバーの記録にそろえる（知らせは上の帯）
setMarkResultHook((payload, result, rejected) => {
  const q = readMark(payload)
  if (!q) return
  const key = markKey(q), now = _data.runs[key], got = _runIn(result, q)
  if (rejected) { _putRun(key, refused(q, now)); void pullChecklists() }
  else if (got) _putRun(key, pulled(key, got, now))
  _persist()
})
