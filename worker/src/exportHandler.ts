// 店の記録を書き出す（RET-001 の前提「消す前に出力できる」・「復元」の段）。
//
// 端末の手元に無い記録（やること・チェック表の記録・変更の記録）を、サーバーの表から期間で読む。
// 1回に PAGE 行まで。続きは next（前回の最後の位置）を渡して読む（全件を1度に読まない）。
// ファイルにするのは端末（services/exportBuild.js・utils/exportFile.js）。
//
// GET /store/:code/export?kind=tasks|checklists|changes&from=YYYY-MM-DD&to=YYYY-MM-DD&next=
//   from・to は日本時間の日付（どちらも空なら全部）。やることは「やる日」、チェック表は「記録の日」、
//   変更の記録は「変えた時刻」で絞る。
// 見せ方は画面と同じ: 金額を見られない人には単価の前後を出さない。スタッフの記録と「管理者だけ」のやることは管理者だけ。

import type { ChangeLogRow, ChecklistRow, ChecklistRunRow, TaskNoteRow, TaskRow } from './d1Rows.js'
import { getField } from './unknownField.js'

export const EXPORT_PAGE = 1000
export const EXPORT_KINDS: readonly string[] = ['tasks', 'checklists', 'changes']

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
const _date = (v: unknown): string => (DATE_RE.test(String(v ?? '')) ? String(v) : '')

/** 見る人: 金額を見られるか・管理者か */
export interface ExportWho {
  money: boolean
  admin: boolean
}

/** 1ページ。rows は種類ごとの形。next は続きの位置（無ければ null） */
export interface ExportPage {
  kind: string
  rows: object[]
  next: string | null
}

type Cursor = [string, string] | null

/** 日本時間の日付 → その日の 0時（UTC の ISO）。to は翌日の 0時（含まない） */
export function jstDayStartIso(date: string, plusDays: number = 0): string {
  const [y, m, d] = date.split('-').map(Number)
  return new Date(Date.UTC(y!, m! - 1, d! + plusDays) - 9 * 3600 * 1000).toISOString()
}

// JSON.parse も文字にしてから読むので、String() を通しても同じ（null は 'null'）
function _json(v: string | null, fallback: unknown): unknown {
  try { const x: unknown = JSON.parse(String(v)); return x ?? fallback } catch { return fallback }
}

/** 続きの位置（kind ごとの最後の行の鍵）。読めなければ最初から */
function _cursor(v: unknown): Cursor {
  const s = String(v ?? '')
  if (!s) return null
  const i = s.indexOf('|')
  return i < 0 ? null : [s.slice(0, i), s.slice(i + 1)]
}

/** q は問い合わせ（kind・from・to・next） */
export async function handleExportGet(
  db: D1Database, code: string, q: Readonly<Record<string, string>>, who: ExportWho,
): Promise<ExportPage | { _status: number, error: string }> {
  const kind = String(q.kind ?? '')
  if (!EXPORT_KINDS.includes(kind)) return { _status: 400, error: '書き出す種類が違います' }
  const from = _date(q.from), to = _date(q.to)
  const cur = _cursor(q.next)
  if (kind === 'tasks') return _tasks(db, code, { from, to }, cur, who)
  if (kind === 'checklists') return _checklists(db, code, from, to, cur)
  return _changes(db, code, { from, to }, cur, who)
}

interface Range { from: string, to: string }
async function _tasks(db: D1Database, code: string, { from, to }: Range, cur: Cursor, who: ExportWho): Promise<ExportPage> {
  const where = ['shop_code = ?'], binds: unknown[] = [code]
  if (from) { where.push('task_date >= ?'); binds.push(from) }
  if (to) { where.push('task_date <= ?'); binds.push(to) }
  if (!who.admin) where.push("COALESCE(visibility, '') <> 'admins'")
  if (cur) { where.push('(task_date > ? OR (task_date = ? AND id > ?))'); binds.push(cur[0], cur[0], cur[1]) }
  const r = await db.prepare(`SELECT id, task_date, due_time, end_time, body, note, category, kind, assign_mode, assignee_name,
      created_by, created_at, done_at, done_by, closed_at, deleted_at, progress, deadline, last_note
    FROM tasks WHERE ${where.join(' AND ')} ORDER BY task_date, id LIMIT ?`).bind(...binds, EXPORT_PAGE)
    .all<Pick<TaskRow, 'id' | 'task_date' | 'due_time' | 'end_time' | 'body' | 'note' | 'category' | 'kind' | 'assign_mode' | 'assignee_name'
      | 'created_by' | 'created_at' | 'done_at' | 'done_by' | 'closed_at' | 'deleted_at' | 'progress' | 'deadline' | 'last_note'>>()
  const list = r?.results ?? []
  // 経過（task_notes）は、このページのやることの分だけまとめて読む
  const notes = new Map<string, { body: string, by: string, at: string }[]>()
  if (list.length) {
    const ids = list.map(t => t.id)
    const nr = await db.prepare(`SELECT task_id, body, by_name, created_at FROM task_notes
      WHERE shop_code = ? AND task_id IN (SELECT value FROM json_each(?)) ORDER BY created_at`).bind(code, JSON.stringify(ids))
      .all<Pick<TaskNoteRow, 'task_id' | 'body' | 'by_name' | 'created_at'>>()
    for (const n of nr?.results ?? []) {
      let mine = notes.get(n.task_id)
      if (!mine) { mine = []; notes.set(n.task_id, mine) }
      mine.push({ body: n.body, by: n.by_name, at: n.created_at })
    }
  }
  const rows = list.map(t => ({
    id: t.id, date: t.task_date, time: t.due_time ?? '', endTime: t.end_time ?? '', body: t.body, note: t.note ?? '',
    category: t.category ?? '', kind: t.kind ?? '', assignee: t.assign_mode === 'person' ? (t.assignee_name ?? '') : '',
    createdBy: t.created_by ?? '', createdAt: t.created_at ?? '', doneAt: t.done_at ?? '', doneBy: t.done_by ?? '', closedAt: t.closed_at ?? '',
    deletedAt: t.deleted_at ?? '', progress: t.progress ?? '', deadline: t.deadline ?? '', notes: notes.get(t.id) ?? [],
  }))
  const last = list[list.length - 1]
  return { kind: 'tasks', rows, next: list.length === EXPORT_PAGE ? `${last!.task_date}|${last!.id}` : null }
}

async function _checklists(db: D1Database, code: string, from: string, to: string, cur: Cursor): Promise<ExportPage> {
  const where = ['r.shop_code = ?'], binds: unknown[] = [code]
  if (from) { where.push('r.run_date >= ?'); binds.push(from) }
  if (to) { where.push('r.run_date <= ?'); binds.push(to) }
  if (cur) { where.push('(r.run_date > ? OR (r.run_date = ? AND r.rowid > ?))'); binds.push(cur[0], cur[0], Number(cur[1]) || 0) }
  const r = await db.prepare(`SELECT r.rowid AS rid, r.checklist_id, r.run_date, r.run_slot, r.items_json, r.marks_json, c.name
    FROM checklist_runs r LEFT JOIN checklists c ON c.id = r.checklist_id AND c.shop_code = r.shop_code
    WHERE ${where.join(' AND ')} ORDER BY r.run_date, r.rowid LIMIT ?`).bind(...binds, EXPORT_PAGE)
    .all<Pick<ChecklistRunRow, 'checklist_id' | 'run_date' | 'run_slot' | 'items_json' | 'marks_json'> & { rid: number, name: ChecklistRow['name'] | null }>()
  const list = r?.results ?? []
  const rows = list.map(x => {
    const items = _json(x.items_json, [])
    const marks = _json(x.marks_json, {})
    const lines = (Array.isArray(items) && items.length ? items : [{ id: '_', text: '' }]).map((it: unknown) => {
      // 鍵は JS と同じく文字にして引く（id が無ければ 'undefined'）
      const m = getField(marks, String(getField(it, 'id'))) ?? null
      return {
        text: String(getField(it, 'text') ?? ''), state: getField(m, 's') ?? '', by: getField(m, 'by') ?? '',
        at: getField(m, 'at') ?? '', reason: getField(m, 'reason') ?? '',
      }
    })
    return { checklistId: x.checklist_id, name: x.name ?? '', date: x.run_date, slot: x.run_slot ?? '', lines }
  })
  const last = list[list.length - 1]
  return { kind: 'checklists', rows, next: list.length === EXPORT_PAGE ? `${last!.run_date}|${last!.rid}` : null }
}

async function _changes(db: D1Database, code: string, { from, to }: Range, cur: Cursor, who: ExportWho): Promise<ExportPage> {
  const where = ['shop_code = ?'], binds: unknown[] = [code]
  if (from) { where.push('at >= ?'); binds.push(jstDayStartIso(from)) }
  if (to) { where.push('at < ?'); binds.push(jstDayStartIso(to, 1)) }
  if (!who.admin) {
    where.push("target <> 'staff'")
    where.push("NOT (target = 'task' AND target_id IN (SELECT id FROM tasks WHERE shop_code = ? AND visibility = 'admins'))")
    binds.push(code)
  }
  if (cur) { where.push('seq > ?'); binds.push(Number(cur[1]) || 0) }
  const r = await db.prepare(`SELECT seq, at, actor_name, target, target_id, action, changes_json FROM change_log
    WHERE ${where.join(' AND ')} ORDER BY seq LIMIT ?`).bind(...binds, EXPORT_PAGE)
    .all<Pick<ChangeLogRow, 'seq' | 'at' | 'actor_name' | 'target' | 'target_id' | 'action' | 'changes_json'>>()
  const list = r?.results ?? []
  const rows: object[] = []
  for (const x of list) {
    const changes = _json(x.changes_json, {})
    // JSON から作った物の項目は消せるので、delete と同じ
    if (!who.money && x.target === 'config' && changes && typeof changes === 'object') Reflect.deleteProperty(changes, 'prices')
    rows.push({ seq: x.seq, at: x.at, by: x.actor_name ?? '', target: x.target, id: x.target_id, action: x.action, changes })
  }
  const last = list[list.length - 1]
  return { kind: 'changes', rows, next: list.length === EXPORT_PAGE ? `s|${last!.seq}` : null }
}
