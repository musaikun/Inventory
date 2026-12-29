// 店のお知らせ（UX-001・migration 0065）。業務と違い、完了・担当・期限を持たない。
// 出すのは「やることを作る」を持つ人、取り下げるのは出した人と管理者。読んだ印は本人の分だけ付ける
import { ctxCan, type AuthCtx } from './staffHandler.js'
import { logStatements, batchWithLog } from './changeLog.js'
import { notifyAssignment } from './pushHandler.js'
import { getField } from './unknownField.js'
import type { NoticeRow } from './d1Rows.js'

export const NOTICE_TITLE_MAX = 60
export const NOTICE_BODY_MAX = 500
/** ホームに出す日数。過ぎたものも行は残る */
export const NOTICE_DAYS = 30
const LIST_MAX = 50
const _ID = /^[\w-]{1,64}$/

interface Scope { db: D1Database, code: string, ctx: AuthCtx, actor: string, name: string }
const deny = () => ({ _status: 403, error: 'この操作はできません' })
const bad = () => ({ _status: 400, error: `件名（${NOTICE_TITLE_MAX}字まで）と内容（${NOTICE_BODY_MAX}字まで）を確認してください` })

async function list({ db, code, ctx, actor }: Scope, now: number) {
  const since = new Date(now - NOTICE_DAYS * 86400_000).toISOString()
  const rows = await db.prepare(`SELECT n.id, n.title, n.body, n.created_by, n.created_by_id, n.created_at, r.read_at FROM notices n
    LEFT JOIN notice_reads r ON r.shop_code = n.shop_code AND r.notice_id = n.id AND r.actor_id = ?
    WHERE n.shop_code = ? AND n.removed_at IS NULL AND n.created_at >= ? ORDER BY n.created_at DESC LIMIT ?`)
    .bind(actor, code, since, LIST_MAX).all<NoticeRow & { read_at: string | null }>()
  return { actor, notices: (rows.results ?? []).map(n => ({ id: n.id, title: n.title, body: n.body, by: n.created_by, at: n.created_at,
    read: n.created_by_id === actor || !!n.read_at, canRemove: ctx.isAdmin || n.created_by_id === actor })) }
}

async function add(s: Scope, input: unknown, nowIso: string, notify?: (title: string) => void) {
  if (!ctxCan(s.ctx, 'task.create')) return deny()
  const id = getField(input, 'id'), t = getField(input, 'title'), b = getField(input, 'body')
  const title = typeof t === 'string' ? t.trim() : '', text = typeof b === 'string' ? b.trim() : ''
  if (typeof id !== 'string' || !_ID.test(id) || !title || !text || title.length > NOTICE_TITLE_MAX || text.length > NOTICE_BODY_MAX) return bad()
  const { db, code, actor, name } = s
  // 同じ id の送り直しは、二重に出さず成功として返す
  if (await db.prepare('SELECT 1 FROM notices WHERE shop_code = ? AND id = ?').bind(code, id).first()) return { ok: true, id }
  const write = db.prepare(`INSERT INTO notices (shop_code, id, title, body, created_by, created_by_id, created_at)
    VALUES (?, ?, ?, ?, ?, ?, ?) ON CONFLICT DO NOTHING`).bind(code, id, title, text, name, actor, nowIso)
  const [r] = await batchWithLog(db, write, logStatements(db, code, { id: actor, name }, [{ target: 'notice', targetId: id, action: 'create', changes: { name: [null, title] } }], { nowIso: nowIso, guard: { sql: 'SELECT 1 FROM notices WHERE shop_code = ? AND id = ? AND created_at = ?', binds: [code, id, nowIso] } }))
  if (r?.meta.changes) notify?.(title)
  return { ok: true, id }
}

async function remove({ db, code, ctx, actor, name }: Scope, id: string, nowIso: string) {
  const row = await db.prepare('SELECT title, created_by_id FROM notices WHERE shop_code = ? AND id = ? AND removed_at IS NULL').bind(code, id).first<Pick<NoticeRow, 'title' | 'created_by_id'>>()
  if (!row) return { _status: 404, error: 'お知らせが見つかりません' }
  if (!ctx.isAdmin && row.created_by_id !== actor) return deny()
  await batchWithLog(db, db.prepare('UPDATE notices SET removed_at = ? WHERE shop_code = ? AND id = ? AND removed_at IS NULL').bind(nowIso, code, id),
    logStatements(db, code, { id: actor, name }, [{ target: 'notice', targetId: id, action: 'delete', changes: { name: [row.title, null] } }], { nowIso: nowIso, guard: { sql: 'SELECT 1 FROM notices WHERE shop_code = ? AND id = ? AND removed_at = ?', binds: [code, id, nowIso] } }))
  return { ok: true }
}

async function read({ db, code, actor }: Scope, ids: unknown, nowIso: string) {
  if (!Array.isArray(ids) || !ids.length || ids.length > LIST_MAX || !ids.every((x: unknown) => typeof x === 'string' && _ID.test(x))) return bad()
  await db.prepare(`INSERT INTO notice_reads (shop_code, notice_id, actor_id, read_at)
    SELECT shop_code, id, ?, ? FROM notices WHERE shop_code = ? AND id IN (SELECT value FROM json_each(?)) ON CONFLICT DO NOTHING`)
    .bind(actor, nowIso, code, JSON.stringify(ids)).run()
  return { ok: true }
}

/** GET …/tasks?notices=1（input なし）と POST …/tasks の { notice }。actor は認証した本人と一致するときだけ */
export async function handleNotices(db: D1Database, code: string, ctx: AuthCtx | null, { name, input, notify, now = Date.now() }: { name: string, input?: unknown, notify?: (title: string) => void, now?: number }) {
  if (!ctx || ctx.shopCode !== code) return deny()
  const s: Scope = { db, code, ctx, actor: ctx.staffId || 'owner', name: name.slice(0, 40) }
  if (input === undefined) return list(s, now)
  if (getField(input, 'actor') !== s.actor) return deny()
  const op = getField(input, 'op'), id = getField(input, 'id'), nowIso = new Date(now).toISOString()
  if (op === 'add') return add(s, input, nowIso, notify)
  if (op === 'read') return read(s, getField(input, 'ids'), nowIso)
  if (op === 'remove' && typeof id === 'string') return remove(s, id, nowIso)
  return bad()
}

/** 出した人のほかの、使っている人の端末へ知らせる */
export async function pushNotice(env: Env, code: string, actor: string, title: string): Promise<void> {
  const rows = await env.DB.prepare(`SELECT DISTINCT actor_id FROM push_subscriptions WHERE shop_code = ? AND actor_id <> ?
    AND (actor_id = 'owner' OR actor_id IN (SELECT id FROM staff WHERE shop_code = ? AND status = 'active'))`).bind(code, actor, code).all<{ actor_id: string }>()
  await Promise.allSettled((rows.results ?? []).map(r => notifyAssignment(env, code, r.actor_id, `お知らせ：${title}`, { tag: 'notice' })))
}
