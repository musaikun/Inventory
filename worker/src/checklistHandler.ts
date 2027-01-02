import {onBreak,validBreaks} from '../../shared/routineBreaks.js'
import {specialMonth} from '../../shared/monthRules.js'
// 毎日のチェック（中の項目＋繰り返し＋1日に何回も・User決定 2026-10-19・migration 0030・モック docs/mocks/journal-checklist-v3.html）。
//
// - ひな形（checklists）は店ごと。作るのは「やることを作る」を持つ人（ルーター）、直す・消すのは作った人と管理者（2026-11-05）
// - ルーティン（2026-10-22）: 中の項目は任意。項目なし＝押せば済む1件（印の項目 id は '_'）
// - 日・回ごとの✓（checklist_runs）は、その回の最初の✓でひな形の項目を写して作る。回は 'HH:MM'（時刻なしは ''）。あとで表を直しても、その日の記録は崩れない
// - ✓・「今日はなし」の時刻はサーバーが刻む（端末の時計は使わない）。外せるのは付けた人がその日のうち（管理者はいつでも）
// - 印は端末どうしで上書きし合わないよう、読んだ marks_json が変わっていたら読み直す（やることの「全員」の印と同じ）
import { dayJst } from './taskWrite.js'
import { checklistChange, logStatements, batchWithLog } from './changeLog.js'
import { CLOCK_TOLERANCE_MS, clampClientIso } from './workerUtils.js'
import { serverUpdatedAt } from './taskPatch.js'
import { utcDateKey } from '../../shared/dateKey.js'
import { getField } from './unknownField.js'
import { loadClosed, type ClosedView } from './storeClosed.js'
import type { ChecklistRow, ChecklistRunRow } from './d1Rows.js'

export const CL_REPEAT = ['none', 'daily', 'weekly', 'monthly'] as const
export const CL_NAME_MAX = 60
export const CL_ITEM_MAX = 100
export const CL_ITEMS_MAX = 50
export const CL_REASON_MAX = 100
export const CL_TIMES_MAX = 8

const _ID = /^[\w-]{1,64}$/
const _DATE = /^\d{4}-\d{2}-\d{2}$/
const _TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const _now = (): string => new Date().toISOString()
const _short = (v: unknown, n: number): string => (typeof v === 'string' ? v.trim().slice(0, n) : '')
const _iso = (v: unknown): string | null => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null)
const _json = (s: string | null | undefined, fallback: unknown): unknown => { try { const v: unknown = JSON.parse(s ?? ''); return v ?? fallback } catch { return fallback } }
/** 記録の印（項目 id → 印）。印の中身は保存されたままの JSON */
type Marks = Record<string, unknown>
const _isMarks = (v: unknown): v is Marks => typeof v === 'object' && v !== null && !Array.isArray(v)
// 記録の印は { 項目 id: 印 } の形。配列や数なら、印は無いものとして読む（配列だと書いた印が JSON に残らず、数だと書けずに落ちていた）
const _marks = (s: string | null | undefined): Marks => { const v = _json(s, {}); return _isMarks(v) ? v : {} }
// 項目 id は端末が決める（[\w-]+）ので constructor・__proto__ も来うる。Object の項目を印と読まず、__proto__ も印として書く（BUG-007）
const _markOf = (marks: Marks, id: string): unknown => (Object.hasOwn(marks, id) ? marks[id] : undefined)
const _setMark = (marks: Marks, id: string, m: unknown): void => {
  Object.defineProperty(marks, id, { value: m, enumerable: true, writable: true, configurable: true })
}

export interface ChecklistItem { id: string, text: string }

/** 項目: [{ id, text }]。空の文面・重なった id は捨てる */
export function cleanItems(v: unknown): ChecklistItem[] {
  if (!Array.isArray(v)) return []
  const seen = new Set<string>(), out: ChecklistItem[] = []
  for (const x of v) {
    const xid = getField(x, 'id')
    const id = typeof xid === 'string' ? xid : ''
    const text = _short(getField(x, 'text'), CL_ITEM_MAX)
    if (!_ID.test(id) || !text || seen.has(id)) continue
    seen.add(id); out.push({ id, text })
    if (out.length >= CL_ITEMS_MAX) break
  }
  return out
}

/** 1日の時刻: 'HH:MM' の配列（カンマ区切りでも）→ 並べて重なりを除いたカンマ区切り。無ければ null */
export function cleanTimes(v: unknown): string | null {
  const list = (Array.isArray(v) ? v : String(v ?? '').split(',')).map((x: unknown) => String(x).trim()).filter(x => _TIME.test(x))
  const out = [...new Set(list)].sort().slice(0, CL_TIMES_MAX)
  return out.length ? out.join(',') : null
}

/** 項目なしのルーティンの印に使う項目 id */
export const WHOLE = '_'
/** その回の全部（スキップと、その取り消し） */
export const EVERY = '*'

/** 繰り返しの日: weekly は曜日（0〜6）、monthly は日（1〜31・月末は 'L'）のカンマ区切り。合わなければ null */
export function cleanDays(mode: unknown, v: unknown): string | null {
  if (mode === 'weekly') {
    const days = [...new Set((Array.isArray(v) ? v : String(v ?? '').split(',')).filter((x: unknown) => x !== '' && x != null).map(Number))]
      .filter(n => Number.isInteger(n) && n >= 0 && n <= 6).sort()
    return days.length ? days.join(',') : null
  }
  if (mode === 'monthly') {
    const raw = (Array.isArray(v) ? v : String(v ?? '').split(',')).map((x: unknown) => String(x).trim()).filter(Boolean)
    if (raw.some(specialMonth)) return raw.length===1 ? raw[0] ?? null : null
    const days = [...new Set(raw.filter(x => /^\d{1,2}$/.test(x)).map(Number).filter(n => n >= 1 && n <= 31))].sort((a, b) => a - b)
    const out = [...days.map(String), ...(raw.includes('L') ? ['L'] : [])]
    return out.length ? out.join(',') : null
  }
  return null
}

type Repeat = typeof CL_REPEAT[number]
/** 端末へ返すチェック表 */
export interface ChecklistView {
  id: string, name: string, items: ChecklistItem[], repeat: Repeat, repeatDays: string | null,
  startDate: string, dueTimes: string[], assign: 'person' | 'anyone', assigneeId: string | null, assigneeName: string | null,
  breaks?: unknown, carryFrom: string | null, endDate: string | null, allowSkip: boolean, onClosed: boolean, paused: boolean, createdBy: string, createdById: string, createdAt: string, updatedAt: string, deletedAt: string | null,
}
/** 端末へ返す1回の記録 */
export interface ChecklistRunView {
  checklistId: string, date: string, slot: string, items: ChecklistItem[], marks: unknown, updatedAt?: string,
}
const _list = (r: Omit<ChecklistRow, 'shop_code'>): ChecklistView => ({
  id: r.id, name: r.name, items: cleanItems(_json(r.items_json, [])),
  repeat: CL_REPEAT.find(k => k === r.repeat_mode) ?? 'none', repeatDays: r.repeat_days ?? null,
  startDate: r.start_date, dueTimes: r.due_times ? r.due_times.split(',') : [],
  assign: r.assign_mode === 'person' ? 'person' : 'anyone', assigneeId: r.assignee_id ?? null, assigneeName: r.assignee_name ?? null,
  breaks:_json(r.breaks_json,[]), carryFrom: r.carry_from ?? null, endDate: r.end_date ?? null, allowSkip: r.allow_skip !== 0, onClosed: !!r.on_closed, paused: !!r.paused, createdBy: r.created_by ?? '', createdById: r.created_by_id ?? '',
  createdAt: r.created_at, updatedAt: r.updated_at, deletedAt: r.deleted_at ?? null,
})
/** 端末へ返す形（1日だけの変更からも使う） */
export const checklistView = _list
const _run = (r: Pick<ChecklistRunRow, 'checklist_id' | 'run_date' | 'run_slot' | 'items_json' | 'marks_json' | 'updated_at'>): ChecklistRunView => ({
  checklistId: r.checklist_id, date: r.run_date, slot: r.run_slot ?? '', items: cleanItems(_json(r.items_json, [])),
  marks: _json(r.marks_json, {}), updatedAt: r.updated_at,
})

/** 書いた人（ルーターが確かめた人） */
interface Who { id?: string, name?: string | null }
/** POST /store/:code/checklists の本文（端末から・中身は確かめてから使う） */
interface ChecklistBody {
  id?: unknown, name?: unknown, items?: unknown, repeat?: unknown, repeatDays?: unknown, startDate?: unknown, deletedAt?: unknown,
  assign?: unknown, assigneeId?: unknown, assigneeName?: unknown, dueTimes?: unknown, breaks?:unknown, paused?: unknown, carryOver?: unknown, endDate?: unknown, allowSkip?: unknown, onClosed?: unknown,
  baseUpdatedAt?: unknown, updatedAt?: unknown,
}
/** POST …/runs/:date/mark の本文 */
interface MarkBody { slot?: unknown, itemId?: unknown, state?: unknown, reason?: unknown, at?: unknown }
/** 失敗はルーターが _status を HTTP の状態に読み替える */
type ChecklistResult =
  | { _status: number, code?: string, error: string }
  | { ok: true, stale?: true, conflict?: true, created?: boolean, checklist?: ChecklistView, run?: ChecklistRunView }

/**
 * GET /store/:code/checklists?sinceDays=N … 表（消したものは N日以内に消したものだけ）と、N日以内の日の記録
 */
export async function handleChecklistsGet(
  db: D1Database, code: string, sinceDays: unknown,
): Promise<{ ok: true, extendedTasks:true, taskOptions:true, routineOptions:true, routineEnd:true, routinePlan:true, reminders:true, taskStop:true, audioFiles:true, closed: ClosedView, checklists: ChecklistView[], runs: ChecklistRunView[] }> {
  const n = Math.min(Math.max(Number(sinceDays) || 120, 1), 400)
  const since = utcDateKey(Date.now() - n * 86400_000)
  const lists = (await db.prepare(`
    SELECT * FROM checklists WHERE shop_code = ? AND (deleted_at IS NULL OR updated_at >= ?) ORDER BY created_at LIMIT 500
  `).bind(code, since).all<ChecklistRow>()).results ?? []
  const runs = (await db.prepare(`
    SELECT checklist_id, run_date, run_slot, items_json, marks_json, updated_at FROM checklist_runs
    WHERE shop_code = ? AND run_date >= ? ORDER BY run_date DESC LIMIT 5000
  `).bind(code, since).all<Pick<ChecklistRunRow, 'checklist_id' | 'run_date' | 'run_slot' | 'items_json' | 'marks_json' | 'updated_at'>>()).results ?? []
  return { ok: true, extendedTasks:true, taskOptions:true, routineOptions:true, routineEnd:true, routinePlan:true, reminders:true, taskStop:true, audioFiles:true, closed: await loadClosed(db, code), checklists: lists.map(_list), runs: runs.map(_run) }
}

type Bad = { _status: number, code?: string, error: string }
const _bad = (error: string): Bad => ({ _status: 400, code: 'invalid_checklist', error })

/** 表の中身（名前・項目・繰り返し・始める日・担当）を確かめる。合わなければ断る応答 */
function _upsertFields(body: ChecklistBody) {
  const id = typeof body.id === 'string' ? body.id : ''
  const name = _short(body.name, CL_NAME_MAX)
  const repeat = CL_REPEAT.find(k => k === body.repeat) ?? 'none'
  const repeatDays = cleanDays(repeat, body.repeatDays)
  const startDate = typeof body.startDate === 'string' && _DATE.test(body.startDate) ? body.startDate : ''
  if (!_ID.test(id) || !name || !startDate) return _bad('繰り返しの内容が正しくありません（名前を入れてください）')
  if ((repeat === 'weekly' || repeat === 'monthly') && !repeatDays) return _bad('繰り返す曜日・日を選んでください')
  const assign = body.assign === 'person' ? 'person' : 'anyone'
  const assigneeId = assign === 'person' ? (_short(body.assigneeId, 64) || null) : null
  if (assign === 'person' && !assigneeId) return _bad('担当の人を選んでください')
  return { id, name, items: cleanItems(body.items), repeat, repeatDays, startDate, deletedAt: _iso(body.deletedAt), assign, assigneeId }
}

/**
 * スタッフが直せる・消せるのは自分が作ったものだけ（作るのは誰でも・User決定 2026-11-05）。
 * 他の人の業務の編集を許された人は、直すだけ（消す・止める・終えるはできない・UX-001）
 */
function _mayChange(prev: ChecklistRow, body: ChecklistBody, deletedAt: string | null, who: Who, { admin, editOthers }: { admin: boolean, editOthers: boolean }): boolean {
  if (admin || prev.created_by_id === who.id) return true
  const sameEnd = body.endDate === undefined || (body.endDate || null) === (prev.end_date ?? null)
  return editOthers && !prev.deleted_at && !deletedAt && !!prev.paused === !!body.paused && sameEnd
}

/**
 * 順番はサーバーの時計（CLOCK-001）。前に見ていた版（baseUpdatedAt）を送ってくる端末は、その間に他の人が直していたら
 * 上書きせず今の表を返す（黙って消さない）。送ってこない古い端末は、端末の時刻（未来すぎれば今）で比べる
 */
function _staleUpsert(prev: ChecklistRow, body: ChecklistBody, nowIso: string): ChecklistResult | null {
  if ('baseUpdatedAt' in body) {
    return (body.baseUpdatedAt ?? null) !== prev.updated_at ? { ok: true, stale: true, conflict: true, checklist: _list(prev) } : null
  }
  return prev.updated_at > clampClientIso(body.updatedAt ?? nowIso) ? { ok: true, stale: true } : null
}

/** 送らない端末は前のまま: 送ってこなければ prev、送ってきたら sent から */
const _keep = <T>(sent: unknown, prev: T, fromSent: () => T): T => (sent === undefined ? prev : fromSent())

/** 休止・持ち越し・終了日・休業日・スキップの許可（送らない端末は前のまま・1回だけの表は持たない）。合わなければ断る応答 */
function _routineFields(body: ChecklistBody, prev: ChecklistRow | null, repeat: Repeat, nowIso: string) {
  const { breaks, endDate } = body
  if (breaks !== undefined && !validBreaks(breaks)) return { _status: 400, error: '休止期間を確認してください' }
  if (typeof endDate === 'string' && endDate && !_DATE.test(endDate)) return _bad('終了日を確認してください')
  const once = repeat === 'none'
  return {
    breaks_json: _keep(breaks, prev?.breaks_json ?? null, () => (Array.isArray(breaks) && breaks.length ? JSON.stringify(breaks) : null)),
    // 持ち越し（UX-001）: 入れた日からの回だけ
    carry_from: once ? null : _keep(body.carryOver, prev?.carry_from ?? null, () => (body.carryOver === true ? prev?.carry_from ?? dayJst(nowIso) : null)),
    end_date: once ? null : _keep(endDate, prev?.end_date ?? null, () => (typeof endDate === 'string' && endDate ? endDate : null)),
    on_closed: _keep(body.onClosed, prev?.on_closed ?? 0, () => (body.onClosed === true ? 1 : 0)),   // 店の休業日にも出す（0068）
    allow_skip: _keep(body.allowSkip, prev?.allow_skip ?? 1, () => (body.allowSkip === false ? 0 : 1)),
  }
}

type ListRow = Omit<ChecklistRow, 'shop_code'>
/** 表を書く文（読んだ版のままのときだけ上書きする） */
function _upsertStatement(db: D1Database, code: string, row: ListRow, prevUpdatedAt: string): D1PreparedStatement {
  return db.prepare(`
    INSERT INTO checklists (id, shop_code, name, items_json, repeat_mode, repeat_days, start_date, due_times,
      assign_mode, assignee_id, assignee_name, paused, created_by, created_by_id, created_at, updated_at, deleted_at, breaks_json, carry_from, end_date, allow_skip, on_closed)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      name = excluded.name, items_json = excluded.items_json, repeat_mode = excluded.repeat_mode, repeat_days = excluded.repeat_days,
      start_date = excluded.start_date, due_times = excluded.due_times, assign_mode = excluded.assign_mode,
      assignee_id = excluded.assignee_id, assignee_name = excluded.assignee_name, paused = excluded.paused, breaks_json = excluded.breaks_json, carry_from = excluded.carry_from,
      end_date = excluded.end_date, allow_skip = excluded.allow_skip, on_closed = excluded.on_closed,
      updated_at = excluded.updated_at, deleted_at = excluded.deleted_at
    WHERE checklists.shop_code = excluded.shop_code AND checklists.updated_at = ?
  `).bind(row.id, code, row.name, row.items_json, row.repeat_mode, row.repeat_days, row.start_date, row.due_times,
    row.assign_mode, row.assignee_id, row.assignee_name, row.paused, row.created_by, row.created_by_id,
    row.created_at, row.updated_at, row.deleted_at, row.breaks_json, row.carry_from, row.end_date, row.allow_skip, row.on_closed, prevUpdatedAt)
}

/** 作った人・作った時刻は前の表のまま（新しく作るときだけ刻む） */
function _origin(prev: ChecklistRow | null, who: Who, updatedAt: string): Pick<ListRow, 'created_by' | 'created_by_id' | 'created_at'> {
  if (prev) return { created_by: prev.created_by, created_by_id: prev.created_by_id, created_at: prev.created_at }
  return { created_by: _short(who.name, 40), created_by_id: _short(who.id, 64), created_at: updatedAt }
}

/** 確かめた中身を表の行の列へ */
function _fieldsRow(f: Exclude<ReturnType<typeof _upsertFields>, Bad>, body: ChecklistBody): Pick<ListRow, 'id' | 'name' | 'items_json' | 'repeat_mode' | 'repeat_days' | 'start_date' | 'due_times' | 'assign_mode' | 'assignee_id' | 'assignee_name' | 'paused'> {
  return {
    id: f.id, name: f.name, items_json: JSON.stringify(f.items), repeat_mode: f.repeat, repeat_days: f.repeatDays, start_date: f.startDate,
    due_times: cleanTimes(body.dueTimes),
    assign_mode: f.assign, assignee_id: f.assigneeId, assignee_name: f.assign === 'person' ? (_short(body.assigneeName, 40) || null) : null,
    paused: body.paused ? 1 : 0,
  }
}

/** 読んでから書くまでに他の人が書いた（読んだ版のままでない）: 今の表を返して知らせる */
async function _conflictView(db: D1Database, code: string, id: string): Promise<ChecklistResult> {
  const cur = await db.prepare('SELECT * FROM checklists WHERE id = ? AND shop_code = ?').bind(id, code).first<ChecklistRow>()
  return { ok: true, stale: true, conflict: true, ...(cur ? { checklist: _list(cur) } : {}) }
}

interface PrevCtx { code: string, id: string, body: ChecklistBody, deletedAt: string | null, who: Who, admin: boolean, editOthers: boolean, nowIso: string }
/** 前の表を読んで、直してよいか・遅れた書き込みでないかを見る */
async function _readPrev(db: D1Database, { code, id, body, deletedAt, who, admin, editOthers, nowIso }: PrevCtx): Promise<{ prev: ChecklistRow | null } | ChecklistResult> {
  const prev = await db.prepare('SELECT * FROM checklists WHERE id = ?').bind(id).first<ChecklistRow>()
  if (!prev) return { prev: null }
  if (prev.shop_code !== code) return { _status: 404, error: '見つかりません' }   // 他店舗のIDは存在を漏らさない
  if (!_mayChange(prev, body, deletedAt, who, { admin, editOthers })) {
    return { _status: 403, code: 'checklist_forbidden', error: 'このチェック表を直す・消すのは、作った人と管理者だけです' }
  }
  return _staleUpsert(prev, body, nowIso) ?? { prev }
}

/**
 * POST /store/:code/checklists … 表を作る・直す・お休み・消す（管理者だけ・ルーターで確かめる）
 * @param {{ id: string, name: string }} who 作った人（新しく作るときだけ刻む）
 */
export async function handleChecklistUpsert(
  db: D1Database, code: string, body: ChecklistBody = {}, who: Who = {}, { admin = true, editOthers = false }: { admin?: boolean, editOthers?: boolean } = {},
): Promise<ChecklistResult> {
  const f = _upsertFields(body)
  if ('error' in f) return f
  const { id, deletedAt } = f
  const nowIso = _now()
  const read = await _readPrev(db, { code, id, body, deletedAt, who, admin, editOthers, nowIso })
  if (!('prev' in read)) return read
  const { prev } = read
  const updatedAt = serverUpdatedAt(prev?.updated_at, nowIso)
  const routine = _routineFields(body, prev, f.repeat, nowIso)
  if ('error' in routine) return routine
  const row: ListRow = {
    ..._fieldsRow(f, body), ...routine,
    ..._origin(prev, who, updatedAt), updated_at: updatedAt,
    // 消した時刻もサーバーの時計。もう消してあれば、その時刻のまま
    deleted_at: deletedAt ? (prev?.deleted_at || nowIso) : null,
  }
  return _writeList(db, code, who, prev, row)
}

/** 表を書く。変更の記録は同じ batch（DATA-001）で、この版が書けたときだけ足す */
async function _writeList(db: D1Database, code: string, who: Who, prev: ChecklistRow | null, row: ListRow): Promise<ChecklistResult> {
  const ch = checklistChange(prev, row)
  const logs = ch ? logStatements(db, code, who, [{ target: 'checklist', targetId: row.id, ...ch }], { guard: { sql: 'SELECT 1 FROM checklists WHERE id = ? AND shop_code = ? AND updated_at = ?', binds: [row.id, code, row.updated_at] } }) : []
  const [res] = await batchWithLog(db, _upsertStatement(db, code, row, prev?.updated_at ?? ''), logs)
  if (prev && (res?.meta?.changes ?? 0) === 0) return _conflictView(db, code, row.id)
  return { ok: true, created: !prev, checklist: _list(row) }
}

type MarkList = Pick<ChecklistRow, 'name' | 'items_json' | 'assign_mode' | 'assignee_id' | 'deleted_at' | 'breaks_json' | 'end_date' | 'allow_skip'>
type MarkState = 'done' | 'skip' | null
/** その回の✓を付ける・外すのに要るもの */
interface MarkCtx {
  code: string, id: string, date: string, slot: string, itemId: string, state: MarkState, reason: string,
  who: Who & { id: string }, admin: boolean, nowIso: string, today: string, cl: MarkList, pressedAt: string,
}

/** 印の中身（✓・飛ばし・外す）を確かめる。合わなければ断る応答 */
function _markRequest(body: MarkBody, who: Who, id: string, date: string): { itemId: string, state: MarkState, slot: string } | Bad {
  const itemId = typeof body.itemId === 'string' ? body.itemId : ''
  const state = body.state === 'done' || body.state === 'skip' ? body.state : null
  const slot = typeof body.slot === 'string' ? body.slot : ''
  if (slot && !_TIME.test(slot)) return { _status: 400, error: '回の時刻が正しくありません' }
  if (!who?.id) return { _status: 400, error: '誰の印か分かりません' }
  if (!_ID.test(id) || !_DATE.test(date) || !(itemId === EVERY || _ID.test(itemId))) return { _status: 400, error: '内容が正しくありません' }
  return { itemId, state, slot }
}

/** 担当・スキップの許可・まとめて見送る理由を見る。断るなら応答、通せば null */
function _markDeny(cl: MarkList, c: Pick<MarkCtx, 'who' | 'state' | 'itemId' | 'reason' | 'admin'>): Bad | null {
  if (cl.assign_mode === 'person' && cl.assignee_id !== c.who.id && !c.admin) {
    return { _status: 403, code: 'checklist_forbidden', error: 'この繰り返しに✓を付けられるのは、担当の人と管理者だけです' }
  }
  if (c.state === 'skip' && cl.allow_skip === 0 && !c.admin) return { _status: 403, code: 'checklist_forbidden', error: 'この繰り返しをスキップできるのは管理者だけです' }
  if (c.itemId === EVERY && (c.state === 'done' || (c.state === 'skip' && !c.reason))) return { _status: 400, error: 'スキップの理由を入れてください' }
  return null
}

/** この回をまとめて見送る（まだの項目だけ）・見送りを取り消す（見送った印だけ）ときの項目。1つだけなら null */
function _everyKeys(c: MarkCtx, items: ChecklistItem[], marks: Marks): string[] | null {
  if (c.itemId !== EVERY) return null
  const keys = items.length ? items.map(x => x.id) : [WHOLE]
  return keys.filter(k => (c.state ? !_markOf(marks, k) : getField(_markOf(marks, k), 's') === 'skip'))
}

/** 同じ印の送り直し（時刻は前のまま） */
const _sameMark = (cur: unknown, c: MarkCtx): boolean => getField(cur, 's') === c.state && getField(cur, 'byId') === c.who.id
  && (c.state === 'done' || (getField(cur, 'reason') ?? '') === c.reason)

/**
 * 印の時刻。圏外で付けて後から届いたものは、押した時刻で残す（届いた時刻は記録帳の at に残る）。
 * 1分以内・読めない・未来・その回の日より前は、これまでどおりサーバーの今
 */
function _pressedAt(v: unknown, date: string, nowIso: string): string {
  const now = Date.parse(nowIso), at = clampClientIso(v, now)
  return now - Date.parse(at) > CLOCK_TOLERANCE_MS && dayJst(at) >= date ? at : nowIso
}
/** 後から届いたとき、先に付いた✓・後から直された印を上書きしない */
const _outdated = (c: MarkCtx, cur: unknown): boolean =>
  !!cur && c.pressedAt !== c.nowIso && (String(getField(cur, 'at') ?? '') > c.pressedAt || (c.state === 'done' && getField(cur, 's') === 'done'))

/** 印を外す・付ける（marks を直す）。'same' は変わらない、Bad は断る */
function _applyMark(c: MarkCtx, marks: Marks, keys: string[], every: boolean): 'same' | 'ok' | Bad {
  const cur = _markOf(marks, keys[0] ?? c.itemId)
  if (_outdated(c, cur)) return 'same'
  if (!c.state) {
    if (!cur) return 'same'
    const at = getField(cur, 'at')
    const others = keys.some(k => getField(_markOf(marks, k), 'byId') !== c.who.id)
    if (!c.admin && (others || dayJst(at ? String(at) : '') !== c.today)) {
      return { _status: 403, code: 'checklist_forbidden', error: '外せるのは、付けた人がその日のうちだけです（それ以降は管理者）' }
    }
    for (const k of keys) delete marks[k]
    return 'ok'
  }
  if (!every && _sameMark(cur, c)) return 'same'
  const reason = c.state === 'skip' ? c.reason : ''
  for (const k of keys) _setMark(marks, k, { s: c.state, by: _short(c.who.name, 40), byId: c.who.id, at: c.pressedAt, ...(reason ? { reason } : {}) })
  return 'ok'
}

/** 記録帳（REC-001 段2）: ✓・飛ばし（理由）・外した。この印が書けたときだけ */
function _markLedger(db: D1Database, c: MarkCtx, { cur, now, itemText, next }: { cur: unknown, now: unknown, itemText: string, next: string }): D1PreparedStatement[] {
  const reasonChange = getField(now, 'reason') || getField(cur, 'reason') ? { reason: [getField(cur, 'reason') ?? null, getField(now, 'reason') ?? null] } : {}
  return logStatements(db, c.code, { id: c.who.id, name: c.who.name }, [{ target: 'checklist', targetId: c.id, action: 'mark',
    changes: {
      mark: [getField(cur, 's') ?? null, getField(now, 's') ?? null], ...reasonChange,
      _name: c.cl.name ?? '', _item: itemText, _date: c.date, ...(c.slot ? { _slot: c.slot } : {}), ...(c.pressedAt !== c.nowIso ? { _at: c.pressedAt } : {}),
    } }], { nowIso: c.nowIso, guard: { sql: `SELECT 1 FROM checklist_runs WHERE shop_code = ? AND checklist_id = ? AND run_date = ? AND run_slot = ? AND marks_json = ? AND updated_at = ?`,
    binds: [c.code, c.id, c.date, c.slot, next, c.nowIso] } })
}

/** その回の記録を書く文（読んだ印のままのときだけ。まだ無ければ項目を写して作る） */
function _runWrite(db: D1Database, c: MarkCtx, run: Pick<ChecklistRunRow, 'marks_json'> | null, items: ChecklistItem[], next: string): D1PreparedStatement {
  if (run) {
    return db.prepare(`UPDATE checklist_runs SET marks_json = ?, updated_at = ?
        WHERE shop_code = ? AND checklist_id = ? AND run_date = ? AND run_slot = ? AND marks_json = ?`)
      .bind(next, c.nowIso, c.code, c.id, c.date, c.slot, run.marks_json)
  }
  return db.prepare(`INSERT INTO checklist_runs (shop_code, checklist_id, run_date, run_slot, items_json, marks_json, updated_at)
        VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`)
    .bind(c.code, c.id, c.date, c.slot, JSON.stringify(items), next, c.nowIso)
}

/** 項目なしのルーティンは、全体を1つの印（'_'）で済ませる */
const _hasItem = (items: ChecklistItem[], itemId: string): boolean => itemId === EVERY || (items.length ? items.some(x => x.id === itemId) : itemId === WHOLE)

/** まだ記録の無い回: お休みの日・終わった後の日には付けない */
function _noRunDay(c: MarkCtx): Bad | null {
  if (onBreak(_json(c.cl.breaks_json, []), c.date)) return { _status: 409, error: 'この日はお休みです' }
  if (c.cl.end_date && c.date > c.cl.end_date) return { _status: 409, error: 'この繰り返しは終了しています' }
  return null
}

/** その回を読んで印を書く1回。ほかの人と同時に書いて負けたら null（読み直す） */
async function _markOnce(db: D1Database, c: MarkCtx): Promise<ChecklistResult | null> {
  const run = await db.prepare('SELECT items_json, marks_json FROM checklist_runs WHERE shop_code = ? AND checklist_id = ? AND run_date = ? AND run_slot = ?')
    .bind(c.code, c.id, c.date, c.slot).first<Pick<ChecklistRunRow, 'items_json' | 'marks_json'>>()
  const closed = run ? null : _noRunDay(c)
  if (closed) return closed
  const items = cleanItems(_json(run ? run.items_json : c.cl.items_json, []))
  if (!_hasItem(items, c.itemId)) return { _status: 404, error: '項目が見つかりません' }
  const marks = run ? _marks(run.marks_json) : {}
  const unchanged: ChecklistResult = { ok: true, run: { checklistId: c.id, date: c.date, slot: c.slot, items, marks } }
  const every = _everyKeys(c, items, marks)
  if (every && !every.length) return unchanged
  const keys = every ?? [c.itemId]
  const cur = _markOf(marks, keys[0] ?? c.itemId)
  const applied = _applyMark(c, marks, keys, !!every)
  if (applied === 'same') return unchanged
  if (applied !== 'ok') return applied
  const next = JSON.stringify(marks)
  const ledger = _markLedger(db, c, {
    cur, now: _markOf(marks, keys[0] ?? c.itemId) ?? null, itemText: every ? '' : items.find(x => x.id === c.itemId)?.text ?? '', next,
  })
  const [r] = await batchWithLog(db, _runWrite(db, c, run, items, next), ledger)
  return r?.meta?.changes === 1 ? { ok: true, run: { checklistId: c.id, date: c.date, slot: c.slot, items, marks, updatedAt: c.nowIso } } : null
}

/**
 * POST /store/:code/checklists/:id/runs/:date/mark … 項目に✓・「今日はなし」・外す
 * body = { slot: 'HH:MM' | '', itemId, state: 'done' | 'skip' | null, reason? }
 * at = { code, id, date }・who = 印を付ける人。body.at は押した時刻（圏外で付けて後から届いたとき・_pressedAt）
 */
export async function handleChecklistMark(
  db: D1Database, { code, id, date }: { code: string, id: string, date: string }, body: MarkBody = {}, who: Who = {},
  { admin = false, nowIso = _now() }: { admin?: boolean, nowIso?: string } = {},
): Promise<ChecklistResult> {
  const req = _markRequest(body, who, id, date)
  if ('error' in req) return req
  const today = dayJst(nowIso)
  if (date > today) return { _status: 403, code: 'checklist_forbidden', error: 'その日になってから✓を付けてください' }
  const cl = await db.prepare('SELECT name, items_json, assign_mode, assignee_id, deleted_at, breaks_json, end_date, allow_skip FROM checklists WHERE id = ? AND shop_code = ?').bind(id, code)
    .first<MarkList>()
  if (!cl || cl.deleted_at) return { _status: 404, error: '見つかりません' }
  const c: MarkCtx = { code, id, date, ...req, reason: _short(body.reason, CL_REASON_MAX), who: { ...who, id: who.id ?? '' }, admin, nowIso, today, cl, pressedAt: _pressedAt(body.at, date, nowIso) }
  const deny = _markDeny(cl, c)
  if (deny) return deny
  for (let i = 0; i < 4; i++) {
    const r = await _markOnce(db, c)
    if (r) return r
  }
  return { _status: 409, error: '同時に✓が付きました。もう一度押してください' }
}
