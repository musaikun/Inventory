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
import { clampClientIso } from './workerUtils.js'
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
const _json = (s: string | null | undefined, fallback: unknown): unknown => { try { const v: unknown = JSON.parse(s ?? ''); return v ?? fallback } catch (_) { return fallback } }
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
interface MarkBody { slot?: unknown, itemId?: unknown, state?: unknown, reason?: unknown }
/** 失敗はルーターが _status を HTTP の状態に読み替える */
type ChecklistResult =
  | { _status: number, code?: string, error: string }
  | { ok: true, stale?: true, conflict?: true, created?: boolean, checklist?: ChecklistView, run?: ChecklistRunView }

/**
 * GET /store/:code/checklists?sinceDays=N … 表（消したものは N日以内に消したものだけ）と、N日以内の日の記録
 */
export async function handleChecklistsGet(
  db: D1Database, code: string, sinceDays: unknown,
): Promise<{ ok: true, extendedTasks:true, taskOptions:true, routineOptions:true, routineEnd:true, routinePlan:true, reminders:true, closed: ClosedView, checklists: ChecklistView[], runs: ChecklistRunView[] }> {
  const n = Math.min(Math.max(Number(sinceDays) || 120, 1), 400)
  const since = utcDateKey(Date.now() - n * 86400_000)
  const lists = (await db.prepare(`
    SELECT * FROM checklists WHERE shop_code = ? AND (deleted_at IS NULL OR updated_at >= ?) ORDER BY created_at LIMIT 500
  `).bind(code, since).all<ChecklistRow>()).results ?? []
  const runs = (await db.prepare(`
    SELECT checklist_id, run_date, run_slot, items_json, marks_json, updated_at FROM checklist_runs
    WHERE shop_code = ? AND run_date >= ? ORDER BY run_date DESC LIMIT 5000
  `).bind(code, since).all<Pick<ChecklistRunRow, 'checklist_id' | 'run_date' | 'run_slot' | 'items_json' | 'marks_json' | 'updated_at'>>()).results ?? []
  return { ok: true, extendedTasks:true, taskOptions:true, routineOptions:true, routineEnd:true, routinePlan:true, reminders:true, closed: await loadClosed(db, code), checklists: lists.map(_list), runs: runs.map(_run) }
}

/**
 * POST /store/:code/checklists … 表を作る・直す・お休み・消す（管理者だけ・ルーターで確かめる）
 * @param {{ id: string, name: string }} who 作った人（新しく作るときだけ刻む）
 */
export async function handleChecklistUpsert(
  db: D1Database, code: string, body: ChecklistBody = {}, who: Who = {}, { admin = true, editOthers = false }: { admin?: boolean, editOthers?: boolean } = {},
): Promise<ChecklistResult> {
  const id = typeof body.id === 'string' ? body.id : ''
  const name = _short(body.name, CL_NAME_MAX)
  const items = cleanItems(body.items)
  const repeat = CL_REPEAT.find(k => k === body.repeat) ?? 'none'
  const repeatDays = cleanDays(repeat, body.repeatDays)
  const startDate = typeof body.startDate === 'string' && _DATE.test(body.startDate) ? body.startDate : ''
  const deletedAt = _iso(body.deletedAt)
  if (!_ID.test(id) || !name || !startDate) {
    return { _status: 400, code: 'invalid_checklist', error: 'ルーティンの内容が正しくありません（名前を入れてください）' }
  }
  if ((repeat === 'weekly' || repeat === 'monthly') && !repeatDays) {
    return { _status: 400, code: 'invalid_checklist', error: '繰り返す曜日・日を選んでください' }
  }
  const assign = body.assign === 'person' ? 'person' : 'anyone'
  const assigneeId = assign === 'person' ? (_short(body.assigneeId, 64) || null) : null
  if (assign === 'person' && !assigneeId) return { _status: 400, code: 'invalid_checklist', error: '担当の人を選んでください' }
  const prev = await db.prepare('SELECT * FROM checklists WHERE id = ?').bind(id).first<ChecklistRow>()
  if (prev && prev.shop_code !== code) return { _status: 404, error: '見つかりません' }   // 他店舗のIDは存在を漏らさない
  // スタッフが直せる・消せるのは自分が作ったものだけ（作るのは誰でも・User決定 2026-11-05）
  // 他の人の業務の編集を許された人は、直すだけ（消す・止める・終えるはできない・UX-001）
  const revise = editOthers && !!prev && !prev.deleted_at && !deletedAt && !!prev.paused === !!body.paused && (body.endDate === undefined || (body.endDate || null) === (prev.end_date ?? null))
  if (prev && !admin && !revise && prev.created_by_id !== who.id) {
    return { _status: 403, code: 'checklist_forbidden', error: 'このチェック表を直す・消すのは、作った人と管理者だけです' }
  }
  // 順番はサーバーの時計（CLOCK-001）。前に見ていた版（baseUpdatedAt）を送ってくる端末は、その間に他の人が直していたら
  // 上書きせず今の表を返す（黙って消さない）。送ってこない古い端末は、端末の時刻（未来すぎれば今）で比べる
  const nowIso = _now()
  if (prev && 'baseUpdatedAt' in body) {
    if ((body.baseUpdatedAt ?? null) !== prev.updated_at) return { ok: true, stale: true, conflict: true, checklist: _list(prev) }
  } else if (prev && prev.updated_at > clampClientIso(body.updatedAt ?? nowIso)) {
    return { ok: true, stale: true }
  }
  const updatedAt = serverUpdatedAt(prev?.updated_at, nowIso)
  // 消した時刻もサーバーの時計。もう消してあれば、その時刻のまま
  if(body.breaks!==undefined&&!validBreaks(body.breaks)) return {_status:400,error:'休止期間を確認してください'}
  const pauses=body.breaks===undefined?prev?.breaks_json??null:body.breaks.length?JSON.stringify(body.breaks):null
  const deletedAtS = deletedAt ? (prev?.deleted_at || nowIso) : null
  // 持ち越し（UX-001）: 入れた日からの回だけ。送らない端末は前のまま。1回だけの表は持たない
  const carry = repeat === 'none' ? null : body.carryOver === undefined ? prev?.carry_from ?? null : body.carryOver === true ? prev?.carry_from ?? dayJst(nowIso) : null
  // 終了日・スキップの許可（UX-001）: 送らない端末は前のまま
  if (typeof body.endDate === 'string' && body.endDate && !_DATE.test(body.endDate)) return { _status: 400, code: 'invalid_checklist', error: '終了日を確認してください' }
  const endDate = repeat === 'none' ? null : body.endDate === undefined ? prev?.end_date ?? null : typeof body.endDate === 'string' && body.endDate ? body.endDate : null
  const onClosed = body.onClosed === undefined ? prev?.on_closed ?? 0 : body.onClosed === true ? 1 : 0   // 店の休業日にも出す（0068）
  const allowSkip = body.allowSkip === undefined ? prev?.allow_skip ?? 1 : body.allowSkip === false ? 0 : 1
  const row = {
    id, name, items_json: JSON.stringify(items), repeat_mode: repeat, repeat_days: repeatDays, start_date: startDate,
    due_times: cleanTimes(body.dueTimes),
    assign_mode: assign, assignee_id: assigneeId, assignee_name: assign === 'person' ? (_short(body.assigneeName, 40) || null) : null,
    breaks_json:pauses, carry_from: carry, end_date: endDate, allow_skip: allowSkip, on_closed: onClosed, paused: body.paused ? 1 : 0,
    created_by: prev ? prev.created_by : _short(who.name, 40), created_by_id: prev ? prev.created_by_id : _short(who.id, 64),
    created_at: prev ? prev.created_at : updatedAt, updated_at: updatedAt, deleted_at: deletedAtS,
  }
  const write = db.prepare(`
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
    row.created_at, row.updated_at, row.deleted_at, row.breaks_json, row.carry_from, row.end_date, row.allow_skip, row.on_closed, prev?.updated_at ?? '')
  // 変更の記録は同じ batch（DATA-001）。この版が書けたときだけ足す
  const ch = checklistChange(prev, row)
  const logs = ch ? logStatements(db, code, who, [{ target: 'checklist', targetId: id, ...ch }], undefined,
    { sql: 'SELECT 1 FROM checklists WHERE id = ? AND shop_code = ? AND updated_at = ?', binds: [id, code, updatedAt] }) : []
  const [res] = await batchWithLog(db, write, logs)
  // 読んでから書くまでに他の人が書いた（読んだ版のままでない）: 今の表を返して知らせる
  if (prev && (res?.meta?.changes ?? 0) === 0) {
    const cur = await db.prepare('SELECT * FROM checklists WHERE id = ? AND shop_code = ?').bind(id, code).first<ChecklistRow>()
    return { ok: true, stale: true, conflict: true, ...(cur ? { checklist: _list(cur) } : {}) }
  }
  return { ok: true, created: !prev, checklist: _list(row) }
}

/**
 * POST /store/:code/checklists/:id/runs/:date/mark … 項目に✓・「今日はなし」・外す
 * body = { slot: 'HH:MM' | '', itemId, state: 'done' | 'skip' | null, reason? }
 * @param {{ id: string, name: string }} who
 */
export async function handleChecklistMark(
  db: D1Database, code: string, id: string, date: string, body: MarkBody = {}, who: Who = {},
  { admin = false, nowIso = _now() }: { admin?: boolean, nowIso?: string } = {},
): Promise<ChecklistResult> {
  const itemId = typeof body.itemId === 'string' ? body.itemId : ''
  const state = body.state === 'done' || body.state === 'skip' ? body.state : null
  const slot = typeof body.slot === 'string' ? body.slot : ''
  if (slot && !_TIME.test(slot)) return { _status: 400, error: '回の時刻が正しくありません' }
  if (!who?.id) return { _status: 400, error: '誰の印か分かりません' }
  if (!_ID.test(id) || !_DATE.test(date) || !(itemId === EVERY || _ID.test(itemId))) return { _status: 400, error: '内容が正しくありません' }
  const today = dayJst(nowIso)
  if (date > today) return { _status: 403, code: 'checklist_forbidden', error: 'その日になってから✓を付けてください' }
  const cl = await db.prepare('SELECT name, items_json, assign_mode, assignee_id, deleted_at, breaks_json, end_date, allow_skip FROM checklists WHERE id = ? AND shop_code = ?').bind(id, code)
    .first<Pick<ChecklistRow, 'name' | 'items_json' | 'assign_mode' | 'assignee_id' | 'deleted_at' | 'breaks_json' | 'end_date' | 'allow_skip'>>()
  if (!cl || cl.deleted_at) return { _status: 404, error: '見つかりません' }
  if (cl.assign_mode === 'person' && cl.assignee_id !== who.id && !admin) {
    return { _status: 403, code: 'checklist_forbidden', error: 'このルーティンに✓を付けられるのは、担当の人と管理者だけです' }
  }
  if (state === 'skip' && cl.allow_skip === 0 && !admin) return { _status: 403, code: 'checklist_forbidden', error: 'このルーティンをスキップできるのは管理者だけです' }
  if (itemId === EVERY && (state === 'done' || (state === 'skip' && !_short(body.reason, CL_REASON_MAX)))) return { _status: 400, error: 'スキップの理由を入れてください' }
  for (let i = 0; i < 4; i++) {
    const run = await db.prepare('SELECT items_json, marks_json FROM checklist_runs WHERE shop_code = ? AND checklist_id = ? AND run_date = ? AND run_slot = ?')
      .bind(code, id, date, slot).first<Pick<ChecklistRunRow, 'items_json' | 'marks_json'>>()
    if(!run&&onBreak(_json(cl.breaks_json,[]),date)) return {_status:409,error:'この日はお休みです'}
    if (!run && cl.end_date && date > cl.end_date) return { _status: 409, error: 'この定期は終了しています' }
    const items = run ? cleanItems(_json(run.items_json, [])) : cleanItems(_json(cl.items_json, []))
    // 項目なしのルーティンは、全体を1つの印（'_'）で済ませる
    if (itemId !== EVERY && !(items.length ? items.some(x => x.id === itemId) : itemId === WHOLE)) return { _status: 404, error: '項目が見つかりません' }
    const marks = run ? _marks(run.marks_json) : {}
    // この回をまとめて見送る（まだの項目だけ）・見送りを取り消す（見送った印だけ）
    const every = itemId === EVERY ? (items.length ? items.map(x => x.id) : [WHOLE]).filter(k => (state ? !_markOf(marks, k) : getField(_markOf(marks, k), 's') === 'skip')) : null
    if (every && !every.length) return { ok: true, run: { checklistId: id, date, slot, items, marks } }
    const cur = _markOf(marks, every?.[0] ?? itemId)
    if (!state) {
      if (!cur) return { ok: true, run: { checklistId: id, date, slot, items, marks } }
      const at = getField(cur, 'at')
      if (!admin && ((every ?? [itemId]).some(k => getField(_markOf(marks, k), 'byId') !== who.id) || dayJst(at ? String(at) : '') !== today)) {
        return { _status: 403, code: 'checklist_forbidden', error: '外せるのは、付けた人がその日のうちだけです（それ以降は管理者）' }
      }
      for (const k of every ?? [itemId]) delete marks[k]
    } else if (!every && getField(cur, 's') === state && getField(cur, 'byId') === who.id && (state === 'done' || (getField(cur, 'reason') ?? '') === _short(body.reason, CL_REASON_MAX))) {
      return { ok: true, run: { checklistId: id, date, slot, items, marks } }   // 同じ印の送り直し（時刻は前のまま）
    } else {
      const reason = state === 'skip' ? _short(body.reason, CL_REASON_MAX) : ''
      for (const k of every ?? [itemId]) _setMark(marks, k, { s: state, by: _short(who.name, 40), byId: who.id, at: nowIso, ...(reason ? { reason } : {}) })
    }
    const next = JSON.stringify(marks)
    const write = run
      ? db.prepare(`UPDATE checklist_runs SET marks_json = ?, updated_at = ?
          WHERE shop_code = ? AND checklist_id = ? AND run_date = ? AND run_slot = ? AND marks_json = ?`)
        .bind(next, nowIso, code, id, date, slot, run.marks_json)
      : db.prepare(`INSERT INTO checklist_runs (shop_code, checklist_id, run_date, run_slot, items_json, marks_json, updated_at)
          VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`)
        .bind(code, id, date, slot, JSON.stringify(items), next, nowIso)
    // 記録帳（REC-001 段2）: ✓・飛ばし（理由）・外した。この印が書けたときだけ
    const now = _markOf(marks, every?.[0] ?? itemId) ?? null
    const itemText = every ? '' : items.find(x => x.id === itemId)?.text ?? ''
    const ledger = logStatements(db, code, { id: who.id, name: who.name }, [{ target: 'checklist', targetId: id, action: 'mark',
      changes: {
        mark: [getField(cur, 's') ?? null, getField(now, 's') ?? null],
        ...(getField(now, 'reason') || getField(cur, 'reason') ? { reason: [getField(cur, 'reason') ?? null, getField(now, 'reason') ?? null] } : {}),
        _name: cl.name ?? '', _item: itemText, _date: date, ...(slot ? { _slot: slot } : {}),
      } }], nowIso,
    { sql: `SELECT 1 FROM checklist_runs WHERE shop_code = ? AND checklist_id = ? AND run_date = ? AND run_slot = ? AND marks_json = ? AND updated_at = ?`,
      binds: [code, id, date, slot, next, nowIso] })
    const [r] = await batchWithLog(db, write, ledger)
    if (r?.meta?.changes === 1) return { ok: true, run: { checklistId: id, date, slot, items, marks, updatedAt: nowIso } }
  }
  return { _status: 409, error: '同時に✓が付きました。もう一度押してください' }
}
