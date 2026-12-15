// ログイン中の表示と作業の記録（スタッフのログイン 段 2-5・User決定 2026-10-07）。
//
// - 店の常時接続（SYNC-2 段2・StoreFeedDO）がつながっている間は、DO がつないだとき・90秒ごと・切れたときにこれを呼ぶ。
//   つながらない端末は、アプリを開いている間 90秒ごとに POST /presence（閉じるときは state: 'off'）
// - 1回＝ work_sessions の1行。前の知らせから5分以内なら同じ1回を延ばし、それより空いたら別の1回
// - いま開いている＝閉じた知らせが無く、最後の知らせから150秒以内
// - 見られるのは管理者だけ（GET /presence。権限 monitor）。スタッフの画面には「管理者から見える」と出す
import type { StaffRow, WorkSessionRow } from './d1Rows.js'

const ONLINE_MS   = 150_000
const CONTINUE_MS = 5 * 60_000
const KEEP_DAYS   = 90

const _short = (v: unknown, n: number): string => (typeof v === 'string' ? v.trim().slice(0, n) : '')

/** 知らせた人（index.js の _actor・StoreFeedDO のつないだ人）。名前は確かめる前 */
export interface PresenceActor {
  id?: string
  name?: unknown
  staff?: unknown
  staffId?: string
}

export async function handlePresenceBeat(
  db: D1Database, code: string, actor: PresenceActor | null | undefined, state: 'on' | 'off' = 'on', nowMs: number = Date.now(),
): Promise<{ ok: true } | { _status: number, error: string }> {
  if (!actor?.id) return { _status: 400, error: '誰か分かりません' }
  const now = new Date(nowMs).toISOString()
  const name = _short(actor.name, 40) || '名前未設定'
  const last = await db.prepare(`
    SELECT id, last_seen_at, closed_at FROM work_sessions
    WHERE shop_code = ? AND actor_id = ? ORDER BY last_seen_at DESC LIMIT 1
  `).bind(code, actor.id).first<Pick<WorkSessionRow, 'id' | 'last_seen_at' | 'closed_at'>>()
  const closed = state === 'off' ? now : null
  if (last && nowMs - Date.parse(last.last_seen_at) <= CONTINUE_MS) {
    await db.prepare('UPDATE work_sessions SET last_seen_at = ?, closed_at = ?, name = ? WHERE id = ?')
      .bind(now, closed, name, last.id).run()
    return { ok: true }
  }
  if (state === 'off') return { ok: true }   // 開いていない間に「閉じた」だけ届いても記録は作らない
  await db.batch([
    db.prepare(`INSERT INTO work_sessions (id, shop_code, actor_id, staff_id, name, started_at, last_seen_at, closed_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, NULL)`).bind(crypto.randomUUID(), code, actor.id, actor.staff ? actor.id : null, name, now, now),
    db.prepare('DELETE FROM work_sessions WHERE shop_code = ? AND last_seen_at < ?')
      .bind(code, new Date(nowMs - KEEP_DAYS * 86400_000).toISOString()),
  ])
  return { ok: true }
}

/**
 * 管理者向け: いま開いている人と、直近 days 日の開いていた記録・人ごとの合計（分）。
 * スタッフは承認済み・停止中も含めて全員を並べ、一度も開いていない人も出す。
 */
/** 一覧の1人 */
export interface PresencePerson {
  id: string
  minutes: number
  online: boolean
  lastSeenAt: string | null
  onlineSince: string | null
  name: string
  role: string | null
  status: string
  owner: boolean
}

export interface PresenceSession {
  id: string
  name: string
  startedAt: string
  lastSeenAt: string
  minutes: number
  online: boolean
}

/** days は問い合わせの文字（無ければ7） */
export async function handlePresenceGet(
  db: D1Database, code: string, days: unknown = 7, nowMs: number = Date.now(),
): Promise<{ days: number, people: PresencePerson[], sessions: PresenceSession[] }> {
  const d = Math.min(Math.max(Number(days) || 7, 1), KEEP_DAYS)
  const since = new Date(nowMs - d * 86400_000).toISOString()
  const rows = (await db.prepare(`
    SELECT actor_id, staff_id, name, started_at, last_seen_at, closed_at FROM work_sessions
    WHERE shop_code = ? AND last_seen_at >= ? ORDER BY started_at DESC LIMIT 2000
  `).bind(code, since).all<Pick<WorkSessionRow, 'actor_id' | 'staff_id' | 'name' | 'started_at' | 'last_seen_at' | 'closed_at'>>()).results ?? []
  const staff = (await db.prepare(`
    SELECT id, name, role, status FROM staff WHERE shop_code = ? AND status IN ('active', 'stopped', 'deleted') ORDER BY created_at
  `).bind(code).all<Pick<StaffRow, 'id' | 'name' | 'role' | 'status'>>()).results ?? []
  const lastSeen = (await db.prepare(`
    SELECT actor_id, MAX(last_seen_at) AS seen FROM work_sessions WHERE shop_code = ? GROUP BY actor_id
  `).bind(code).all<{ actor_id: string, seen: string }>()).results ?? []
  const seenMap = new Map(lastSeen.map(r => [r.actor_id, r.seen]))

  const people = new Map<string, PresencePerson>()
  const person = (id: string, base: Pick<PresencePerson, 'name' | 'role' | 'status' | 'owner'>): PresencePerson => {
    let p = people.get(id)
    if (!p) { p = { id, minutes: 0, online: false, lastSeenAt: seenMap.get(id) ?? null, onlineSince: null, ...base }; people.set(id, p) }
    return p
  }
  for (const s of staff) {
    if (s.status === 'deleted' && !seenMap.has(s.id)) continue
    person(s.id, { name: s.status === 'deleted' ? `${s.name}（削除済み）` : s.name, role: s.role, status: s.status, owner: false })
  }
  const sessions: PresenceSession[] = []
  for (const r of rows) {
    const p = person(r.actor_id, { name: r.name, role: r.staff_id ? null : 'owner', status: 'active', owner: !r.staff_id })
    const start = Date.parse(r.started_at), end = Date.parse(r.last_seen_at)
    const minutes = Math.max(1, Math.round((end - start) / 60000))
    p.minutes += minutes
    const online = !r.closed_at && nowMs - end <= ONLINE_MS
    if (online) { p.online = true; p.onlineSince = r.started_at }
    sessions.push({ id: r.actor_id, name: p.name, startedAt: r.started_at, lastSeenAt: r.last_seen_at, minutes, online })
  }
  const list = [...people.values()].sort((a, b) => (Number(b.online) - Number(a.online)) || (b.lastSeenAt || '').localeCompare(a.lastSeenAt || ''))
  return { days: d, people: list, sessions }
}
