import { takeDueReminders } from './taskReminders.js'
import { remindRework } from './taskRework.js'
import { cleanupExpiredTokens } from './tokenRotation.js'
import { cleanupErrors } from './errorLog.js'
import { JOIN_KIND, joinTaskText, responsibleAdmin } from './staffJoinTask.js'
import { backfillItemIds } from './itemIdBackfill.js'
import { sendWebPush } from './webPush.js'
import { cleanupExpiredAccountDeletionRecords } from './accountDeletion.js'
import { cleanupOAuth } from './oauth.js'
import { cleanupExpiredSecurityRecords } from './rateLimiter.js'
import { cleanupStaffRecords } from './staffHandler.js'
import { moveConfigSplit } from './storeHandler.js'
import { sealLedgers } from './ledgerSeal.js'
import { sealSessionAudits } from './auditSeal.js'
import { prefsFor, planNotifications, usualHour, DEFAULT_HOUR, jstParts, SENT_KEEP_DAYS } from './pushPlan.js'
import { utcDateKey } from '../../shared/dateKey.js'
import { getField } from './unknownField.js'
import type { PushSub, Vapid } from './webPush.js'
import type { PushPrefs } from './pushPlan.js'
import type { PushSubscriptionRow, SessionRow, StoreConfigRow, TaskRow, WorkSessionRow } from './d1Rows.js'

/** 失敗の答え（ルーターが _status を HTTP の状態に読み替える） */
interface PushDeny { _status: number, code: string, error: string }
type SubRow = Pick<PushSubscriptionRow, 'endpoint' | 'p256dh' | 'auth'>
type SubActorRow = SubRow & Pick<PushSubscriptionRow, 'actor_id'>
/** 知らせるやること（taskWrite が返す形。中身は確かめずに文にする） */
interface TaskNotice {
  date?: unknown, dueTime?: unknown, text?: unknown, createdBy?: unknown,
  assign?: unknown, assigneeId?: unknown, visibility?: unknown,
}

const MAX_PUSH_ENDPOINT_CHARS = 2048

function _decodeBase64Url(value: unknown): Uint8Array | null {
  if (typeof value !== 'string' || value.length === 0 || value.length > 512) return null
  if (!/^[A-Za-z0-9_-]+={0,2}$/.test(value)) return null
  const unpadded = value.replace(/=+$/, '')
  if (unpadded.length % 4 === 1) return null
  try {
    const base64 = unpadded.replace(/-/g, '+').replace(/_/g, '/')
      + '='.repeat((4 - (unpadded.length % 4)) % 4)
    return Uint8Array.from(atob(base64), char => char.charCodeAt(0))
  } catch (_) {
    return null
  }
}

function _normalizePushEndpoint(value: unknown): string | null {
  if (typeof value !== 'string' || value !== value.trim() || value.length === 0 || value.length > MAX_PUSH_ENDPOINT_CHARS) {
    return null
  }
  try {
    const url = new URL(value)
    const hostname = url.hostname.toLowerCase()
    const isIpLiteral = hostname.startsWith('[') || /^\d{1,3}(\.\d{1,3}){3}$/.test(hostname)
    if (
      url.protocol !== 'https:' || url.username || url.password || url.hash
      || (url.port && url.port !== '443')
      || !hostname.includes('.') || hostname === 'localhost' || hostname.endsWith('.local') || isIpLiteral
    ) return null
    return url.href
  } catch (_) {
    return null
  }
}

function _validatePushSubscription(sub: unknown): PushSub | null {
  if (!sub || typeof sub !== 'object' || Array.isArray(sub)) return null
  const endpoint = _normalizePushEndpoint(getField(sub, 'endpoint'))
  const keys = getField(sub, 'keys')
  if (!endpoint || !keys || typeof keys !== 'object' || Array.isArray(keys)) return null
  const p256dh = getField(keys, 'p256dh'), auth = getField(keys, 'auth')
  // _decodeBase64Url は文字でなければ null（下で読めたものは文字）
  if (typeof p256dh !== 'string' || typeof auth !== 'string') return null
  const publicKey = _decodeBase64Url(p256dh)
  const authSecret = _decodeBase64Url(auth)
  // Push API / RFC 8291: uncompressed P-256 public key (65 octets, 0x04) + 16-octet auth secret.
  if (!publicKey || publicKey.length !== 65 || publicKey[0] !== 0x04) return null
  if (!authSecret || authSecret.length !== 16) return null
  return { endpoint, p256dh, auth }
}

function _vapid(env: Env): Vapid | null {
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) return null
  return { publicKey: env.VAPID_PUBLIC_KEY, privateKey: env.VAPID_PRIVATE_KEY, subject: env.VAPID_SUBJECT || 'mailto:support@tanaoro.com' }
}

/**
 * 1件送る。戻り値は送り先（FCM・Apple など）の HTTP 状態コード。送れなかったら 0。
 * 404/410 は購読が消えている（アプリの削除・許可の取り消し）ので、こちらでも消す。
 */
async function _send(env: Env, sub: PushSub, payload: unknown): Promise<number> {
  const vapid = _vapid(env)
  if (!vapid) return 0
  try {
    const status = await sendWebPush(sub, payload, vapid)
    if (status === 404 || status === 410) {
      await env.DB.prepare('DELETE FROM push_subscriptions WHERE endpoint = ?').bind(sub.endpoint).run()
    }
    if (status >= 300) console.warn('[push] send rejected:', status, new URL(sub.endpoint).host)
    return status
  } catch (err) {
    console.warn('[push] send failed:', getField(err, 'message') ?? err)
    return 0
  }
}

/** @param {string} [actorId] この端末が誰のものか（スタッフ ID、オーナーは端末 ID。担当の通知に使う） */
export async function savePushSubscription(
  db: D1Database, shopCode: string, sub: unknown, actorId: string | null = null,
): Promise<PushDeny | { ok: true }> {
  const validated = _validatePushSubscription(sub)
  if (!validated) {
    return { _status: 400, code: 'invalid_subscription', error: 'Push購読情報が不正です' }
  }
  const owner = await db.prepare(
    'SELECT shop_code FROM push_subscriptions WHERE endpoint = ?'
  ).bind(validated.endpoint).first<Pick<PushSubscriptionRow, 'shop_code'>>()
  if (owner && owner.shop_code !== shopCode) {
    return { _status: 409, code: 'subscription_conflict', error: 'このPush購読は別の店舗に登録されています' }
  }

  // 以前の端末は通知の設定（prefs）も送ってくるが、読まない（2026-10-16 から設定は無い）
  const result = await db.prepare(`
    INSERT INTO push_subscriptions (shop_code, endpoint, p256dh, auth, actor_id)
    VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(endpoint) DO UPDATE SET
      p256dh     = excluded.p256dh,
      auth       = excluded.auth,
      actor_id   = COALESCE(excluded.actor_id, push_subscriptions.actor_id),
      updated_at = datetime('now')
    WHERE push_subscriptions.shop_code = excluded.shop_code
  `).bind(shopCode, validated.endpoint, validated.p256dh, validated.auth, actorId || null).run()
  if (Number(result?.meta?.changes ?? 1) === 0) {
    return { _status: 409, code: 'subscription_conflict', error: 'このPush購読は別の店舗に登録されています' }
  }
  return { ok: true }
}

export async function deletePushSubscription(db: D1Database, shopCode: string, endpoint: unknown): Promise<PushDeny | { ok: true }> {
  const normalized = _normalizePushEndpoint(endpoint)
  if (!normalized) {
    return { _status: 400, code: 'invalid_subscription', error: 'Push購読情報が不正です' }
  }
  await db.prepare('DELETE FROM push_subscriptions WHERE shop_code = ? AND endpoint = ?')
    .bind(shopCode, normalized).run()
  await db.prepare('DELETE FROM push_sent WHERE endpoint = ? AND NOT EXISTS (SELECT 1 FROM push_subscriptions WHERE endpoint = ?)')
    .bind(normalized, normalized).run()
  return { ok: true }
}

/**
 * PUT /store/:code/push/prefs … この端末が誰のものかを揃える（購読済みの端末だけ）。
 * 道の名前は通知の設定があったころのまま（以前の端末も呼ぶ）。送られてくる prefs は読まない。
 * スタッフが入れ替わった共有端末でも、起動・ログインのたびに今の人へ揃う
 */
export async function savePushOwner(
  db: D1Database, shopCode: string, body: unknown, actorId: string | null = null,
): Promise<PushDeny | { ok: true }> {
  const endpoint = _normalizePushEndpoint(getField(body, 'endpoint'))
  if (!endpoint) return { _status: 400, code: 'invalid_subscription', error: 'Push購読情報が不正です' }
  const result = await db.prepare('UPDATE push_subscriptions SET actor_id = COALESCE(?, actor_id), updated_at = datetime(\'now\') WHERE shop_code = ? AND endpoint = ?')
    .bind(actorId || null, shopCode, endpoint).run()
  if (Number(result?.meta?.changes ?? 0) === 0) {
    return { _status: 404, code: 'not_subscribed', error: 'この端末は通知を受け取る設定になっていません' }
  }
  return { ok: true }
}

/** POST /store/:code/push/test … この端末へ試しの通知を1件送る */
export async function sendTestPush(env: Env, shopCode: string, body: unknown): Promise<PushDeny | { ok: true }> {
  const endpoint = _normalizePushEndpoint(getField(body, 'endpoint'))
  if (!endpoint) return { _status: 400, code: 'invalid_subscription', error: 'Push購読情報が不正です' }
  if (!env.VAPID_PUBLIC_KEY || !env.VAPID_PRIVATE_KEY) {
    return { _status: 503, code: 'push_not_configured', error: '通知を送る準備がサーバーでできていません' }
  }
  const sub = await env.DB.prepare('SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE shop_code = ? AND endpoint = ?')
    .bind(shopCode, endpoint).first<SubRow>()
  if (!sub) return { _status: 404, code: 'not_subscribed', error: 'この端末は通知を受け取る設定になっていません' }
  const status = await _send(env, sub, { title: 'pantops', body: '通知のテストです。この端末で受け取れています🔔', tag: 'test', url: '/' })
  if (status >= 200 && status < 300) return { ok: true }
  if (status === 404 || status === 410) {
    return { _status: 410, code: 'subscription_gone', error: 'この端末の通知の受け付けが無効になっていました。もう一度ONにしてください' }
  }
  return { _status: 502, code: 'push_failed', error: `通知を送れませんでした（送り先の応答 ${status || 'なし'}）` }
}

/** 毎分の cron: 時間の来たリマインドを本人の端末へ（UX-001） */
export async function sendDueReminders(env: Env, nowMs: number = Date.now()): Promise<number> {
  if (!env.DB || !env.VAPID_PUBLIC_KEY) return 0
  const due = await takeDueReminders(env.DB, nowMs)
  await Promise.allSettled(due.map(r => notifyAssignment(env, r.code, r.actor, `リマインド：${r.text}`, { tag: `remind-${r.taskId}` })))
  return due.length
}

export async function handleCron(env: Env): Promise<void> {
  if (!env.DB) return
  try {
    await cleanupExpiredAccountDeletionRecords(env.DB)
  } catch (error) {
    console.error('[account-deletion] scheduled cleanup failed:', getField(error, 'message') ?? error)
  }
  try {
    await cleanupExpiredSecurityRecords(env.DB)
  } catch (error) {
    console.error(JSON.stringify({
      event: 'security-record-cleanup-failed',
      error: getField(error, 'message') ?? String(error),
    }))
  }
  try {
    await cleanupStaffRecords(env.DB)
  } catch (error) {
    console.warn('[staff] cleanup failed:', getField(error, 'message') ?? error)
  }
  try {
    await cleanupExpiredTokens(env.DB)   // 期限の切れたログインのトークン（SEC-006。以前は残り続けていた）
  } catch (error) {
    console.warn('[token] cleanup failed:', getField(error, 'message') ?? error)
  }
  await cleanupOAuth(env.DB)   // AI の「つなぐ」の切れた要求・トークンと、使われないアプリの登録（失敗は中で警告だけ・oauth.ts）
  try {
    await cleanupErrors(env.DB)   // エラーの記録は30日（OBS-001）
  } catch (error) {
    console.warn('[errors] cleanup failed:', getField(error, 'message') ?? error)
  }
  try {
    await env.DB.prepare('DELETE FROM push_sent WHERE sent_at < datetime(\'now\', ?)').bind(`-${SENT_KEEP_DAYS} days`).run()
  } catch (error) {
    console.warn('[push] sent-mark cleanup failed:', getField(error, 'message') ?? error)
  }
  try {
    // 古い明細へ品目の ID を埋める（ITEM-001 I-3）。終わった後は部分 index を1回読むだけ
    const r = await backfillItemIds(env.DB)
    if (r.updated) console.log(JSON.stringify({ event: 'item-id-backfill', stores: r.stores, updated: r.updated }))
  } catch (error) {
    console.warn('[item-id] backfill failed:', getField(error, 'message') ?? error)
  }
  try {
    // 設定の置き方（塊・品目ごとの行）を CONFIG_SPLIT へ少しずつそろえる（CAP-001 段2）
    const r = await moveConfigSplit(env.DB)
    if (r.moved) console.log(JSON.stringify({ event: 'config-split-move', moved: r.moved }))
  } catch (error) {
    console.warn('[config] split move failed:', getField(error, 'message') ?? error)
  }
  try {
    // 完了した棚卸の操作ログの指紋を変更の記録へ（REC-004）。下の封で鎖に入る
    const r = await sealSessionAudits(env.DB)
    if (r.sealed) console.log(JSON.stringify({ event: 'audit-seal', sealed: r.sealed }))
  } catch (error) {
    console.warn('[audit] seal failed:', getField(error, 'message') ?? error)
  }
  try {
    // 記録の封（REC-001）: 前回の続きから、店ごとに増えた変更の記録を封にする
    const r = await sealLedgers(env.DB)
    if (r.rows) console.log(JSON.stringify({ event: 'ledger-seal', sealed: r.sealed, rows: r.rows }))
  } catch (error) {
    console.warn('[ledger] seal failed:', getField(error, 'message') ?? error)
  }
  try {
    await remindJoinTasks(env)
  } catch (error) {
    console.warn('[push] join reminder failed:', getField(error, 'message') ?? error)
  }
  try {
    await remindRework(env.DB, (code, to, body) => notifyAssignment(env, code, to, body, { tag: 'task-rework' }))
  } catch (error) {
    console.warn('[push] rework reminder failed:', getField(error, 'message') ?? error)
  }
  try {
    await remindStaleProgress(env)
  } catch (error) {
    console.warn('[push] stale progress reminder failed:', getField(error, 'message') ?? error)
  }
  if (!env.VAPID_PUBLIC_KEY) return
  try {
    await sendScheduledPushes(env, new Date())
  } catch (error) {
    console.error('[push] scheduled send failed:', getField(error, 'message') ?? error)
  }
}

/**
 * 毎時の通知（User決定 2026-10-05）。いま送るものを決めて送る（設定は全員同じ。時刻だけ人ごと・pushPlan.js）。
 * 同じ通知は push_sent の印で一度だけ。店舗のデータは、その店に今送るものがありそうなときだけ読む。
 */
export async function sendScheduledPushes(env: Env, now: Date): Promise<void> {
  const db = env.DB
  const t = jstParts(now)
  const { results: rows } = await db.prepare(
    'SELECT shop_code, endpoint, p256dh, auth, actor_id FROM push_subscriptions',
  ).all<Pick<PushSubscriptionRow, 'shop_code'> & SubActorRow>()
  const byShop = new Map<string, { sub: SubActorRow, prefs?: PushPrefs }[]>()
  for (const r of rows ?? []) {
    let list = byShop.get(r.shop_code)
    if (!list) { list = []; byShop.set(r.shop_code, list) }
    list.push({ sub: r })
  }
  const until = utcDateKey(Date.UTC(t.y, t.m - 1, t.d + 7))
  for (const [shop, list] of byShop) {
    // 日付で知らせる通知の時刻は、その人がいつも最初にアプリを開く時刻（User決定 2026-10-16）
    const hours = await _usualHours(db, shop, now)
    for (const x of list) x.prefs = prefsFor(hours.get(x.sub.actor_id) ?? DEFAULT_HOUR)
    // 上の行で全員に prefs を付けた
    const daily = list.some(x => x.prefs!.hour === t.hour)
    const order = list.some(x => x.prefs!.orderDeadline.on)
    let lastCompletedAt: string | null = null, staleSessionIds: string[] = [], openTasks: { date: string, text: string }[] = [], schedules: unknown[] = []
    if (daily) {
      const last = await db.prepare(
        "SELECT MAX(ended_at) AS at FROM sessions WHERE shop_code = ? AND status = 'completed' AND type = 'stock' AND deleted_at IS NULL AND import_batch_id IS NULL",
      ).bind(shop).first<{ at: SessionRow['ended_at'] }>()
      lastCompletedAt = last?.at ?? null
      const { results: stale } = await db.prepare(`
        SELECT id FROM sessions
        WHERE shop_code = ? AND status = 'active' AND deleted_at IS NULL
          AND started_at < datetime('now', '-24 hours') AND started_at > datetime('now', '-7 days')
      `).bind(shop).all<Pick<SessionRow, 'id'>>()
      staleSessionIds = (stale ?? []).map(r => r.id)
      const { results: tasks } = await db.prepare(`
        SELECT task_date, body FROM tasks
        WHERE shop_code = ? AND task_date >= ? AND task_date <= ? AND done_at IS NULL AND deleted_at IS NULL
          AND visibility IS NULL   -- 管理者だけのやることは、店の全端末へのまとめの通知には入れない（2026-10-15）
          AND (category IS NULL OR category <> 'event')   -- イベントはやることではない（2026-11-11）
        ORDER BY created_at
      `).bind(shop, t.key, until).all<Pick<TaskRow, 'task_date' | 'body'>>()
      openTasks = (tasks ?? []).map(r => ({ date: r.task_date, text: r.body }))
    }
    if (order) {
      const cfg = await db.prepare('SELECT config_json FROM store_configs WHERE shop_code = ?').bind(shop).first<Pick<StoreConfigRow, 'config_json'>>()
      let raw: unknown
      try { raw = getField(JSON.parse(cfg?.config_json ?? '{}'), 'orderSchedules') ?? [] } catch (_) { raw = [] }
      schedules = Array.isArray(raw) ? raw : []
    }
    for (const { sub, prefs } of list) {
      const plan = planNotifications({ now, prefs: prefs!, lastCompletedAt, staleSessionIds, openTasks, schedules })
      for (const n of plan) {
        const mark = await db.prepare('INSERT OR IGNORE INTO push_sent (endpoint, sent_key) VALUES (?, ?)')
          .bind(sub.endpoint, n.key).run()
        if (Number(mark?.meta?.changes ?? 0) === 0) continue   // もう送った
        await _send(env, sub, n.payload)
      }
    }
  }
}

/** 店の人ごとの「いつも最初に開く時刻」（直近28日の開いた記録から） */
async function _usualHours(db: D1Database, shop: string, now: Date): Promise<Map<string | null, number>> {
  const since = new Date(now.getTime() - 28 * 86400_000).toISOString()
  const { results } = await db.prepare(
    'SELECT actor_id, started_at FROM work_sessions WHERE shop_code = ? AND started_at >= ?',
  ).bind(shop, since).all<Pick<WorkSessionRow, 'actor_id' | 'started_at'>>()
  const by = new Map<string, string[]>()
  for (const r of results ?? []) {
    let list = by.get(r.actor_id)
    if (!list) { list = []; by.set(r.actor_id, list) }
    list.push(r.started_at)
  }
  const out = new Map<string | null, number>()
  for (const [id, list] of by) {
    const h = usualHour(list)
    if (h !== null) out.set(id, h)
  }
  return out
}

/**
 * やることが追加されたことを、同じ店舗の他の端末へ知らせる（User決定 2026-10-04）。
 * 追加した端末の購読（exceptEndpoint）には送らない。通知の許可を出していない端末には届かない。
 */
function _taskWhen(task: TaskNotice | null | undefined): string {
  if (task?.date === '') return 'いつか '   // 日付を決めていないやること
  const [, m, d] = String(task?.date ?? '').split('-').map(Number)
  return (m && d ? `${m}/${d}` : '') + (task?.dueTime ? ` ${task.dueTime}` : '') + (m && d ? ' ' : '')
}

export async function notifyTaskAdded(env: Env, shopCode: string, task: TaskNotice | null | undefined, exceptEndpoint: string = ''): Promise<void> {
  if (!env.DB || !env.VAPID_PUBLIC_KEY) return
  const { results: subs } = await env.DB.prepare(
    'SELECT endpoint, p256dh, auth, actor_id FROM push_subscriptions WHERE shop_code = ?',
  ).bind(shopCode).all<SubActorRow>()
  const who = task?.createdBy ? `${task.createdBy}さん` : 'だれか'
  const when = _taskWhen(task)
  const assignee = task?.assign === 'person' ? task.assigneeId : null
  // 管理者だけのやること（2026-10-15）はオーナーと管理者の端末にだけ
  const admins = task?.visibility === 'admins' ? await _adminActorIds(env.DB, shopCode) : null
  for (const sub of (subs ?? [])) {
    if (exceptEndpoint && sub.endpoint === exceptEndpoint) continue
    if (admins && !admins.has(sub.actor_id)) continue
    if (assignee && sub.actor_id === assignee) continue   // 担当の人には notifyTaskAssigned が別に送る
    await _send(env, sub, {
      title: 'pantops',
      body:  `${who}がやることを追加しました：${when}${task?.text ?? ''}`,
      tag:   'task',
      url:   '/',
    })
  }
}

/** オーナーと管理者（役割 admin）の「誰が」（push_subscriptions.actor_id） */
async function _adminActorIds(db: D1Database, shopCode: string): Promise<Set<string | null>> {
  const rows = (await db.prepare("SELECT id FROM staff WHERE shop_code = ? AND role = 'admin' AND status = 'active'").bind(shopCode).all<{ id: string }>()).results ?? []
  return new Set<string | null>(['owner', ...rows.map(r => r.id)])
}

/** 担当になった人の端末にだけ「あなたの担当」を送る（TODO 本格化 A）。端末が誰のものかは push_subscriptions.actor_id */
export async function notifyTaskAssigned(env: Env, shopCode: string, task: TaskNotice | null | undefined, exceptEndpoint: string = ''): Promise<void> {
  if (!env.DB || !env.VAPID_PUBLIC_KEY || task?.assign !== 'person' || !task.assigneeId) return
  return notifyAssignment(env,shopCode,task.assigneeId,`あなたの担当になりました：${_taskWhen(task)}${task.text ?? ''}`,{exceptEndpoint,tag:'task-assigned'})
}

export async function notifyAssignment(env: Env, shopCode:string, actorId:unknown, body:string, {exceptEndpoint='',tag='task-change'}:{exceptEndpoint?:string,tag?:string}={}): Promise<void> {
  if (!env.DB || !env.VAPID_PUBLIC_KEY || !actorId) return
  const { results: subs } = await env.DB.prepare(
    'SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE shop_code = ? AND actor_id = ?',
  ).bind(shopCode, actorId).all<SubRow>()
  for (const sub of (subs ?? [])) {
    if (exceptEndpoint && sub.endpoint === exceptEndpoint) continue
    await _send(env, sub, { title: 'pantops', body, tag, url: '/' })
  }
}

/**
 * スタッフが参加を申請したことを、受け持つ人（管理者・いなければオーナー）の端末にだけ知らせる。
 * 以前は店の全端末へ送っていて、承認できないスタッフにも届いていた（User決定 2026-10-14）
 */
export async function notifyStaffJoin(env: Env, shopCode: string, name: string, assigneeId: unknown = null): Promise<void> {
  if (!env.DB || !env.VAPID_PUBLIC_KEY) return
  const to = assigneeId || (await responsibleAdmin(env.DB, shopCode)).id
  const { results: subs } = await env.DB.prepare(
    'SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE shop_code = ? AND actor_id = ?',
  ).bind(shopCode, to).all<SubRow>()
  for (const sub of (subs ?? [])) {
    await _send(env, sub, { title: 'pantops', body: joinTaskText(name), tag: 'staff-join', url: '/' })
  }
}

/**
 * 進行中のやることが止まっていたら知らせる（User決定 2026-10-26。次に見る日を選ばない代わり）。
 * 動き（作った・直した・経過を書いた）から 3日で担当の人（いなければ作った人）、5日で管理者へ。
 * 「待ち」は相手を待っているので 5日・8日。動きがあればまた数え直す（reminded_at が最後の動きより前なら未通知）。
 * 毎時の cron から呼ぶ。端末が無ければ知らせた印だけ付ける
 */
export const STALE_DAYS: { readonly [progress: string]: readonly [number, number] | undefined, doing: readonly [number, number], waiting: readonly [number, number] } = { doing: [3, 5], waiting: [5, 8] }
export async function remindStaleProgress(env: Env, nowMs: number = Date.now()): Promise<number> {
  const DAY = 86400_000
  const since = new Date(nowMs - STALE_DAYS.doing[0] * DAY).toISOString()
  const rows = (await env.DB.prepare(`
    SELECT id, shop_code, body, progress, assign_mode, assignee_id, created_by_id, created_at, updated_at, last_note_at, reminded_at FROM tasks
    WHERE progress IS NOT NULL AND done_at IS NULL AND deleted_at IS NULL
      AND MAX(created_at, COALESCE(updated_at, ''), COALESCE(last_note_at, '')) <= ? LIMIT 100
  `).bind(since).all<Pick<TaskRow, 'id' | 'shop_code' | 'body' | 'progress' | 'assign_mode' | 'assignee_id' | 'created_by_id' | 'created_at' | 'updated_at' | 'last_note_at' | 'reminded_at'>>()).results ?? []
  let sent = 0
  for (const t of rows) {
    const last = [t.created_at, t.updated_at, t.last_note_at].filter(Boolean).sort().pop()
    // created_at は空でない（無ければ前も NaN になって数えない）
    const lastMs = Date.parse(last!)
    const [d1, d2] = STALE_DAYS[String(t.progress)] ?? STALE_DAYS.doing
    const idle = (nowMs - lastMs) / DAY
    const want = idle >= d2 ? 2 : idle >= d1 ? 1 : 0
    const remMs = t.reminded_at ? Date.parse(t.reminded_at) : null
    const done = remMs == null || remMs < lastMs ? 0 : remMs < lastMs + d2 * DAY ? 1 : 2
    if (want <= done) continue
    await env.DB.prepare('UPDATE tasks SET reminded_at = ? WHERE id = ? AND shop_code = ?').bind(new Date(nowMs).toISOString(), t.id, t.shop_code).run()
    sent++
    if (!env.VAPID_PUBLIC_KEY) continue
    const to = want === 2 ? (await responsibleAdmin(env.DB, t.shop_code)).id : (t.assign_mode === 'person' && t.assignee_id ? t.assignee_id : t.created_by_id)
    if (!to) continue
    const { results: subs } = await env.DB.prepare(
      'SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE shop_code = ? AND actor_id = ?',
    ).bind(t.shop_code, to).all<SubRow>()
    for (const sub of (subs ?? [])) {
      await _send(env, sub, { title: 'pantops', body: `${Math.floor(idle)}日 動きがありません：${t.body}`, tag: `stale-${t.id}`, url: '/' })
    }
  }
  return sent
}

/**
 * 参加申請のやることが1日たっても終わっていなければ、担当へもう一度知らせる（その後も1日ごと）。
 * 毎時の cron から呼ぶ。担当の端末が無ければ知らせた印だけ付ける
 */
export async function remindJoinTasks(env: Env, nowMs: number = Date.now()): Promise<number> {
  const due = new Date(nowMs - 24 * 3600_000).toISOString()
  const rows = (await env.DB.prepare(`
    SELECT id, shop_code, assignee_id, body FROM tasks
    WHERE kind = ? AND done_at IS NULL AND deleted_at IS NULL AND COALESCE(reminded_at, created_at) <= ? LIMIT 50
  `).bind(JOIN_KIND, due).all<Pick<TaskRow, 'id' | 'shop_code' | 'assignee_id' | 'body'>>()).results ?? []
  for (const t of rows) {
    await env.DB.prepare('UPDATE tasks SET reminded_at = ? WHERE id = ?').bind(new Date(nowMs).toISOString(), t.id).run()
    if (!env.VAPID_PUBLIC_KEY) continue
    const { results: subs } = await env.DB.prepare(
      'SELECT endpoint, p256dh, auth FROM push_subscriptions WHERE shop_code = ? AND actor_id = ?',
    ).bind(t.shop_code, t.assignee_id).all<SubRow>()
    for (const sub of (subs ?? [])) {
      await _send(env, sub, { title: 'pantops', body: `まだ決まっていません：${t.body}`, tag: `staff-join-${t.id}`, url: '/' })
    }
  }
  return rows.length
}
