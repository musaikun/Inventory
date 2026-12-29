/**
 * スタッフごとのログイン（段 2-1・User決定 2026-10-07。設計は docs/proposals.md）。
 *
 * - 管理者（オーナー＝今の店舗ログイン、または role=admin のスタッフ）が1人ずつ招待を出す（10分・1回きり）
 * - スタッフは招待から名前と6桁の暗証番号を入れて申請 → 管理者が承認 → 申請した端末がそのままログインする
 * - 以降は「店舗コード＋名前＋暗証番号」でログイン（失敗は 店舗×名前×端末 で15分に5回まで）
 * - 停止・削除はその人のトークンを即座に消す。削除は行と名前を残し（記録の「○○（削除済み）」用）、暗証番号を消す
 */
import { createJoinTask, resolveJoinTask } from './staffJoinTask.js'
import { logStatements, batchWithLog } from './changeLog.js'
import { _now } from './workerUtils.js'
import { _hashPin, verifyPinHash, extractBearerToken, tokenHash, tokenKeys, pinUpgradeInfo, pinProblem } from './credentials.js'
import { LOGIN_WINDOW_MS, LOGIN_MAX_FAILS, TOKEN_EXPIRY_MS } from './constants.js'
import { entitlement } from './entitlements.js'
import { normalizeGroups, groupsOf, can, DEFAULT_GROUPS } from '../../shared/permissions.js'
import { getField } from './unknownField.js'
import type { AuthTokenRow, StaffInviteRow, StaffLoginAttemptRow, StaffRow, StoreRow } from './d1Rows.js'

/** トークンの持ち主（オーナーは staffId が null・role 'owner'） */
export interface AuthCtx {
  shopCode: string
  staffId: string | null
  role: string
  name: string | null
  /** 権限の足し引き（新しい形 { v: 2, groups } か以前の配列。permissions が読む） */
  grants: unknown
  isAdmin: boolean
}
/** 失敗の答え（ルーターが _status を HTTP の状態に読み替える） */
interface StaffDeny { _status: number, code?: string, error: string }
type StoreInfo = Pick<StoreRow, 'shop_code' | 'store_name' | 'plan' | 'created_at' | 'deleted_at' | 'deletion_pending_at'>

export const STAFF_ROLES = ['arbeit', 'shain', 'admin'] as const
export const INVITE_TTL_MS = 10 * 60 * 1000
const NAME_MAX = 30

const _hex = (bytes: Uint8Array): string => Array.from(bytes, b => b.toString(16).padStart(2, '0')).join('')
const _rand = (n: number): string => _hex(crypto.getRandomValues(new Uint8Array(n)))
async function _sha256(s: string): Promise<string> {
  return _hex(new Uint8Array(await crypto.subtle.digest('SHA-256', new TextEncoder().encode(s))))
}
const _normName = (s: unknown): string => String(s ?? '').normalize('NFKC').trim().replace(/\s+/g, ' ').slice(0, NAME_MAX)
const _nameKey = (s: unknown): string => _normName(s).toLowerCase()

/**
 * トークンから「誰か」を引く。オーナー（staff_id なし）は role='owner'。
 * 停止・削除・承認前のスタッフのトークンは無効（null）。
 */
export async function authContext(db: D1Database, request: Request): Promise<AuthCtx | null> {
  const token = extractBearerToken(request)
  if (!token) return null
  const row = await db.prepare(`
    SELECT a.shop_code, a.staff_id, s.deleted_at, s.deletion_pending_at, s.owner_name
    FROM auth_tokens a JOIN stores s ON s.shop_code = a.shop_code
    WHERE a.token IN (?, ?) AND a.expires_at > datetime('now')
  `).bind(...await tokenKeys(token))
    .first<Pick<AuthTokenRow, 'shop_code' | 'staff_id'> & Pick<StoreRow, 'deleted_at' | 'deletion_pending_at' | 'owner_name'>>()
  if (!row?.shop_code || row.deleted_at || row.deletion_pending_at) return null
  // オーナーはどの端末でも1人（ID 'owner'・名前は店に1つ。User決定 2026-10-14）
  if (!row.staff_id) return { shopCode: row.shop_code, staffId: null, role: 'owner', name: row.owner_name || null, grants: [], isAdmin: true }
  const st = await db.prepare('SELECT id, name, role, status, grants_json FROM staff WHERE id = ? AND shop_code = ?')
    .bind(row.staff_id, row.shop_code).first<Pick<StaffRow, 'id' | 'name' | 'role' | 'status' | 'grants_json'>>()
  if (!st || st.status !== 'active') return null
  return { shopCode: row.shop_code, staffId: st.id, role: st.role, name: st.name, grants: _grants(st), isAdmin: st.role === 'admin' }
}

/**
 * 削除したスタッフの記録を「山田（削除済み）」へ（段 2-2・User決定 2026-10-07）。
 * やったことは残し、名前の後ろに印を付けるだけ。ID で結び付いた記録だけを書き換える。
 * やることは updated_at を進め、各端末が次に取り直したときに新しい名前へ揃うようにする。
 */
async function _markDeletedInRecords(db: D1Database, code: string, id: string, name: string, now: string): Promise<void> {
  const label = `${name}（削除済み）`
  await db.batch([
    db.prepare('UPDATE tasks SET created_by = ?, updated_at = ? WHERE shop_code = ? AND created_by_id = ?').bind(label, now, code, id),
    db.prepare('UPDATE tasks SET done_by = ?, updated_at = ? WHERE shop_code = ? AND done_by_id = ?').bind(label, now, code, id),
    db.prepare('UPDATE movements SET created_by = ? WHERE shop_code = ? AND created_by_id = ?').bind(label, code, id),
    db.prepare('UPDATE sessions SET started_by = ? WHERE shop_code = ? AND started_by_id = ?').bind(label, code, id),
    db.prepare('UPDATE sessions SET completed_by = ? WHERE shop_code = ? AND completed_by_id = ?').bind(label, code, id),
    db.prepare('UPDATE tasks SET assignee_name = ?, updated_at = ? WHERE shop_code = ? AND assignee_id = ?').bind(label, now, code, id),
    // 「全員」の印の名前（{"id":…,"name":…} の並びで保存している）
    db.prepare(`UPDATE tasks SET done_list_json = replace(done_list_json, ?, ?), updated_at = ?
      WHERE shop_code = ? AND instr(done_list_json, ?) > 0`)
      .bind(`"id":${JSON.stringify(id)},"name":${JSON.stringify(name)}`, `"id":${JSON.stringify(id)},"name":${JSON.stringify(label)}`, now, code, `"id":${JSON.stringify(id)},`),
  ])
}

// 管理者（店長）は店に1人（User決定 2026-10-14）。承認待ち・停止中・まだ使われていない招待も数える
const _ADMIN_TAKEN: StaffDeny = { _status: 409, code: 'admin_taken', error: '管理者は店に1人です。今の管理者を別の役割にしてから選んでください' }
async function _adminTaken(db: D1Database, code: string, exceptId: string = ''): Promise<boolean> {
  const st = await db.prepare("SELECT id FROM staff WHERE shop_code = ? AND role = 'admin' AND status IN ('active','stopped','pending') AND id != ? LIMIT 1")
    .bind(code, exceptId).first<Pick<StaffRow, 'id'>>()
  if (st) return true
  const inv = await db.prepare("SELECT id FROM staff_invites WHERE shop_code = ? AND role = 'admin' AND used_at IS NULL AND expires_at > ? LIMIT 1")
    .bind(code, _now()).first<Pick<StaffInviteRow, 'id'>>()
  return !!inv
}

async function _requireAdmin(
  db: D1Database, request: Request, code: string,
): Promise<{ deny: StaffDeny, ctx?: undefined } | { deny?: undefined, ctx: AuthCtx }> {
  const ctx = await authContext(db, request)
  if (!ctx || ctx.shopCode !== code) return { deny: { _status: 401, error: '認証が必要です' } }
  if (!ctx.isAdmin) return { deny: { _status: 403, code: 'forbidden', error: '管理者だけができる操作です' } }
  return { ctx }
}

// 招待で選んだ権限のまとまり（migration 0040）。無い・読めなければ既定（在庫管理とタスク管理）
function _inviteGrants(inv: Pick<StaffInviteRow, 'groups_json'> | null | undefined): string {
  try { const g: unknown = inv?.groups_json ? JSON.parse(inv.groups_json) : null; const groups = getField(g, 'groups'); if (g && Array.isArray(groups)) return JSON.stringify(normalizeGroups(groups)) } catch { /* 既定へ */ }
  return JSON.stringify(normalizeGroups(DEFAULT_GROUPS))
}
function _grants(r: Pick<StaffRow, 'grants_json'> | null | undefined): unknown {
  // 新しい形 { v: 2, groups } はそのまま、以前の形（足し引きの配列）は配列のまま渡す（permissions.groupsOf が読み替える）
  try { const g: unknown = JSON.parse(r?.grants_json || '[]'); return g && typeof g === 'object' ? g : [] } catch { return [] }
}
const _me = (st: Pick<StaffRow, 'id' | 'name' | 'role' | 'grants_json'>): { id: string, name: string, role: string, grants: unknown } => ({ id: st.id, name: st.name, role: st.role, grants: _grants(st) })

/** その人がその操作をできるか（オーナー・管理者は全部） */
export function ctxCan(ctx: Pick<AuthCtx, 'role' | 'grants'> | null | undefined, perm: string): boolean {
  return !!ctx && can(ctx.role, ctx.grants ?? [], perm)
}

/** 管理者の一覧に出す1人 */
export interface StaffView {
  id: string, name: string, role: string, status: string, grants: unknown, groups: string[],
  createdAt: string, approvedAt: string | null, lastSeenAt: string | null,
}
function _staffView(r: StaffRow): StaffView {
  return {
    id: r.id, name: r.name, role: r.role, status: r.status, grants: _grants(r), groups: groupsOf(r.role, _grants(r)),
    createdAt: r.created_at, approvedAt: r.approved_at ?? null, lastSeenAt: r.last_seen_at ?? null,
  }
}

async function _issueToken(db: D1Database, shopCode: string, staffId: string): Promise<string> {
  const token = _rand(24)
  const now = _now()
  const expires = new Date(Date.now() + TOKEN_EXPIRY_MS).toISOString()
  await db.prepare('INSERT INTO auth_tokens (token, shop_code, expires_at, created_at, staff_id) VALUES (?, ?, ?, ?, ?)')
    .bind(await tokenHash(token), shopCode, expires, now, staffId).run()
  return token
}

async function _storeInfo(db: D1Database, code: string): Promise<StoreInfo | null> {
  return db.prepare('SELECT shop_code, store_name, plan, created_at, deleted_at, deletion_pending_at FROM stores WHERE shop_code = ?')
    .bind(code).first<StoreInfo>()
}

// ── 管理者の操作 ───────────────────────────────────────────

/** GET /store/:code/staff … スタッフと、まだ使われていない招待の一覧 */
export async function handleStaffList(
  db: D1Database, request: Request, code: string,
): Promise<StaffDeny | { staff: (StaffView & { lockedUntil: string | null })[], invites: { id: string, name: string, role: string, expiresAt: string }[] }> {
  const { deny } = await _requireAdmin(db, request, code)
  if (deny) return deny
  const { results: staff } = await db.prepare(
    "SELECT * FROM staff WHERE shop_code = ? AND status != 'rejected' ORDER BY created_at",
  ).bind(code).all<StaffRow>()
  const { results: invites } = await db.prepare(
    "SELECT id, name, role, expires_at, created_at FROM staff_invites WHERE shop_code = ? AND used_at IS NULL AND expires_at > ? ORDER BY created_at DESC",
  ).bind(code, _now()).all<Pick<StaffInviteRow, 'id' | 'name' | 'role' | 'expires_at' | 'created_at'>>()
  const locks = await _lockedUntil(db, code)
  return {
    staff: (staff ?? []).map(r => ({ ..._staffView(r), lockedUntil: locks.get(_nameKey(r.name)) ?? null })),
    invites: (invites ?? []).map(i => ({ id: i.id, name: i.name, role: i.role, expiresAt: i.expires_at })),
  }
}

/**
 * 暗証番号の失敗で止まっている人と、止まりが解ける時刻（名前の鍵 → ISO）。
 * 失敗は端末ごとに数えるので、どれかの端末で LOGIN_MAX_FAILS 回に達していれば止まっている。
 * 解けるのは、新しいほうから数えて LOGIN_MAX_FAILS 回目の失敗が窓から外れたとき
 */
async function _lockedUntil(db: D1Database, code: string, nowMs: number = Date.now()): Promise<Map<string, string>> {
  const since = new Date(nowMs - LOGIN_WINDOW_MS).toISOString()
  const { results } = await db.prepare(
    'SELECT staff_key, device_id, attempted_at FROM staff_login_attempts WHERE shop_code = ? AND attempted_at > ? ORDER BY attempted_at DESC',
  ).bind(code, since).all<Pick<StaffLoginAttemptRow, 'staff_key' | 'device_id' | 'attempted_at'>>()
  const byDev = new Map<string, { key: string, at: string[] }>()
  for (const r of results ?? []) {
    const k = r.staff_key + '\u0000' + r.device_id
    let dev = byDev.get(k)
    if (!dev) { dev = { key: r.staff_key, at: [] }; byDev.set(k, dev) }
    dev.at.push(r.attempted_at)
  }
  const out = new Map<string, string>()
  for (const { key, at } of byDev.values()) {
    if (at.length < LOGIN_MAX_FAILS) continue
    // 上で LOGIN_MAX_FAILS 回以上あるのを確かめた
    const until = new Date(Date.parse(at[LOGIN_MAX_FAILS - 1]!) + LOGIN_WINDOW_MS).toISOString()
    const cur = out.get(key)
    if (cur === undefined || cur < until) out.set(key, until)
  }
  return out
}

/**
 * POST /store/:code/staff/invites { name, groups?, admin? }（古い端末は { name, role }）… 招待を出す（生の鍵はこの応答でだけ返す）
 * 肩書きはやめ、招待のときに権限のまとまり（groups）を選ぶ。admin は「スタッフの管理」＝管理者（店に1人）（User 2026-12-02）
 */
export async function handleStaffInvite(
  db: D1Database, request: Request, code: string, body: unknown,
): Promise<StaffDeny | { invite: { id: string, name: string, role: string, expiresAt: string, token: string, groups?: unknown } }> {
  const { deny, ctx } = await _requireAdmin(db, request, code)
  if (deny) return deny
  const name = _normName(getField(body, 'name'))
  const role = getField(body, 'admin') === true ? 'admin'
    : STAFF_ROLES.find(r => r === getField(body, 'role'))
    ?? (Array.isArray(getField(body, 'groups')) ? 'arbeit' : null)
  const groupsJson = Array.isArray(getField(body, 'groups')) ? JSON.stringify(normalizeGroups(getField(body, 'groups'))) : null
  if (!name) return { _status: 400, error: '名前を入れてください' }
  if (!role) return { _status: 400, error: '権限を選んでください' }
  if (role === 'admin' && await _adminTaken(db, code)) return _ADMIN_TAKEN
  const token = _rand(24)
  const id = 'inv_' + _rand(8)
  const expiresAt = new Date(Date.now() + INVITE_TTL_MS).toISOString()
  await db.prepare(
    'INSERT INTO staff_invites (id, shop_code, token_hash, name, role, expires_at, created_at, created_by, groups_json) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)',
  ).bind(id, code, await _sha256(token), name, role, expiresAt, _now(), ctx.staffId ?? 'owner', groupsJson).run()
  return { invite: { id, name, role, expiresAt, token, ...(groupsJson ? { groups: getField(JSON.parse(groupsJson), 'groups') } : {}) } }
}

/** DELETE /store/:code/staff/invites/:id … 招待を取り消す */
export async function handleStaffInviteRevoke(db: D1Database, request: Request, code: string, id: string): Promise<StaffDeny | { ok: true }> {
  const { deny } = await _requireAdmin(db, request, code)
  if (deny) return deny
  await db.prepare('DELETE FROM staff_invites WHERE id = ? AND shop_code = ? AND used_at IS NULL').bind(id, code).run()
  return { ok: true }
}

/**
 * POST /store/:code/staff/:id/:action … approve / reject / stop / resume / delete / role
 * 停止・削除・断るは、その人のトークンを即座に消す。
 */
export async function handleStaffAction(
  db: D1Database, request: Request, { code, id }: { code: string, id: string }, action: string, body: { role?: unknown, groups?: unknown } | null | undefined = {},
): Promise<StaffDeny | { staff: StaffView }> {
  const { deny, ctx } = await _requireAdmin(db, request, code)
  if (deny) return deny
  const st = await db.prepare('SELECT * FROM staff WHERE id = ? AND shop_code = ?').bind(id, code).first<StaffRow>()
  if (!st || st.status === 'deleted') return { _status: 404, error: 'スタッフが見つかりません' }
  if (ctx.staffId && ctx.staffId === id && ['stop', 'delete', 'role', 'grants'].includes(action)) {
    return { _status: 400, error: '自分自身は変えられません。オーナーか他の管理者に頼んでください' }
  }
  const now = _now()
  // 1回の操作の書き込み（状態・トークンの取り消し・変更の記録）は1つの batch で書く（DATA-001）。
  // 以前は別々で、途中で切れると「止めたのにトークンが残る」「止めたのに記録が無い」になり得た
  const stmts: D1PreparedStatement[] = []
  const set = (sql: string, ...args: unknown[]): number => stmts.push(db.prepare(`UPDATE staff SET ${sql}, updated_at = ? WHERE id = ? AND shop_code = ?`).bind(...args, now, id, code))
  const dropTokens = (): number => stmts.push(db.prepare('DELETE FROM auth_tokens WHERE staff_id = ?').bind(id))
  const actor = ctx.staffId ? { id: ctx.staffId, name: ctx.name } : { id: 'owner', name: ctx.name || 'オーナー' }
  let after: { status?: string, role?: string, grants_json?: string }   // 書いた後（記録と画面のため）
  switch (action) {
    case 'approve':
      if (st.status !== 'pending') return { _status: 409, error: '承認待ちではありません' }
      if (st.role === 'admin' && await _adminTaken(db, code, id)) return _ADMIN_TAKEN
      set('status = ?, approved_at = ?, approved_by = ?', 'active', now, ctx.staffId ?? 'owner')
      after = { status: 'active' }
      break
    case 'reject':
      if (st.status !== 'pending') return { _status: 409, error: '承認待ちではありません' }
      set('status = ?, pin_hash = NULL, pending_key_hash = NULL', 'rejected')
      after = { status: 'rejected' }
      break
    case 'stop':
      if (st.status !== 'active') return { _status: 409, error: '使える状態ではありません' }
      set('status = ?', 'stopped'); dropTokens()
      after = { status: 'stopped' }
      break
    case 'resume':
      if (st.status !== 'stopped') return { _status: 409, error: '停止中ではありません' }
      set('status = ?', 'active')
      after = { status: 'active' }
      break
    case 'delete':
      set('status = ?, pin_hash = NULL, pending_key_hash = NULL, deleted_at = ?', 'deleted', now); dropTokens()
      stmts.push(db.prepare('DELETE FROM personal_tasks WHERE shop_code=? AND actor_id=?').bind(code,id))
      stmts.push(db.prepare('DELETE FROM task_reminders WHERE shop_code=? AND actor_id=?').bind(code,id))
      after = { status: 'deleted' }
      break
    case 'role': {
      const role = STAFF_ROLES.find(r => r === body?.role) ?? null
      if (!role) return { _status: 400, error: '役割を選んでください' }
      if (role === 'admin' && await _adminTaken(db, code, id)) return _ADMIN_TAKEN
      // 肩書き（社員・アルバイト）を変えてもできることは変えない: 今のまとまりを新しい形で残す
      const grants = JSON.stringify(normalizeGroups(groupsOf(st.role, _grants(st))))
      set('role = ?, grants_json = ?', role, grants)
      after = { role, grants_json: grants }
      break
    }
    case 'grants': {
      // 人ごとの4つのまとまり（User決定 2026-10-15）
      const grants = JSON.stringify(normalizeGroups(body?.groups))
      set('grants_json = ?', grants)
      after = { grants_json: grants }
      break
    }
    default:
      return { _status: 404, error: 'Not found' }
  }
  // 変更の記録（AUDIT-001）: 誰を・どう変えたか
  const changes: Record<string, unknown> = { name: [st.name, st.name] }
  if (after.status && st.status !== after.status) changes.status = [st.status, after.status]
  if (after.role && st.role !== after.role) changes.role = [st.role, after.role]
  if (after.grants_json !== undefined && (st.grants_json ?? null) !== after.grants_json) changes.groups = [st.grants_json ?? null, after.grants_json]
  await batchWithLog(db, stmts, logStatements(db, code, actor, [{ target: 'staff', targetId: id, action, changes }], { nowIso: now }))
  // 付け足し（名前の印・参加申請のやること）は表示のため。失敗しても操作は済んでいる
  if (action === 'approve') await resolveJoinTask(db, code, { id: id, name: st.name }, '承認しました', actor).catch(() => {})
  if (action === 'reject') await resolveJoinTask(db, code, { id: id, name: st.name }, 'お断りしました', actor).catch(() => {})
  if (action === 'delete') {
    await _markDeletedInRecords(db, code, id, st.name, now).catch((e: unknown) => console.warn('[staff] mark deleted failed:', getField(e, 'message') ?? e))
    if (st.status === 'pending') await resolveJoinTask(db, code, { id: id, name: st.name }, '取り消しました', actor).catch(() => {})
  }
  // 上で読んだ行（消しても行は残す）
  const row = await db.prepare('SELECT * FROM staff WHERE id = ?').bind(id).first<StaffRow>()
  return { staff: _staffView(row!) }
}

// ── 招待を受けた人（ログイン前）─────────────────────────────

async function _liveInvite(db: D1Database, token: unknown): Promise<{ inv: StaffInviteRow, store: StoreInfo } | null> {
  if (typeof token !== 'string' || !/^[0-9a-f]{48}$/.test(token)) return null
  const inv = await db.prepare('SELECT * FROM staff_invites WHERE token_hash = ?').bind(await _sha256(token)).first<StaffInviteRow>()
  if (!inv || inv.used_at || inv.expires_at <= _now()) return null
  const store = await _storeInfo(db, inv.shop_code)
  if (!store || store.deleted_at || store.deletion_pending_at) return null
  return { inv, store }
}

/** GET /staff/invite?token= … 招待の中身（店の名前・名前・役割・期限） */
export async function handleInviteInfo(
  db: D1Database, token: unknown,
): Promise<StaffDeny | { storeName: string | null, shopCode: string, name: string, role: string, expiresAt: string }> {
  const live = await _liveInvite(db, token)
  if (!live) return { _status: 404, code: 'invite_invalid', error: 'この招待は使えません（期限切れ・使用済み・取り消し）。管理者にもう一度出してもらってください' }
  return {
    storeName: live.store.store_name ?? null, shopCode: live.inv.shop_code,
    name: live.inv.name, role: live.inv.role, expiresAt: live.inv.expires_at,
  }
}

/** POST /staff/join { token, name, pin } … 申請。承認を受け取るための鍵を返す */
export async function handleStaffJoin(
  db: D1Database, body: unknown,
): Promise<StaffDeny | { pendingKey: string, shopCode: string, storeName: string | null, name: string, staffId: string, assigneeId: unknown }> {
  const live = await _liveInvite(db, getField(body, 'token'))
  if (!live) return { _status: 404, code: 'invite_invalid', error: 'この招待は使えません（期限切れ・使用済み・取り消し）。管理者にもう一度出してもらってください' }
  const { inv, store } = live
  const name = _normName(getField(body, 'name')) || inv.name
  const pin = String(getField(body, 'pin') ?? '')
  const bad = pinProblem(pin)
  if (bad) return { _status: 400, code: 'weak_pin', error: bad }
  const dup = await db.prepare(
    "SELECT name FROM staff WHERE shop_code = ? AND status IN ('pending','active','stopped')",
  ).bind(inv.shop_code).all<Pick<StaffRow, 'name'>>()
  if ((dup.results ?? []).some(r => _nameKey(r.name) === _nameKey(name))) {
    return { _status: 409, code: 'name_taken', error: 'その名前は店ですでに使われています。名字＋名前など、見分けのつく名前にしてください' }
  }
  // 招待は1回きり。使用済みにするのと人を作るのを1つの batch で（DATA-001。以前は別々で、途中で切れると
  // 招待だけ使われて人がいない＝もう一度申請できない、になり得た）。同時に2回押されても、作られるのは
  // この要求が使用済みにしたとき（used_at がこの時刻）だけ
  const id = 'st_' + _rand(8)
  const pendingKey = _rand(24)
  const now = _now()
  const [used] = await db.batch([
    db.prepare('UPDATE staff_invites SET used_at = ? WHERE id = ? AND used_at IS NULL').bind(now, inv.id),
    db.prepare(`
      INSERT INTO staff (id, shop_code, name, role, pin_hash, status, pending_key_hash, created_at, updated_at, grants_json)
      SELECT ?, ?, ?, ?, ?, 'pending', ?, ?, ?, ?
      WHERE EXISTS (SELECT 1 FROM staff_invites WHERE id = ? AND used_at = ?)
    `).bind(id, inv.shop_code, name, inv.role, await _hashPin(pin), await _sha256(pendingKey), now, now,
      _inviteGrants(inv), inv.id, now),   // 招待で選んだ権限（無ければ在庫管理とタスク管理・User決定 2026-10-15）
  ])
  if (Number(used?.meta?.changes ?? 0) === 0) return { _status: 404, code: 'invite_invalid', error: 'この招待はもう使われています' }
  // 管理者（いなければオーナー）のやることにする（User決定 2026-10-14）
  const assignee = await createJoinTask(db, inv.shop_code, id, name).catch(() => null)
  return { pendingKey, shopCode: inv.shop_code, storeName: store.store_name ?? null, name, staffId: id, assigneeId: assignee?.id ?? null }
}

/**
 * GET /staff/pending?key= … 承認を待つ端末が聞きに来る。承認されたら1回だけトークンを渡す。
 */
export async function handleStaffPending(db: D1Database, key: unknown): Promise<StaffDeny | Record<string, unknown>> {
  if (typeof key !== 'string' || !/^[0-9a-f]{48}$/.test(key)) return { _status: 404, error: 'Not found' }
  const st = await db.prepare('SELECT * FROM staff WHERE pending_key_hash = ?').bind(await _sha256(key)).first<StaffRow>()
  if (!st) return { status: 'gone' }
  if (st.status === 'pending') return { status: 'pending' }
  if (st.status !== 'active') return { status: st.status }
  await db.prepare('UPDATE staff SET pending_key_hash = NULL, last_seen_at = ?, updated_at = ? WHERE id = ?').bind(_now(), _now(), st.id).run()
  const store = await _storeInfo(db, st.shop_code)
  const token = await _issueToken(db, st.shop_code, st.id)
  return {
    status: 'active', token, shopCode: st.shop_code, storeName: store?.store_name ?? null,
    staff: _me(st), ...entitlement(store ?? {}),
  }
}

/** ログインの入力（店舗コードは大文字・暗証番号は数字だけ・端末の ID は64文字まで） */
function _loginInput(body: unknown): { shopCode: string, name: string, pin: string, device: string } {
  return {
    shopCode: String(getField(body, 'shopCode') ?? '').toUpperCase().trim(),
    name: _normName(getField(body, 'name')),
    pin: String(getField(body, 'pin') ?? '').replace(/\D/g, ''),
    device: String(getField(body, 'deviceId') ?? '').slice(0, 64) || 'unknown',
  }
}

/** この端末からこの名前で、直近 LOGIN_WINDOW_MS に LOGIN_MAX_FAILS 回まちがえたか */
async function _loginLocked(db: D1Database, shopCode: string, key: string, device: string): Promise<boolean> {
  const since = new Date(Date.now() - LOGIN_WINDOW_MS).toISOString()
  const fails = await db.prepare(
    'SELECT COUNT(*) AS n FROM staff_login_attempts WHERE shop_code = ? AND staff_key = ? AND device_id = ? AND attempted_at > ?',
  ).bind(shopCode, key, device, since).first<{ n: number }>()
  return (fails?.n ?? 0) >= LOGIN_MAX_FAILS
}

/** POST /auth/staff-login { shopCode, name, pin, deviceId } */
export async function handleStaffLogin(
  db: D1Database, body: unknown,
): Promise<StaffDeny | Record<string, unknown>> {
  const { shopCode, name, pin, device } = _loginInput(body)
  const generic: StaffDeny = { _status: 401, error: '店舗コード・名前・暗証番号を確かめてください' }
  if (!shopCode || !name || !pin) return generic
  const store = await _storeInfo(db, shopCode)
  if (!store || store.deleted_at || store.deletion_pending_at) return generic
  const key = _nameKey(name)
  if (await _loginLocked(db, shopCode, key, device)) {
    return { _status: 429, error: '暗証番号を5回まちがえたため、15分止めています。急ぎのときは管理者に解除してもらってください' }
  }
  const { results } = await db.prepare("SELECT * FROM staff WHERE shop_code = ? AND status IN ('active','stopped','pending')").bind(shopCode).all<StaffRow>()
  const st = (results ?? []).find(r => _nameKey(r.name) === key)
  const fail = async (): Promise<StaffDeny> => {
    await db.prepare('INSERT INTO staff_login_attempts (shop_code, staff_key, device_id, attempted_at) VALUES (?, ?, ?, ?)')
      .bind(shopCode, key, device, _now()).run().catch(() => {})
    return generic
  }
  if (!st || !st.pin_hash) return fail()
  const { ok } = await verifyPinHash(shopCode, pin, st.pin_hash)
  if (!ok) return fail()
  if (st.status === 'pending') return { _status: 403, code: 'pending', error: 'まだ管理者の承認を待っています' }
  if (st.status === 'stopped') return { _status: 403, code: 'stopped', error: 'このアカウントは止められています。管理者に確かめてください' }
  await db.prepare('DELETE FROM staff_login_attempts WHERE shop_code = ? AND staff_key = ? AND device_id = ?').bind(shopCode, key, device).run().catch(() => {})
  await db.prepare('UPDATE staff SET last_seen_at = ? WHERE id = ?').bind(_now(), st.id).run().catch(() => {})
  const token = await _issueToken(db, shopCode, st.id)
  return {
    token, shopCode, storeName: store.store_name ?? null,
    staff: _me(st), ...entitlement(store),
  }
}

/** POST /store/:code/staff/:id/unlock … 暗証番号の失敗で止まったのを解除（管理者） */
export async function handleStaffUnlock(db: D1Database, request: Request, code: string, id: string): Promise<StaffDeny | { ok: true }> {
  const { deny } = await _requireAdmin(db, request, code)
  if (deny) return deny
  const st = await db.prepare('SELECT name FROM staff WHERE id = ? AND shop_code = ?').bind(id, code).first<Pick<StaffRow, 'name'>>()
  if (!st) return { _status: 404, error: 'スタッフが見つかりません' }
  await db.prepare('DELETE FROM staff_login_attempts WHERE shop_code = ? AND staff_key = ?').bind(code, _nameKey(st.name)).run()
  return { ok: true }
}

async function _ownerPinUpgrade(db: D1Database, code: string): Promise<ReturnType<typeof pinUpgradeInfo> | undefined> {
  try {
    const row = await db.prepare('SELECT pin_digits, pin_upgrade_due FROM stores WHERE shop_code = ?').bind(code).first<Pick<StoreRow, 'pin_digits' | 'pin_upgrade_due'>>()
    return pinUpgradeInfo(row)
  } catch { return undefined }   // 列が無い（migration 前）なら何も言わない
}
/** GET /auth/me … いまのトークンは誰か（役割の取り直し用） */
export async function handleMe(db: D1Database, request: Request): Promise<StaffDeny | Record<string, unknown>> {
  const ctx = await authContext(db, request)
  if (!ctx) return { _status: 401, error: '認証が必要です' }
  return {
    shopCode: ctx.shopCode, role: ctx.role,
    staff: ctx.staffId ? { id: ctx.staffId, name: ctx.name, role: ctx.role, grants: ctx.grants } : null,
    // オーナーは1人（ID 'owner'・名前は店に1つ。User決定 2026-10-14）。名前が未定なら null
    owner: ctx.staffId ? null : { id: 'owner', name: ctx.name || null },
    // 店名は別の端末から変わることがある（2026-10-16）
    storeName: (await _storeInfo(db, ctx.shopCode))?.store_name ?? null,
    // オーナーだけ: 暗証番号を6桁に変える期限（D-036）。別の端末でも印を出せるように
    ...(ctx.staffId ? {} : { pinUpgrade: await _ownerPinUpgrade(db, ctx.shopCode) }),
  }
}

/**
 * 定期の掃除（毎時の cron）。プライバシーポリシーの保存期間と合わせる。
 * - 暗証番号の失敗記録: 判定に使う期間（15分）を過ぎたもの
 * - 招待: 期限（発行から10分）を過ぎて15分たったもの（使った・使わないに関わらず）
 * - 開いていた記録（段 2-5）: 90日より古いもの（店ごとの書き込みでも消すが、使われなくなった店の分をここで）
 */
export async function cleanupStaffRecords(db: D1Database, nowMs: number = Date.now(), retentionMs: number = 15 * 60_000): Promise<void> {
  const cutoff = new Date(nowMs - retentionMs).toISOString()
  const old = new Date(nowMs - 90 * 86400_000).toISOString()
  await db.batch([
    db.prepare('DELETE FROM staff_login_attempts WHERE attempted_at <= ?').bind(cutoff),
    db.prepare('DELETE FROM staff_invites WHERE expires_at <= ?').bind(cutoff),
    db.prepare('DELETE FROM work_sessions WHERE last_seen_at < ?').bind(old),
  ])
}
