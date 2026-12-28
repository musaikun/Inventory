// スタッフ1人の行動の記録（User決定 2026-10-15・スタッフ画面で人を押したとき）。
//
// - 作業時間: アプリを開いていた区間（work_sessions）
// - やったこと: 棚卸・発注を始めた／完了した、入庫・出庫、やることを作った／完了した（日時の新しい順）
// 見られるのは「ほかのスタッフの使用履歴」（monitor）を持つ人。直近 days 日（既定30・最大90）
import type { MovementRow, SessionRow, TaskRow, WorkSessionRow } from './d1Rows.js'

const KEEP_DAYS = 90

export interface ActivityAction {
  at: string
  kind: string
  text: string
  sub?: string
}

type All = <T>(sql: string, ...args: unknown[]) => Promise<T[]>
const kindOf = (t: string): 'order' | 'stock' => (t === 'order' ? 'order' : 'stock')

/** 棚卸・発注を始めた・完了した */
async function _sessionActions(all: All, actorId: string, since: string): Promise<ActivityAction[]> {
  const actions: ActivityAction[] = []
  for (const r of await all<Pick<SessionRow, 'type' | 'started_at' | 'ended_at' | 'status' | 'item_count' | 'started_by_id' | 'completed_by_id'>>(`
    SELECT type, started_at, ended_at, status, item_count, started_by_id, completed_by_id FROM sessions
    WHERE shop_code = ? AND deleted_at IS NULL AND import_batch_id IS NULL
      AND ((started_by_id = ? AND started_at >= ?) OR (completed_by_id = ? AND ended_at >= ?))
  `, actorId, since, actorId, since)) {
    const k = kindOf(r.type), label = k === 'order' ? '発注' : '棚卸'
    if (r.started_by_id === actorId && r.started_at >= since) actions.push({ at: r.started_at, kind: k, text: `${label}を始めた` })
    if (r.completed_by_id === actorId && r.status === 'completed' && r.ended_at) {
      actions.push({ at: r.ended_at, kind: k, text: `${label}を${k === 'order' ? '確定' : '完了'}`, sub: r.item_count ? `${r.item_count}品目` : '' })
    }
  }
  return actions
}

/** 入出庫1回ごとの明細の数と、名前の最初の品目（明細が無ければ null） */
async function _movementActions(all: All, actorId: string, since: string): Promise<ActivityAction[]> {
  return (await all<Pick<MovementRow, 'type' | 'saved_at'> & { n: number, first: string | null }>(`
    SELECT m.type, m.saved_at, COUNT(l.id) AS n, MIN(l.item) AS first
    FROM movements m LEFT JOIN movement_lines l ON l.movement_id = m.id
    WHERE m.shop_code = ? AND m.created_by_id = ? AND m.saved_at >= ? AND m.deleted_at IS NULL
    GROUP BY m.id
  `, actorId, since)).map((r) => {
    const out = r.type === 'out'
    return { at: r.saved_at, kind: out ? 'out' : 'in', text: `${out ? '出庫' : '入庫'} ${r.n}品目`, sub: r.first ? `${r.first}${r.n > 1 ? ' ほか' : ''}` : '' }
  })
}

/** やることを作った・完了した */
async function _taskActions(all: All, actorId: string, since: string): Promise<ActivityAction[]> {
  const actions: ActivityAction[] = []
  for (const r of await all<Pick<TaskRow, 'body' | 'created_at' | 'done_at' | 'created_by_id' | 'done_by_id' | 'closed_at'>>(`
    SELECT body, created_at, done_at, created_by_id, done_by_id, closed_at FROM tasks
    WHERE shop_code = ? AND deleted_at IS NULL AND kind IS NULL
      AND ((created_by_id = ? AND created_at >= ?) OR (done_by_id = ? AND done_at >= ?))
  `, actorId, since, actorId, since)) {
    if (r.created_by_id === actorId && r.created_at >= since) actions.push({ at: r.created_at, kind: 'task', text: `やること「${r.body}」を作成` })
    if (r.done_by_id === actorId && r.done_at && r.done_at >= since) actions.push({ at: r.done_at, kind: 'done', text: `「${r.body}」を${r.closed_at ? '対応不要で終了' : '完了'}` })
  }
  return actions
}

/** actorId はスタッフ ID（オーナーは 'owner'）。days は問い合わせの文字（無ければ30） */
export async function handleStaffActivity(
  db: D1Database, code: string, actorId: string, days: unknown = 30, nowMs: number = Date.now(),
): Promise<{ days: number, work: { startedAt: string, lastSeenAt: string, minutes: number }[], actions: ActivityAction[] }> {
  const d = Math.min(Math.max(Number(days) || 30, 1), KEEP_DAYS)
  const since = new Date(nowMs - d * 86400_000).toISOString()
  const all = async <T>(sql: string, ...args: unknown[]): Promise<T[]> => (await db.prepare(sql).bind(...args).all<T>()).results ?? []
  // どの表も店で絞る（先頭の ? は shop_code）
  const inShop: All = (sql, ...args) => all(sql, code, ...args)

  const work = (await all<Pick<WorkSessionRow, 'started_at' | 'last_seen_at'>>(`
    SELECT started_at, last_seen_at FROM work_sessions
    WHERE shop_code = ? AND actor_id = ? AND last_seen_at >= ? ORDER BY started_at DESC LIMIT 500
  `, code, actorId, since)).map(r => ({
    startedAt: r.started_at, lastSeenAt: r.last_seen_at,
    minutes: Math.max(1, Math.round((Date.parse(r.last_seen_at) - Date.parse(r.started_at)) / 60000)),
  }))

  const actions: ActivityAction[] = [
    ...await _sessionActions(inShop, actorId, since),
    ...await _movementActions(inShop, actorId, since),
    ...await _taskActions(inShop, actorId, since),
  ]
  actions.sort((a, b) => (b.at || '').localeCompare(a.at || ''))
  return { days: d, work, actions: actions.slice(0, 300) }
}
