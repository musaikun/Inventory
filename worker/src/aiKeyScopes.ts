// つないだ AI の許可を、あとから pantops の側で変える（User 2026-12-15「接続したAIの権限をpantopsがわで後から変更できるようにしたい」）。
// 手で作った鍵（pak_）も OAuth でつないだ AI（pat_）も、許可は ai_keys の1行（scopes_json）にある。
// 入口（aiKeys.checkAiKey）は呼ばれるたびにこの行を読むので、狭めると今のアクセストークンにもすぐ効き、
// リフレッシュで取り直したトークンも新しい許可になる（トークンを止めずに済む）。
// 広げるのも、つなぎ直しを求めずにそのまま効かせる（許可を決めるのはもともと店の管理者で、利用者の手を減らすため）。
// AI の側は、次に道具の一覧を読んだとき（多くは新しい会話）に足した道具が見える。
// 変えたことは記録帳（change_log）に target 'ai_key'・action 'scopes' で、変えた人の名前とともに残す（管理者だけが読める）。
import { normalizeScopes } from './aiScopes.js'
import type { AiScope } from './aiScopes.js'
import { logStatements } from './changeLog.js'
import type { LogActor } from './changeLog.js'
import type { AiKeyRow } from './d1Rows.js'

interface Deny { _status: number, code?: string, error: string }

function _scopes(json: string): AiScope[] {
  try { return normalizeScopes(JSON.parse(json)) } catch { return ['read'] }
}

/**
 * POST /store/:code/ai-keys/:id/scopes { scopes[] }（管理者）。read は常に入る。
 * 取り消した接続は変えない（409）。同じなら書かない（記録も足さない）
 */
export async function updateAiKeyScopes(
  db: D1Database, code: string, id: string, body: unknown, actor: LogActor,
): Promise<Deny | { ok: true, scopes: AiScope[], changed: boolean }> {
  const raw = body && typeof body === 'object' ? Reflect.get(body, 'scopes') : undefined
  if (!Array.isArray(raw)) return { _status: 400, code: 'bad_scopes', error: 'scopes を並びで送ってください' }
  const row = await db.prepare('SELECT id, name, scopes_json, revoked_at FROM ai_keys WHERE id = ? AND shop_code = ?')
    .bind(id, code).first<Pick<AiKeyRow, 'id' | 'name' | 'scopes_json' | 'revoked_at'>>()
  if (!row) return { _status: 404, error: '見つかりません' }
  if (row.revoked_at) return { _status: 409, code: 'revoked', error: 'この AI はもう外してあります。もう一度つないでください' }
  const before = _scopes(row.scopes_json)
  const after = normalizeScopes(raw)
  if (before.join(' ') === after.join(' ')) return { ok: true, scopes: after, changed: false }
  const json = JSON.stringify(after)
  // 本体が書けたときだけ記録を足す（同じ batch。途中で外されたら両方とも書かない）
  const guard = { sql: 'SELECT 1 FROM ai_keys WHERE id = ? AND shop_code = ? AND revoked_at IS NULL AND scopes_json = ?', binds: [id, code, json] }
  await db.batch([
    db.prepare('UPDATE ai_keys SET scopes_json = ? WHERE id = ? AND shop_code = ? AND revoked_at IS NULL').bind(json, id, code),
    ...logStatements(db, code, actor, [{ target: 'ai_key', targetId: id, action: 'scopes', changes: { _name: row.name, scopes: [before, after] } }], undefined, guard),
  ])
  return { ok: true, scopes: after, changed: true }
}
