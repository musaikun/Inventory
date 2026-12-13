// 変更の記録（AUDIT-001・User決定 2026-12-03「変更履歴は確り残す」・migration 0042）。
// 業務・設定・チェック表・スタッフの変更を「誰が・いつ・何を・前→後」で追記だけの表に残す。
// 時刻はサーバーが付ける（端末の時計は使わない）。記録の失敗で本体の保存を止めない（呼び出し側で握りつぶす）。
import { diffConfig } from '../../shared/configPatch.js'

const MAX_VAL = 300          // 1つの値の長さ（長い文はここで切る）
const MAX_ITEMS = 200        // 設定の1回の変更でこれより多い品目に触れたら、まとめて1行（取込など）
const COLS = 8               // 1行の bind 数（D1 は1文100まで）
const ROWS_PER_STMT = 11   // 11×8=88。guard の bind を足しても100に収まる

const _cut = v => {
  if (v === undefined || v === null || v === '') return null
  if (typeof v === 'string') return v.length > MAX_VAL ? v.slice(0, MAX_VAL) + '…' : v
  const s = JSON.stringify(v)
  return s.length > MAX_VAL ? s.slice(0, MAX_VAL) + '…' : v
}
const _same = (a, b) => JSON.stringify(a ?? null) === JSON.stringify(b ?? null)

// ── 業務 ──
const TASK_FIELDS = ['text', 'date', 'dueTime', 'endTime', 'category', 'visibility', 'progress', 'waitNote', 'deadline', 'note', 'assign', 'assigneeName']
const _steps = v => (Array.isArray(v) ? v : []).map(s => `${s?.done ? '✓' : '・'}${String(s?.text ?? '').trim()}`).join(' / ')

/**
 * 業務1件の前後から、記録の1行（action と changes）を作る。変わっていなければ null
 * @param {object|null} prev 前の1件（端末の形・taskRowToBody）。新しく作ったときは null
 * @param {object} next 保存した1件（handleTaskUpsert の task）
 */
export function taskChange(prev, next) {
  if (!next) return null
  if (!prev) return { action: 'create', changes: { text: [null, _cut(next.text)], ...(next.date ? { date: [null, next.date] } : {}) } }
  if (!prev.deletedAt && next.deletedAt) return { action: 'delete', changes: { text: [_cut(prev.text), null] } }
  if (prev.deletedAt && !next.deletedAt) return { action: 'restore', changes: { text: [null, _cut(next.text)] } }
  const changes = {}
  for (const k of TASK_FIELDS) if (!_same(prev[k] || null, next[k] || null)) changes[k] = [_cut(prev[k]), _cut(next[k])]
  const sp = _steps(prev.steps), sn = _steps(next.steps)
  if (sp !== sn) changes.steps = [_cut(sp), _cut(sn)]
  const doneNow = !!next.doneAt, doneBefore = !!prev.doneAt
  const named = c => ({ ...c, _name: _cut(next.text) })   // 何の記録か（一覧で名前を出す・前後ではない）
  if (doneNow && !doneBefore) return { action: 'done', changes: named(changes) }
  if (!doneNow && doneBefore) return { action: 'undo', changes: named(changes) }
  return Object.keys(changes).length ? { action: 'edit', changes: named(changes) } : null
}

/** 済みの取り消しに理由を添える（任意。空なら何も足さない・User 2026-12-07） */
export function withUndoReason(ch, reason) {
  if (!ch || ch.action !== 'undo' || !reason) return ch
  return { ...ch, changes: { ...ch.changes, reason: [null, _cut(reason)] } }
}

// ── 設定 ──
/** 品目ごとの表のうち、記録するもの（名前は画面の言葉で読み替える・api-design） */
const ITEM_MAPS = ['units', 'prices', 'categories', 'codes', 'lotSizes', 'packs', 'reorderPoints', 'replenishTargets', 'tagsA', 'tagsB', 'tagsR', 'images']

/**
 * 設定の前後から、品目ごとの記録の行を作る。品目の ID があれば target_id は ID、無ければ品目名
 * @returns {{ targetId: string, action: string, changes: object }[]}
 */
export function configChanges(prev, next) {
  const d = diffConfig(prev, next)
  if (!d) return []
  const ids = { ...(prev?.itemIds ?? {}), ...(next?.itemIds ?? {}) }
  const byItem = new Map()
  const at = name => {
    if (!byItem.has(name)) byItem.set(name, { action: 'edit', changes: { name: [name, name] } })
    return byItem.get(name)
  }
  const isMap = v => !!v && typeof v === 'object' && !Array.isArray(v)
  for (const k of ITEM_MAPS) {
    let m = d.maps?.[k]
    // 前か後に表そのものが無い（初めて発注点を入れた など）ときは keys に来る。品目ごとに読み替える
    if (!m && d.keys && k in d.keys) {
      const a = isMap(prev?.[k]) ? prev[k] : {}, b = isMap(next?.[k]) ? next[k] : {}
      m = {}
      for (const n of new Set([...Object.keys(a), ...Object.keys(b)])) if (!_same(a[n], b[n])) m[n] = b[n] ?? null
      delete d.keys[k]
    }
    for (const [name, v] of Object.entries(m ?? {})) at(name).changes[k] = [_cut(prev?.[k]?.[name]), _cut(v)]
  }
  const ord = d.lists?.order
  for (const [name] of ord?.add ?? []) { const r = at(name); r.action = 'create'; r.changes.name = [null, name] }
  for (const name of ord?.remove ?? []) { const r = at(name); r.action = 'delete'; r.changes.name = [name, null] }
  const hid = d.lists?.hiddenItems
  for (const [name] of hid?.add ?? []) at(name).changes.hidden = [false, true]
  for (const name of hid?.remove ?? []) at(name).changes.hidden = [true, false]
  const rows = []
  if (byItem.size > MAX_ITEMS) {
    const created = [...byItem.values()].filter(r => r.action === 'create').length
    const removed = [...byItem.values()].filter(r => r.action === 'delete').length
    rows.push({ targetId: '*', action: 'bulk', changes: { items: [null, byItem.size], created: [null, created], removed: [null, removed] } })
  } else {
    for (const [name, r] of byItem) rows.push({ targetId: ids[name] || name, action: r.action, changes: r.changes })
  }
  // 品目に付かない設定（並べ方の名前・分類先・発注の前提など）はまとめて1行。中身は項目名だけ（大きいので値は残さない）
  const other = [...Object.keys(d.keys ?? {}), ...Object.keys(d.maps ?? {}).filter(k => !ITEM_MAPS.includes(k) && k !== 'itemIds' && k !== 'items')]
  if (ord?.seq) other.push('order')
  const named = other.filter(k => !['items', 'itemIds', 'prevMonths', 'tagsArchiveA', 'tagsArchiveB', 'tagsArchiveR'].includes(k))
  if (named.length) {
    const changes = {}
    for (const k of named) changes[k] = d.keys && k in d.keys && JSON.stringify(d.keys[k] ?? null).length <= MAX_VAL ? [_cut(prev?.[k]), _cut(d.keys[k])] : [null, null]
    rows.push({ targetId: '*', action: 'edit', changes })
  }
  return rows
}

// ── 書く・読む ──
/**
 * 記録を足す文（本体の書き込みと同じ db.batch に載せる＝どちらか片方だけにならない・DATA-001）。
 * guard を渡すと、その SELECT が行を返すときだけ足す（本体が書かれなかった＝版が合わなかったときは足さない）。
 * @param {{ id?: string, name?: string } | null} actor 書いた人（定期処理の封など、人がいないときは null）
 * @param {{ target: string, targetId: string, action: string, changes: object }[]} rows
 * @param {{ sql: string, binds: any[] } | null} guard
 */
export function logStatements(db, code, actor, rows, nowIso = new Date().toISOString(), guard = null) {
  const list = (rows ?? []).filter(r => r && r.target && r.targetId && r.action)
  const stmts = []
  for (let i = 0; i < list.length; i += ROWS_PER_STMT) {
    const group = list.slice(i, i + ROWS_PER_STMT)
    const values = group.map(() => `(${Array(COLS).fill('?').join(', ')})`).join(', ')
    const binds = []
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

/** 記録の表がまだ無い（マイグレーション前の D1）。このときは本体だけ書く */
export const isMissingLogTable = e => /no such table:\s*change_log/i.test(String(e?.message ?? e))

/**
 * 本体の文と記録の文を1回の batch で書く。記録の表が無ければ本体だけ。
 * @returns {Promise<any[]>} batch の結果（[0] が本体）
 */
export async function batchWithLog(db, main, logStmts) {
  const mains = Array.isArray(main) ? main : [main]
  if (!logStmts?.length) return mains.length === 1 ? [await mains[0].run()] : db.batch(mains)
  try { return await db.batch([...mains, ...logStmts]) } catch (e) {
    if (!isMissingLogTable(e)) throw e
    console.warn('[change_log] table missing; saved without log')
    return mains.length === 1 ? [await mains[0].run()] : db.batch(mains)
  }
}

/** 記録だけを足す（本体と別に書くとき） */
export async function logChanges(db, code, actor, rows, nowIso = new Date().toISOString()) {
  const stmts = logStatements(db, code, actor, rows, nowIso)
  if (!stmts.length) return 0
  await db.batch(stmts)
  return (rows ?? []).filter(r => r && r.target && r.targetId && r.action).length
}

/** 単価（金額）を見られない人には、単価の前後を落とす */
function _stripMoney(row) {
  if (row.target !== 'config' || !row.changes?.prices) return row
  const { prices: _p, ...rest } = row.changes
  return Object.keys(rest).length > (rest.name ? 1 : 0) ? { ...row, changes: rest } : null
}

/**
 * GET /store/:code/changes?target=&id=&before=&limit= … 新しい順
 * @param {{ money: boolean, admin: boolean }} who 「管理者だけ」の業務・スタッフの記録は管理者だけ
 */
export async function handleChangeLogGet(db, code, q, who) {
  const limit = Math.min(Math.max(Number(q.limit) || 50, 1), 200)
  const where = ['shop_code = ?'], binds = [code]
  if (q.target) { where.push('target = ?'); binds.push(String(q.target)) }
  // id はカンマで5つまで（品目は ID と名前のどちらで残っていても引けるように）
  const ids = String(q.id ?? '').split(',').map(x => x.trim()).filter(Boolean).slice(0, 5)
  if (ids.length) { where.push(`target_id IN (${ids.map(() => '?').join(', ')})`); binds.push(...ids) }
  if (Number(q.before) > 0) { where.push('seq < ?'); binds.push(Number(q.before)) }
  // 操作ログの指紋（REC-004）は封のための行。人が読む一覧には出さない
  where.push("action <> 'seal'")
  if (!who.admin) {
    where.push("target <> 'staff'")
    // 「管理者だけ」のやることの記録も管理者だけ
    where.push("NOT (target = 'task' AND target_id IN (SELECT id FROM tasks WHERE shop_code = ? AND visibility = 'admins'))")
    binds.push(code)
  }
  const r = await db.prepare(`SELECT seq, at, actor_id, actor_name, target, target_id, action, changes_json FROM change_log
    WHERE ${where.join(' AND ')} ORDER BY seq DESC LIMIT ?`).bind(...binds, limit).all()
  const rows = (r?.results ?? []).map(x => {
    let changes = {}
    try { changes = JSON.parse(x.changes_json) } catch (_) {}
    return { seq: x.seq, at: x.at, by: x.actor_name ?? '', byId: x.actor_id ?? '', target: x.target, id: x.target_id, action: x.action, changes }
  })
  return { changes: who.money ? rows : rows.map(_stripMoney).filter(Boolean) }
}

// ── チェック表 ──
const CL_FIELDS = { name: 'name', items: 'items_json', repeat: 'repeat_mode', repeatDays: 'repeat_days', startDate: 'start_date', dueTimes: 'due_times', assigneeName: 'assignee_name', paused: 'paused' }
const _clItems = v => { try { return (JSON.parse(v || '[]') ?? []).map(x => String(x?.text ?? x?.name ?? x ?? '').trim()).join(' / ') } catch (_) { return '' } }

/** チェック表の前の行（DB の形）と保存する行から、記録の1行。変わっていなければ null */
export function checklistChange(prev, row) {
  if (!prev) return { action: 'create', changes: { name: [null, _cut(row.name)] } }
  if (!prev.deleted_at && row.deleted_at) return { action: 'delete', changes: { name: [_cut(prev.name), null] } }
  if (prev.deleted_at && !row.deleted_at) return { action: 'restore', changes: { name: [null, _cut(row.name)] } }
  const changes = {}
  for (const [k, col] of Object.entries(CL_FIELDS)) {
    const a = col === 'items_json' ? _clItems(prev[col]) : (col === 'paused' ? !!prev[col] : prev[col] ?? null)
    const b = col === 'items_json' ? _clItems(row[col]) : (col === 'paused' ? !!row[col] : row[col] ?? null)
    if (!_same(a, b)) changes[k] = [_cut(a), _cut(b)]
  }
  return Object.keys(changes).length ? { action: 'edit', changes: { ...changes, _name: _cut(row.name) } } : null
}

/** 記録を足す。失敗しても本体の保存は止めない（記録の表が無い古い D1 など） */
export async function safeLog(db, code, actor, rows) {
  try { return await logChanges(db, code, actor, rows) } catch (e) { console.warn('[change_log] skipped:', e?.message ?? e); return 0 }
}
