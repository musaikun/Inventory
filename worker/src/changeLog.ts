// 変更の記録（AUDIT-001・User決定 2026-12-03「変更履歴は確り残す」・migration 0042）。
// 業務・設定・チェック表・スタッフの変更を「誰が・いつ・何を・前→後」で追記だけの表に残す。
// 時刻はサーバーが付ける（端末の時計は使わない）。記録の失敗で本体の保存を止めない（呼び出し側で握りつぶす）。
import { diffConfig, type ConfigPatch } from '../../shared/configPatch.js'
import type { ChangeLogRow, ChecklistRow } from './d1Rows.js'
import { getField } from './unknownField.js'

/** 名前で引く物（端末の形の業務・設定の表など。中身は確かめる前） */
type Obj = Record<string, unknown>
/** 1行の中身（項目名 → [前, 後]。_name などの印も入る） */
export type Changes = Record<string, unknown>
/** 記録の1行の元（action と changes） */
export interface ChangeEntry {
  action: string
  changes: Changes
}

const MAX_VAL = 300          // 1つの値の長さ（長い文はここで切る）
const MAX_ITEMS = 200        // 設定の1回の変更でこれより多い品目に触れたら、まとめて1行（取込など）
const COLS = 8               // 1行の bind 数（D1 は1文100まで）
const ROWS_PER_STMT = 11   // 11×8=88。guard の bind を足しても100に収まる

const _cut = (v: unknown): unknown => {
  if (v === undefined || v === null || v === '') return null
  if (typeof v === 'string') return v.length > MAX_VAL ? v.slice(0, MAX_VAL) + '…' : v
  const s = JSON.stringify(v)
  return s.length > MAX_VAL ? s.slice(0, MAX_VAL) + '…' : v
}
const _same = (a: unknown, b: unknown): boolean => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

// ── 業務 ──
const TASK_FIELDS = ['text', 'date', 'dueTime', 'endTime', 'timeMode', 'category', 'visibility', 'progress', 'waitNote', 'deadline', 'note', 'assign', 'assigneeName', 'notifyDone']
const _steps = (v: unknown): string => (Array.isArray(v) ? v : []).map((s: unknown) => `${getField(s, 'done') ? '✓' : '・'}${String(getField(s, 'text') ?? '').trim()}`).join(' / ')

/** 業務の項目ごとの前後（送られなかった timeMode・notifyDone は変えていない扱い）と手順 */
function _taskFieldChanges(prev: Readonly<Obj>, next: Readonly<Obj>): Changes {
  const changes: Changes = {}
  for (const k of TASK_FIELDS) if (!(next[k] === undefined && (k === 'timeMode' || k === 'notifyDone')) && !_same(prev[k] || null, next[k] || null)) changes[k] = [_cut(prev[k]), _cut(next[k])]
  const sp = _steps(prev.steps), sn = _steps(next.steps)
  if (sp !== sn) changes.steps = [_cut(sp), _cut(sn)]
  return changes
}

/**
 * 業務1件の前後から、記録の1行（action と changes）を作る。変わっていなければ null。
 * prev は前の1件（端末の形・taskRowToBody。新しく作ったときは null）、next は保存した1件（handleTaskUpsert の task）
 */
export function taskChange(prev: Readonly<Obj> | null | undefined, next: Readonly<Obj> | null | undefined): ChangeEntry | null {
  if (!next) return null
  if (!prev) return { action: 'create', changes: { text: [null, _cut(next.text)], ...(next.date ? { date: [null, next.date] } : {}) } }
  if (!prev.deletedAt && next.deletedAt) return { action: 'delete', changes: { text: [_cut(prev.text), null] } }
  if (prev.deletedAt && !next.deletedAt) return { action: 'restore', changes: { text: [null, _cut(next.text)] } }
  const changes = _taskFieldChanges(prev, next)
  const doneNow = !!next.doneAt, doneBefore = !!prev.doneAt
  const named = (c: Changes): Changes => ({ ...c, _name: _cut(next.text) })   // 何の記録か（一覧で名前を出す・前後ではない）
  if (doneNow && !doneBefore) return { action: 'done', changes: named(changes) }
  if (!doneNow && doneBefore) return { action: 'undo', changes: named(changes) }
  return Object.keys(changes).length ? { action: 'edit', changes: named(changes) } : null
}

/** 済みの取り消しに理由を添える（任意。空なら何も足さない・User 2026-12-07） */
export function withUndoReason(ch: ChangeEntry | null, reason: unknown): ChangeEntry | null {
  if (!ch || ch.action !== 'undo' || !reason) return ch
  return { ...ch, changes: { ...ch.changes, reason: [null, _cut(reason)] } }
}

// ── 設定 ──
/** 品目ごとの表のうち、記録するもの（名前は画面の言葉で読み替える・api-design） */
const ITEM_MAPS = ['units', 'prices', 'categories', 'codes', 'lotSizes', 'packs', 'reorderPoints', 'replenishTargets', 'tagsA', 'tagsB', 'tagsR', 'images']

/** 品目ごとの記録の行（target は呼び出し側が 'config' を付ける）。targetId は品目の ID か名前（並びの名前は確かめる前の値のまま） */
export interface ConfigChangeRow {
  targetId: unknown
  action: string
  changes: Changes
}

const _spreadable = (v: unknown): object => Object(v)

const _isMap = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)

/** 前か後に表そのものが無い（初めて発注点を入れた など）ときは keys に来る。品目ごとに読み替える */
function _mapDiff(d: ConfigPatch, k: string, prev: unknown, next: unknown): Obj | undefined {
  const m = d.maps?.[k]
  if (m || !d.keys || !(k in d.keys)) return m
  const pk = getField(prev, k), nk = getField(next, k)
  const a = _isMap(pk) ? pk : {}, b = _isMap(nk) ? nk : {}
  const diff: Obj = {}
  for (const n of new Set([...Object.keys(a), ...Object.keys(b)])) if (!_same(a[n], b[n])) diff[n] = b[n] ?? null
  delete d.keys[k]
  return diff
}

/** 品目ごとの変更（表の値・足した・消した・隠した） */
function _byItem(d: ConfigPatch, prev: unknown, next: unknown): Map<unknown, ChangeEntry> {
  const byItem = new Map<unknown, ChangeEntry>()
  const at = (name: unknown): ChangeEntry => {
    let e = byItem.get(name)
    if (!e) { e = { action: 'edit', changes: { name: [name, name] } }; byItem.set(name, e) }
    return e
  }
  for (const k of ITEM_MAPS) {
    const m = _mapDiff(d, k, prev, next)
    for (const [name, v] of Object.entries(m ?? {})) at(name).changes[k] = [_cut(getField(getField(prev, k), name)), _cut(v)]
  }
  const ord = d.lists?.order
  for (const [name] of ord?.add ?? []) { const r = at(name); r.action = 'create'; r.changes.name = [null, name] }
  for (const name of ord?.remove ?? []) { const r = at(name); r.action = 'delete'; r.changes.name = [name, null] }
  const hid = d.lists?.hiddenItems
  for (const [name] of hid?.add ?? []) at(name).changes.hidden = [false, true]
  for (const name of hid?.remove ?? []) at(name).changes.hidden = [true, false]
  return byItem
}

/** 品目に付かない設定（並べ方の名前・分類先・発注の前提など）はまとめて1行。中身は項目名だけ（大きいので値は残さない） */
function _otherRow(d: ConfigPatch, prev: unknown): ConfigChangeRow | null {
  const other = [...Object.keys(d.keys ?? {}), ...Object.keys(d.maps ?? {}).filter(k => !ITEM_MAPS.includes(k) && k !== 'itemIds' && k !== 'items')]
  if (d.lists?.order?.seq) other.push('order')
  const named = other.filter(k => !['items', 'itemIds', 'prevMonths', 'tagsArchiveA', 'tagsArchiveB', 'tagsArchiveR'].includes(k))
  if (!named.length) return null
  const changes: Changes = {}
  for (const k of named) changes[k] = d.keys && k in d.keys && JSON.stringify(d.keys[k] ?? null).length <= MAX_VAL ? [_cut(getField(prev, k)), _cut(d.keys[k])] : [null, null]
  return { targetId: '*', action: 'edit', changes }
}

/** 設定の前後から、品目ごとの記録の行を作る。品目の ID があれば target_id は ID、無ければ品目名 */
export function configChanges(prev: unknown, next: unknown): ConfigChangeRow[] {
  const d = diffConfig(prev, next)
  if (!d) return []
  // spread のまま（Object.assign だと品目名 "__proto__" が鍵にならない）。Object() は spread と同じく文字を1字ずつの鍵に、null・数を空にする
  const ids: Obj = { ..._spreadable(getField(prev, 'itemIds') ?? {}), ..._spreadable(getField(next, 'itemIds') ?? {}) }
  const byItem = _byItem(d, prev, next)
  const rows: ConfigChangeRow[] = []
  if (byItem.size > MAX_ITEMS) {
    const created = [...byItem.values()].filter(r => r.action === 'create').length
    const removed = [...byItem.values()].filter(r => r.action === 'delete').length
    rows.push({ targetId: '*', action: 'bulk', changes: { items: [null, byItem.size], created: [null, created], removed: [null, removed] } })
  } else {
    // 鍵は JS と同じく文字にして引く
    for (const [name, r] of byItem) rows.push({ targetId: ids[String(name)] || name, action: r.action, changes: r.changes })
  }
  const other = _otherRow(d, prev)
  if (other) rows.push(other)
  return rows
}

// ── 書く・読む ──
/** 書いた人（定期処理の封など、人がいないときは null） */
export interface LogActor {
  id?: string | null
  /** 名前の無いオーナーは null（記録には空で書く） */
  name?: string | null
}

/** 記録の1行の元。target・targetId・action のどれかが欠けた行は書かない */
export interface LogRowIn {
  target?: string
  targetId?: unknown
  action?: string
  changes?: unknown
}
type LogRow = LogRowIn & { target: string, action: string }

const _complete = (r: LogRowIn | null | undefined): r is LogRow => !!r && !!r.target && !!r.targetId && !!r.action

/**
 * 記録を足す文（本体の書き込みと同じ db.batch に載せる＝どちらか片方だけにならない・DATA-001）。
 * guard を渡すと、その SELECT が行を返すときだけ足す（本体が書かれなかった＝版が合わなかったときは足さない）。
 */
export function logStatements(
  db: D1Database, code: string, actor: LogActor | null | undefined, rows: readonly (LogRowIn | null | undefined)[] | null | undefined,
  { nowIso = new Date().toISOString(), guard = null }: { nowIso?: string, guard?: { sql: string, binds: readonly unknown[] } | null } = {},
): D1PreparedStatement[] {
  const list = (rows ?? []).filter(_complete)
  const stmts: D1PreparedStatement[] = []
  for (let i = 0; i < list.length; i += ROWS_PER_STMT) {
    const group = list.slice(i, i + ROWS_PER_STMT)
    const values = group.map(() => `(${Array(COLS).fill('?').join(', ')})`).join(', ')
    const binds: unknown[] = []
    for (const r of group) {
      binds.push(code, nowIso, actor?.id ?? null, (actor?.name ?? '').slice(0, 40) || null, r.target, String(r.targetId).slice(0, 120), r.action,
        JSON.stringify(r.changes ?? {}))
    }
    const cols = '(shop_code, at, actor_id, actor_name, target, target_id, action, changes_json)'
    stmts.push(guard
      ? db.prepare(`INSERT INTO change_log ${cols} SELECT * FROM (VALUES ${values}) WHERE EXISTS (${guard.sql})`).bind(...binds, ...guard.binds)
      : db.prepare(`INSERT INTO change_log ${cols} VALUES ${values}`).bind(...binds))
  }
  return stmts
}

/**
 * 記録帳（変更の記録）へ足す文（REC-001 段2）。actor が無ければ足さない（古い呼び方・テスト）。
 * guard を満たすときだけ効く（本体が書けたときだけ・同じ batch）。storeHandler.js から移した（REF-001）
 */
export function _ledgerStmts(
  db: D1Database, code: string, actor: LogActor | null | undefined, rows: readonly (LogRowIn | null | undefined)[] | null | undefined,
  guard: { sql: string, binds: readonly unknown[] } | null = null,
): D1PreparedStatement[] {
  if (!actor) return []
  try { return logStatements(db, code, actor, rows, { guard: guard }) } catch (e) { console.warn('[change_log] ledger skipped:', getField(e, 'message') ?? e); return [] }
}

/** 記録の表がまだ無い（マイグレーション前の D1）。このときは本体だけ書く */
export const isMissingLogTable = (e: unknown): boolean => /no such table:\s*change_log/i.test(String(getField(e, 'message') ?? e))

/** 本体の文と記録の文を1回の batch で書く。記録の表が無ければ本体だけ。戻り値は batch の結果（[0] が本体） */
export async function batchWithLog(
  db: D1Database, main: D1PreparedStatement | D1PreparedStatement[], logStmts: readonly D1PreparedStatement[] | null | undefined,
): Promise<D1Result[]> {
  const mains = Array.isArray(main) ? main : [main]
  // 1文のときは mains[0] がある
  if (!logStmts?.length) return mains.length === 1 ? [await mains[0]!.run()] : db.batch(mains)
  try { return await db.batch([...mains, ...logStmts]) } catch (e) {
    if (!isMissingLogTable(e)) throw e
    console.warn('[change_log] table missing; saved without log')
    return mains.length === 1 ? [await mains[0]!.run()] : db.batch(mains)
  }
}

/** 記録だけを足す（本体と別に書くとき） */
export async function logChanges(
  db: D1Database, code: string, actor: LogActor | null | undefined, rows: readonly (LogRowIn | null | undefined)[] | null | undefined,
  nowIso: string = new Date().toISOString(),
): Promise<number> {
  const stmts = logStatements(db, code, actor, rows, { nowIso: nowIso })
  if (!stmts.length) return 0
  await db.batch(stmts)
  return (rows ?? []).filter(_complete).length
}

/** 端末へ返す記録の1行 */
export interface ChangeView {
  seq: number
  at: string
  by: string
  byId: string
  target: string
  id: string
  action: string
  changes: unknown
}

const _isObj = (v: unknown): v is Obj => !!v && typeof v === 'object' && !Array.isArray(v)

/** 単価（金額）を見られない人には、単価の前後を落とす（prices の無いもの・物でないものはそのまま。文字・配列の上に prices は無い） */
function _stripMoney(row: ChangeView): ChangeView | null {
  if (row.target !== 'config' || !_isObj(row.changes) || !row.changes.prices) return row
  const { prices: _p, ...rest } = row.changes
  return Object.keys(rest).length > (rest.name ? 1 : 0) ? { ...row, changes: rest } : null
}

/** GET /store/:code/changes?target=&id=&before=&limit=&marks=0 … 新しい順。marks=0 はチェック1つごとの記録（mark）を除く。「管理者だけ」の業務・スタッフの記録は管理者だけ */
export async function handleChangeLogGet(
  db: D1Database, code: string, q: Readonly<Record<string, string | undefined>>, who: { money: boolean, admin: boolean },
): Promise<{ changes: ChangeView[] }> {
  const limit = Math.min(Math.max(Number(q.limit) || 50, 1), 200)
  const where = ['shop_code = ?'], binds: unknown[] = [code]
  if (q.target) { where.push('target = ?'); binds.push(String(q.target)) }
  // id はカンマで5つまで（品目は ID と名前のどちらで残っていても引けるように）
  const ids = String(q.id ?? '').split(',').map(x => x.trim()).filter(Boolean).slice(0, 5)
  if (ids.length) { where.push(`target_id IN (${ids.map(() => '?').join(', ')})`); binds.push(...ids) }
  if (Number(q.before) > 0) { where.push('seq < ?'); binds.push(Number(q.before)) }
  // 操作ログの指紋（REC-004）は封のための行。人が読む一覧には出さない
  where.push("action <> 'seal'")
  if (q.marks === '0') where.push("action <> 'mark'")
  if (!who.admin) {
    where.push("target NOT IN ('staff', 'ai_key')")   // スタッフと AI の許可の記録は管理者だけ
    // 「管理者だけ」のやることの記録も管理者だけ
    where.push("NOT (target = 'task' AND target_id IN (SELECT id FROM tasks WHERE shop_code = ? AND visibility = 'admins'))")
    binds.push(code)
  }
  const r = await db.prepare(`SELECT seq, at, actor_id, actor_name, target, target_id, action, changes_json FROM change_log
    WHERE ${where.join(' AND ')} ORDER BY seq DESC LIMIT ?`).bind(...binds, limit)
    .all<Pick<ChangeLogRow, 'seq' | 'at' | 'actor_id' | 'actor_name' | 'target' | 'target_id' | 'action' | 'changes_json'>>()
  const rows = (r?.results ?? []).map((x): ChangeView => {
    let changes: unknown = {}
    try { changes = JSON.parse(x.changes_json) } catch { /* 壊れた値は既定のまま */ }
    return { seq: x.seq, at: x.at, by: x.actor_name ?? '', byId: x.actor_id ?? '', target: x.target, id: x.target_id, action: x.action, changes }
  })
  return { changes: who.money ? rows : rows.map(_stripMoney).filter((x): x is ChangeView => x !== null) }
}

// ── チェック表 ──
const CL_FIELDS: Readonly<Record<string, keyof ChecklistRow>> = { name: 'name', items: 'items_json', repeat: 'repeat_mode', repeatDays: 'repeat_days', startDate: 'start_date', dueTimes: 'due_times', assigneeName: 'assignee_name', paused: 'paused', breaks: 'breaks_json', carryFrom: 'carry_from', endDate: 'end_date', allowSkip: 'allow_skip', onClosed: 'on_closed' }
// 配列でなければ、以前は .map が無くて投げ、空の文になっていた。同じく空の文（JSON.parse も文字にしてから読む）
const _clItems = (v: unknown): string => {
  try {
    const a: unknown = JSON.parse(String(v || '[]')) ?? []
    if (!Array.isArray(a)) return ''
    return a.map((x: unknown) => String(getField(x, 'text') ?? getField(x, 'name') ?? x ?? '').trim()).join(' / ')
  } catch { return '' }
}

/** チェック表の行（DB の形。保存する行も同じ列の名前） */
type ChecklistLike = Readonly<Partial<Record<keyof ChecklistRow, unknown>>>

/** チェック表の前の行（DB の形）と保存する行から、記録の1行。変わっていなければ null */
export function checklistChange(prev: ChecklistLike | null | undefined, row: ChecklistLike): ChangeEntry | null {
  if (!prev) return { action: 'create', changes: { name: [null, _cut(row.name)] } }
  if (!prev.deleted_at && row.deleted_at) return { action: 'delete', changes: { name: [_cut(prev.name), null] } }
  if (prev.deleted_at && !row.deleted_at) return { action: 'restore', changes: { name: [null, _cut(row.name)] } }
  const changes: Changes = {}
  for (const [k, col] of Object.entries(CL_FIELDS)) {
    const a = col === 'allow_skip' ? prev[col] !== 0 : col === 'items_json' ? _clItems(prev[col]) : (col === 'paused' || col === 'on_closed' ? !!prev[col] : prev[col] ?? null)
    const b = col === 'allow_skip' ? row[col] !== 0 : col === 'items_json' ? _clItems(row[col]) : (col === 'paused' || col === 'on_closed' ? !!row[col] : row[col] ?? null)
    if (!_same(a, b)) changes[k] = [_cut(a), _cut(b)]
  }
  return Object.keys(changes).length ? { action: 'edit', changes: { ...changes, _name: _cut(row.name) } } : null
}

/** 記録を足す。失敗しても本体の保存は止めない（記録の表が無い古い D1 など） */
export async function safeLog(
  db: D1Database, code: string, actor: LogActor | null | undefined, rows: readonly (LogRowIn | null | undefined)[] | null | undefined,
): Promise<number> {
  try { return await logChanges(db, code, actor, rows) } catch (e) { console.warn('[change_log] skipped:', getField(e, 'message') ?? e); return 0 }
}
