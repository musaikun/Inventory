import { utcDateKey } from '../../shared/dateKey.js'

export function _now(): string { return new Date().toISOString() }

// 店舗コードはログインと部屋の入口を兼ねるので、予測できない乱数（crypto）で作る。
// 1バイトを24文字へ割り当てるとき、240 以上は捨てて引き直す（剰余の偏りを出さない）。
export function _genShopCode(): string {
  const c = 'ABCDEFGHJKLMNPQRSTUVWXYZ'
  const out: string[] = []
  while (out.length < 6) {
    for (const b of crypto.getRandomValues(new Uint8Array(8))) {
      if (b < 240 && out.length < 6) out.push(c[b % c.length]!)   // 添字は長さの内
    }
  }
  return out.join('')
}

// 既存店舗と衝突しない店舗コードを発行する（register / store-create 共通）
export async function genUniqueShopCode(db: D1Database): Promise<string> {
  let code: string, existing: unknown
  do {
    code     = _genShopCode()
    existing = await db.prepare('SELECT shop_code FROM stores WHERE shop_code = ?').bind(code).first()
  } while (existing)
  return code
}

// 時計（CLOCK-001・User決定 2026-12-03「外部の時計に合わせる」）。
// 正しい時計はサーバー（Cloudflare の時計は NTP で合っている）。端末は応答の X-Server-Time でずれを直して時刻を付けるが、
// 直す前の端末・壊れた時計から未来の時刻が来ても、その値が「いつまでも新しい」にならないよう、サーバーで今に丸める。
export const CLOCK_TOLERANCE_MS = 60_000
/** 端末の時刻（ミリ秒）を受けるとき: 数でなければ now、未来すぎれば now */
export function clampClientMs(v: unknown, now: number = Date.now()): number {
  if (typeof v !== 'number' || !Number.isFinite(v)) return now
  return v > now + CLOCK_TOLERANCE_MS ? now : v
}
/** 端末の時刻（ISO 文字列）を受けるとき: 読めなければ・未来すぎれば今。オフラインで付けた過去の時刻はそのまま */
export function clampClientIso(v: unknown, nowMs: number = Date.now()): string {
  const t = typeof v === 'string' ? Date.parse(v) : NaN
  if (!Number.isFinite(t) || t > nowMs + CLOCK_TOLERANCE_MS) return new Date(nowMs).toISOString()
  return new Date(t).toISOString()
}

// GET の `?sinceDays=` から「この日以降」を作る（1〜1000日）。
// 指定が無い・数でないときは既定の日数。`Number(null)` は 0 なので、そのまま数として扱うと
// 「指定なし」が「1日」へ丸められ、App（sinceDays を付けずに呼ぶ）には直近1日ぶんしか返らなかった。
export function _sinceDate(sinceDays: unknown, defaultDays: number): string {
  const n = sinceDays == null || sinceDays === '' ? NaN : Number(sinceDays)
  const days = Number.isFinite(n) ? Math.min(Math.max(n, 1), 1000) : defaultDays
  return utcDateKey(Date.now() - days * 86400_000)
}
