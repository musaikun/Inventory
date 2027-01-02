// 業務のリマインド（UX-001・0070）。頼んだ本人にだけ、選んだ日時に通知する。毎分の cron から sendDueReminders を呼ぶ
import type { AuthCtx } from './staffHandler.js'
import { getField } from './unknownField.js'
import { jstDateKey } from '../../shared/dateKey.js'
import type { PersonalTaskRow } from './ownWorkRows.js'
import { personalOpen } from './personalTasks.js'

/** task_reminders（0070）。本人だけのリマインド。送ったら消す */
interface TaskReminderRow {
  shop_code: string
  actor_id: string
  task_id: string
  at: string
}
/** 送るときに見る業務と本人（staff に無い 'owner' は role・status が null） */
interface ReminderDueRow {
  body: string
  visibility: string | null
  role: string | null
  status: string | null
}

const MAX = 200, MAX_DAYS = 400, BATCH = 50
// 止まっていた間の古いリマインドは、今さら届いても役に立たないので送らずに片付ける
const LATE_MS = 12 * 3600_000
const bad = (error: string, _status = 400) => ({ _status, error })

/** 自分のみの業務で、その日時にまだ済んでいないもの（本人の分だけ・0073 の Worker から） */
async function _own(db: D1Database, code: string, actor: string, id: string, ms: number): Promise<string | null> {
  const r = await db.prepare('SELECT * FROM personal_tasks WHERE shop_code=? AND actor_id=? AND id=?').bind(code, actor, id).first<PersonalTaskRow>()
  return r && personalOpen(r, jstDateKey(ms)) ? r.body : null
}
export async function listReminders(db: D1Database, code: string, ctx: AuthCtx | null) {
  if (!ctx || ctx.shopCode !== code) return bad('本人のログインが必要です', 403)
  const rows = await db.prepare('SELECT task_id, at FROM task_reminders WHERE shop_code=? AND actor_id=?')
    .bind(code, ctx.staffId || 'owner').all<Pick<TaskReminderRow, 'task_id' | 'at'>>()
  return { ok: true, reminders: rows.results.map(r => ({ taskId: r.task_id, at: r.at })) }
}

/** at が null なら取り消し。日時は未来だけ */
export async function saveReminder(db: D1Database, code: string, ctx: AuthCtx | null, body: unknown, now = Date.now()) {
  if (!ctx || ctx.shopCode !== code) return bad('本人のログインが必要です', 403)
  const actor = ctx.staffId || 'owner', taskId = getField(body, 'taskId'), at = getField(body, 'at')
  if (typeof taskId !== 'string' || !taskId || taskId.length > 64) return bad('業務を確認できません')
  if (at === null) {
    await db.prepare('DELETE FROM task_reminders WHERE shop_code=? AND actor_id=? AND task_id=?').bind(code, actor, taskId).run()
    return { ok: true }
  }
  const ms = typeof at === 'string' ? Date.parse(at) : NaN
  if (!Number.isFinite(ms) || ms > now + MAX_DAYS * 86400_000) return bad('リマインドの日時を確認してください')
  if (ms <= now) return bad('これからの日時を選んでください')
  const task = await db.prepare(`SELECT id FROM tasks WHERE shop_code=? AND id=? AND done_at IS NULL AND deleted_at IS NULL AND (visibility IS NULL OR ?)`)
    .bind(code, taskId, ctx.isAdmin || !ctx.staffId ? 1 : 0).first<{ id: string }>()
  if (!task && await _own(db, code, actor, taskId, ms) === null) return bad('この業務はまだ保存されていないか、終わっています。少し待って、もう一度試してください', 409)
  const iso = new Date(ms).toISOString()
  const r = await db.prepare(`INSERT INTO task_reminders(shop_code,actor_id,task_id,at)
    SELECT ?,?,?,? WHERE (SELECT count(*) FROM task_reminders WHERE shop_code=? AND actor_id=? AND task_id<>?)<?
    ON CONFLICT(shop_code,actor_id,task_id) DO UPDATE SET at=excluded.at`)
    .bind(code, actor, taskId, iso, code, actor, taskId, MAX).run()
  return r.meta.changes ? { ok: true, at: iso } : bad(`リマインドは${MAX}件までです`, 409)
}

export interface DueReminder { code: string, actor: string, taskId: string, text: string }
/**
 * 時間の来たリマインドを取り出す。行を消してから送るので、cron が重なっても二度は届かない。
 * 終えた・消した業務、使えなくなったスタッフ、見えなくなった「管理者だけ」の業務は送らない
 */
export async function takeDueReminders(db: D1Database, now = Date.now()): Promise<DueReminder[]> {
  const iso = new Date(now).toISOString()
  const due = (await db.prepare(`DELETE FROM task_reminders WHERE rowid IN (SELECT rowid FROM task_reminders WHERE at<=? ORDER BY at LIMIT ${BATCH})
    RETURNING shop_code, actor_id, task_id, at`).bind(iso).all<TaskReminderRow>()).results
  const out: DueReminder[] = []
  for (const r of due) {
    if (now - Date.parse(r.at) > LATE_MS) continue
    const t = await db.prepare(`SELECT t.body, t.visibility, s.role, s.status FROM tasks t LEFT JOIN staff s ON s.id=? AND s.shop_code=t.shop_code
      WHERE t.shop_code=? AND t.id=? AND t.done_at IS NULL AND t.deleted_at IS NULL`).bind(r.actor_id, r.shop_code, r.task_id).first<ReminderDueRow>()
    if (!t) {
      // オーナー以外の自分のみの業務は、スタッフを停止・削除したら届けない
      const own = await _own(db, r.shop_code, r.actor_id, r.task_id, Date.parse(r.at))
      const on = r.actor_id === 'owner' || !!(await db.prepare("SELECT id FROM staff WHERE shop_code=? AND id=? AND status='active'").bind(r.shop_code, r.actor_id).first())
      if (own !== null && on) out.push({ code: r.shop_code, actor: r.actor_id, taskId: r.task_id, text: own })
      continue
    }
    if (r.actor_id !== 'owner' && (t.status !== 'active' || (t.visibility && t.role !== 'admin'))) continue
    out.push({ code: r.shop_code, actor: r.actor_id, taskId: r.task_id, text: t.body })
  }
  return out
}
