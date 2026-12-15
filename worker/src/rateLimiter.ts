// ── IP 単位レート制限（店舗コード横断のログイン総当たり・ルームコード探索対策）──
// kind: 'login'（ログイン失敗）| 'probe'（存在しない店舗/ルームへのアクセス）| 'register'（新規登録・成否を問わず）
//       | 'errors'（エラーの報告）| 'ops'（運用の読む口の鍵の間違い）| 'oauth_register'（AI のアプリの登録・成否を問わず）
//       | 'ai_image'（AI が付ける品目の画像・店ごと）

import { _now } from './workerUtils.js'
import { securityEvent } from './securityLog.js'
import {
  IP_RATE_WINDOW_MS, IP_MAX_FAILS, SECURITY_ATTEMPT_RETENTION_MS, REGISTER_WINDOW_MS, REGISTER_MAX_PER_IP, OAUTH_REGISTER_MAX_PER_IP, AI_IMAGES_PER_HOUR,
} from './constants.js'
import { getField } from './unknownField.js'

/** ip_attempts の kind（上の説明のとおり） */
export type IpKind = 'login' | 'probe' | 'register' | 'errors' | 'ops' | 'oauth_register' | 'ai_image'
interface KindLimit { windowMs: number, max: number }

// kind ごとの窓と上限（無い kind は既定の 15分・30回）
const KIND_LIMITS: Partial<Record<IpKind, KindLimit>> = {
  register: { windowMs: REGISTER_WINDOW_MS, max: REGISTER_MAX_PER_IP },
  // AI のアプリの登録（oauthRoutes.ts）。登録の行で D1 を埋めない（1時間に60回まで）
  oauth_register: { windowMs: REGISTER_WINDOW_MS, max: OAUTH_REGISTER_MAX_PER_IP },
  // AI が付ける品目の画像（mcpImageTools.ts）。ip の欄には店（ai_image:店舗コード）を入れて、店ごとに数える
  ai_image: { windowMs: REGISTER_WINDOW_MS, max: AI_IMAGES_PER_HOUR },
  // エラーの報告（OBS-001）。壊れた端末が送り続けても D1 を埋めない（15分に30回まで）
  errors: { windowMs: IP_RATE_WINDOW_MS, max: 30 },
  // 運用の読む口（GET /ops/errors・HARN-001）の鍵の間違い。人と AI しか使わないので少なく（15分に10回まで）
  ops: { windowMs: IP_RATE_WINDOW_MS, max: 10 },
}
function _limit(kind: IpKind): KindLimit {
  return KIND_LIMITS[kind] ?? { windowMs: IP_RATE_WINDOW_MS, max: IP_MAX_FAILS }
}

export function clientIp(request: Request): string {
  return request.headers.get('CF-Connecting-IP') ?? 'unknown'
}

// フェイルオープン: レート制限の失敗（テーブル未作成・D1障害）でアプリ本体を殺さない
export async function isIpBlocked(db: D1Database, ip: string, kind: IpKind): Promise<boolean> {
  try {
    const { windowMs, max } = _limit(kind)
    const since = new Date(Date.now() - windowMs).toISOString()
    const row = await db.prepare(
      'SELECT COUNT(*) AS n FROM ip_attempts WHERE ip = ? AND kind = ? AND attempted_at > ?'
    ).bind(ip, kind, since).first<{ n: number }>()
    const blocked = (row?.n ?? 0) >= max
    if (blocked) securityEvent('ip_blocked', { ip, kind })
    return blocked
  } catch (e) {
    console.error('[rateLimiter] isIpBlocked failed (fail-open):', getField(e, 'message') ?? e)
    return false
  }
}

export async function recordIpFail(db: D1Database, ip: string, kind: IpKind, { quiet = false }: { quiet?: boolean } = {}): Promise<void> {
  try {
    const before = new Date(Date.now() - _limit(kind).windowMs).toISOString()
    await db.prepare('DELETE FROM ip_attempts WHERE ip = ? AND kind = ? AND attempted_at <= ?')
      .bind(ip, kind, before).run()
    await db.prepare('INSERT INTO ip_attempts (ip, kind, attempted_at) VALUES (?, ?, ?)')
      .bind(ip, kind, _now()).run()
    if (!quiet) securityEvent('ip_attempt', { ip, kind })
  } catch (e) {
    console.error('[rateLimiter] recordIpFail failed (fail-open):', getField(e, 'message') ?? e)
  }
}

// 全account/IPの期限切れsecurity recordを日次cronから削除する。
// per-key cleanupだけでは、そのkeyが再利用されない場合に古いrowが残り続けるため必要。
export async function cleanupExpiredSecurityRecords(
  db: D1Database, now: string | number | Date = _now(),
): Promise<{ loginAttemptsDeleted: number, ipAttemptsDeleted: number, cutoff: string }> {
  const nowDate = now instanceof Date ? now : new Date(now)
  if (!Number.isFinite(nowDate.getTime())) throw new TypeError('Invalid cleanup time')
  const cutoff = new Date(nowDate.getTime() - SECURITY_ATTEMPT_RETENTION_MS).toISOString()
  const results = await db.batch([
    db.prepare('DELETE FROM login_attempts WHERE attempted_at <= ?').bind(cutoff),
    db.prepare('DELETE FROM ip_attempts WHERE attempted_at <= ?').bind(cutoff),
  ])
  if (!results.every(result => result?.success === true)) {
    throw new Error('Security record cleanup failed')
  }
  return {
    loginAttemptsDeleted: results[0]?.meta?.changes ?? 0,
    ipAttemptsDeleted: results[1]?.meta?.changes ?? 0,
    cutoff,
  }
}
