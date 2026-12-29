// やることのお気に入り（ひな形・User決定 2026-11-05・migration 0035・モック docs/mocks/task-create.html）
//
// - 店で共有。読むのは店の誰でも。足すのは「やることを作る」を持つ人（ルーターで確かめる）
// - 直す・外すのは作った人と管理者
// - 中身（data）は日付を持たない。使うときに追加の画面で日付を選ぶ
import { cleanItems, cleanTimes, cleanDays, CL_REPEAT, CL_NAME_MAX } from './checklistHandler.js'
import type { TaskTemplateRow } from './d1Rows.js'
import { getField } from './unknownField.js'

export const TEMPLATE_KINDS = ['task', 'checklist', 'routine', 'progress', 'someday'] as const
export type TemplateKind = typeof TEMPLATE_KINDS[number]
export const TEMPLATES_MAX = 100   // 1店のお気に入りの数

const _ID = /^[\w-]{1,64}$/
const _TIME = /^([01]\d|2[0-3]):[0-5]\d$/
const _now = (): string => new Date().toISOString()
const _short = (v: unknown, n: number): string => (typeof v === 'string' ? v.trim().slice(0, n) : '')
const _iso = (v: unknown): string | null => (typeof v === 'string' && !Number.isNaN(Date.parse(v)) ? new Date(v).toISOString() : null)
const _json = (s: string | null | undefined, fallback: unknown): unknown => { try { const v: unknown = JSON.parse(s ?? ''); return v ?? fallback } catch { return fallback } }

/** ととのえた中身 */
export interface TemplateData {
  items?: { id: string, text: string }[]
  repeat?: string
  repeatDays?: string
  dueTimes?: string[]
  dueTime?: string
  assign?: { mode: 'person', id: unknown, name: string } | { mode: 'all' | 'anyone' | 'none' }
  note?: string
}

/** 繰り返し・期限の時刻（チェック表・定期だけ） */
function _repeatPart(kind: string, d: unknown, out: TemplateData): void {
  const rawRepeat = getField(d, 'repeat')
  const repeat = CL_REPEAT.find(r => r === rawRepeat) ?? 'none'
  out.repeat = kind === 'routine' && repeat === 'none' ? 'daily' : repeat
  const days = cleanDays(out.repeat, getField(d, 'repeatDays'))
  if (days) out.repeatDays = days
  const times = cleanTimes(getField(d, 'dueTimes'))
  if (times) out.dueTimes = times.split(',')
}

/** 担当。特定の人で ID が正しくなければ「全員」にする */
function _assignPart(assign: unknown): TemplateData['assign'] {
  const want = getField(assign, 'mode')
  const mode = want === 'person' || want === 'anyone' || want === 'none' ? want : 'all'
  const id = getField(assign, 'id')
  if (mode === 'person' && _ID.test(String(id ?? ''))) return { mode, id, name: _short(getField(assign, 'name'), 40) }
  return { mode: mode === 'person' ? 'all' : mode }
}

/** 中身をととのえる（種類に要らないものは捨てる）。d は端末が送った中身（確かめる前） */
export function cleanTemplateData(kind: string, d: unknown = {}): TemplateData {
  if (d === null) d = {}   // data: null は中身なし（以前は d.items で投げて 500 だった）
  const out: TemplateData = {}
  const routine = kind === 'checklist' || kind === 'routine'
  if (kind === 'checklist') { const items = cleanItems(getField(d, 'items')); if (items.length) out.items = items }
  if (routine) _repeatPart(kind, d, out)
  const dueTime = getField(d, 'dueTime')
  if (kind === 'task' && typeof dueTime === 'string' && _TIME.test(dueTime)) out.dueTime = dueTime
  const assign = getField(d, 'assign')
  if (assign && typeof assign === 'object') out.assign = _assignPart(assign)
  const note = _short(getField(d, 'note'), 500)
  if (note && !routine) out.note = note
  return out
}

/** 端末へ返す1件 */
export interface TemplateView {
  id: string
  kind: string
  name: string
  data: unknown
  sort: number
  createdBy: string
  createdById: string
  createdAt: string
  updatedAt: string
  deletedAt: string | null
}

type TemplateRowIn = Omit<TaskTemplateRow, 'shop_code' | 'sort' | 'created_by' | 'created_by_id'>
  & { sort?: number | null, created_by?: string | null, created_by_id?: string | null }

const _row = (r: TemplateRowIn): TemplateView => ({
  id: r.id, kind: r.kind, name: r.name, data: _json(r.data_json, {}), sort: r.sort ?? 0,
  createdBy: r.created_by ?? '', createdById: r.created_by_id ?? '', createdAt: r.created_at, updatedAt: r.updated_at, deletedAt: r.deleted_at ?? null,
})

/** GET /store/:code/templates */
export async function handleTemplatesGet(db: D1Database, code: string): Promise<{ ok: true, templates: TemplateView[] }> {
  const since = new Date(Date.now() - 30 * 86400_000).toISOString()
  const rows = (await db.prepare(`
    SELECT * FROM task_templates WHERE shop_code = ? AND (deleted_at IS NULL OR updated_at >= ?) ORDER BY sort, created_at LIMIT 300
  `).bind(code, since).all<TaskTemplateRow>()).results ?? []
  return { ok: true, templates: rows.map(_row) }
}

/** 端末が送った1件（項目は確かめる前） */
export interface TemplateBody {
  id?: unknown
  kind?: unknown
  name?: unknown
  data?: unknown
  sort?: unknown
  updatedAt?: unknown
  deletedAt?: unknown
}

export type TemplateUpsertResult =
  | { _status: number, code?: string, error: string }
  | { ok: true, stale: true }
  | { ok: true, created: boolean, template: TemplateView }

type TemplatePrev = Pick<TaskTemplateRow, 'shop_code' | 'updated_at' | 'created_by' | 'created_by_id' | 'created_at'>
/** 管理者（誰のものでも直せる）の印 */
const _ANY = Symbol('admin')

/** 他店舗の ID・作った人でない・件数の上限なら断る。editor は直す人の ID（管理者は _ANY） */
async function _templateDeny(db: D1Database, code: string, prev: TemplatePrev | null, editor: unknown): Promise<{ _status: number, code?: string, error: string } | null> {
  if (prev && prev.shop_code !== code) return { _status: 404, error: '見つかりません' }   // 他店舗のIDは存在を漏らさない
  if (prev && editor !== _ANY && prev.created_by_id !== editor) {
    return { _status: 403, code: 'template_forbidden', error: 'このお気に入りを直す・外すのは、作った人と管理者だけです' }
  }
  if (prev) return null
  const n = await db.prepare('SELECT COUNT(*) AS n FROM task_templates WHERE shop_code = ? AND deleted_at IS NULL').bind(code).first<{ n: number }>()
  if ((n?.n ?? 0) >= TEMPLATES_MAX) return { _status: 409, code: 'template_limit', error: `お気に入りは${TEMPLATES_MAX}件までです。使わないものを外してください` }
  return null
}

/** POST /store/:code/templates … 足す・直す（名前・並び）・外す（deletedAt）。who は書く人 */
export async function handleTemplateUpsert(
  db: D1Database, code: string, body: TemplateBody = {}, who: { id?: unknown, name?: unknown } = {}, { admin = true }: { admin?: boolean } = {},
): Promise<TemplateUpsertResult> {
  const id = typeof body.id === 'string' ? body.id : ''
  const kind = TEMPLATE_KINDS.find(k => k === body.kind) ?? ''
  const name = _short(body.name, CL_NAME_MAX)
  if (!_ID.test(id) || !kind || !name) return { _status: 400, code: 'invalid_template', error: 'お気に入りの内容が正しくありません（名前を入れてください）' }
  const prev = await db.prepare('SELECT shop_code, updated_at, created_by, created_by_id, created_at FROM task_templates WHERE id = ?').bind(id)
    .first<TemplatePrev>()
  const deny = await _templateDeny(db, code, prev, admin ? _ANY : who.id)
  if (deny) return deny
  const updatedAt = _iso(body.updatedAt) ?? _now()
  if (prev && prev.updated_at > updatedAt) return { ok: true, stale: true }
  const sort = typeof body.sort === 'number' && Number.isInteger(body.sort) ? Math.max(-1e6, Math.min(1e6, body.sort)) : 0
  const made = prev ?? { created_by: _short(who.name, 40), created_by_id: _short(who.id, 64), created_at: updatedAt }
  const row = {
    id, kind, name, data_json: JSON.stringify(cleanTemplateData(kind, body.data)), sort,
    created_by: made.created_by, created_by_id: made.created_by_id,
    created_at: made.created_at, updated_at: updatedAt, deleted_at: _iso(body.deletedAt),
  }
  await db.prepare(`
    INSERT INTO task_templates (id, shop_code, kind, name, data_json, sort, created_by, created_by_id, created_at, updated_at, deleted_at)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(id) DO UPDATE SET
      kind = excluded.kind, name = excluded.name, data_json = excluded.data_json, sort = excluded.sort,
      updated_at = excluded.updated_at, deleted_at = excluded.deleted_at
    WHERE task_templates.shop_code = excluded.shop_code AND task_templates.updated_at <= excluded.updated_at
  `).bind(row.id, code, row.kind, row.name, row.data_json, row.sort, row.created_by, row.created_by_id, row.created_at, row.updated_at, row.deleted_at).run()
  return { ok: true, created: !prev, template: _row(row) }
}
