// エラーの記録の受け口と、読む口（OBS-001・HARN-001 の A）。
//
// POST /errors     … 画面で起きたエラーを受ける（ログイン前も送れる。IP ごとに15分30回まで）
// GET  /ops/errors … 集めたエラーの要約を返す。運用（人と AI）が本番の不具合に気づくための口。
//   - 鍵 OPS_READ_KEY（Worker の secret）を X-Ops-Key で送る。鍵が無い環境では 404（口が無いのと同じ）
//   - 返すのはエラーの要約だけ（種類・伏せた文面・場所・版・回数・何店で起きたか）。店舗コード・端末の情報は返さない
//   - 鍵の違いは IP ごとに数え、続けて間違えると止める（鍵は推測できない長さだが、念のため）
import { clientIp, isIpBlocked, recordIpFail } from './rateLimiter.js'
import { verifyAuth } from './authHandler.js'
import { normalizeErrors, recordErrors, ERROR_KEEP_DAYS } from './errorLog.js'

const MAX_ROWS = 50

/** 経路の結果（入口が Response にする） */
export interface OpsResult {
  status: number
  body: Record<string, unknown>
}
/** 本文を上限まで読んだ結果（bodyLimit の readJsonBodyWithLimit）。body は確かめる前 */
export interface BodyRead {
  body?: unknown
  error?: { _status?: number } & Record<string, unknown>
}

/** 本文の errors（本文が物でなければ無い） */
const _errorsOf = (body: unknown): unknown => (typeof body === 'object' && body !== null && 'errors' in body ? body.errors : undefined)

export async function handleErrorReport(db: D1Database, request: Request, readBody: (maxBytes: number) => Promise<BodyRead>): Promise<OpsResult> {
  const ip = clientIp(request)
  if (await isIpBlocked(db, ip, 'errors')) return { status: 429, body: { ok: false } }
  await recordIpFail(db, ip, 'errors', { quiet: true })
  const parsed = await readBody(16 * 1024)
  if (parsed.error) {
    const { _status, ...rest } = parsed.error
    return { status: _status ?? 400, body: rest }
  }
  const shopCode = await verifyAuth(db, request).catch(() => null)
  const n = await recordErrors(db, normalizeErrors(_errorsOf(parsed.body), 'app'), { shopCode, ua: request.headers.get('User-Agent') ?? '' })
    .catch(e => { console.warn('[errors] record failed:', e?.message ?? e); return 0 })
  return { status: 200, body: { ok: true, recorded: n } }
}

/** 長さに関係なく同じ時間で比べる（鍵の先頭から当てていく攻撃を防ぐ） */
async function _sameKey(a: string, b: string): Promise<boolean> {
  const enc = new TextEncoder()
  const [x, y] = await Promise.all([a, b].map(s => crypto.subtle.digest('SHA-256', enc.encode(s))))
  const u = new Uint8Array(x!), v = new Uint8Array(y!)   // 2つ渡したので2つ返る
  let diff = 0
  for (let i = 0; i < u.length; i++) diff |= u[i]! ^ v[i]!   // 添字は長さの内（?? の分岐は足さない）
  return diff === 0
}

export async function handleOpsErrors(env: Env, request: Request, url: URL): Promise<OpsResult> {
  const key = env.OPS_READ_KEY
  if (!key) return { status: 404, body: { error: 'Not Found' } }
  const ip = clientIp(request)
  if (await isIpBlocked(env.DB, ip, 'ops')) return { status: 429, body: { error: '時間をおいてください' } }
  const given = request.headers.get('X-Ops-Key') ?? ''
  if (!given || !(await _sameKey(given, key))) {
    await recordIpFail(env.DB, ip, 'ops', { quiet: true })
    return { status: 401, body: { error: '鍵が違います' } }
  }
  const days = Math.min(Math.max(Number(url.searchParams.get('days')) || 7, 1), ERROR_KEEP_DAYS)
  const { results } = await env.DB.prepare(`
    SELECT fingerprint, source, kind, SUM(count) AS n, COUNT(DISTINCT shop_code) AS shops, MIN(first_at) AS first, MAX(last_at) AS last,
           MAX(app_version) AS version, message, path, substr(stack, 1, 600) AS stack
    FROM client_errors WHERE day >= date('now', ?)
    GROUP BY fingerprint ORDER BY n DESC LIMIT ?`).bind(`-${days} days`, MAX_ROWS).all()
  return { status: 200, body: { days, rows: results ?? [] } }
}
