// 時計（CLOCK-001・User決定 2026-12-03「外部の時計に合わせられないか」）。
// 正しい時計はサーバー（Cloudflare の時計は NTP で世界の時刻に合っている）。応答ごとに付く X-Server-Time と、
// 送ってから受けるまでの時間から端末の時計のずれを見積もり、記録に付ける時刻はこのずれを直した時刻にする。
// オフラインでも、最後に見積もったずれを使う（端末の時計は短い間にはほとんどずれない）。
import { STORAGE_KEYS } from './storageKeys.js'

const MAX_RTT_MS = 10_000   // これより遅い応答は見積もりに使わない（片道がどれだけか分からない）
let _offset = 0
try {
  const v = Number(localStorage.getItem(STORAGE_KEYS.clockOffset))
  if (Number.isFinite(v)) _offset = v
} catch (_) { /* 読めなければずれ0 */ }
let _samples = 0

/** サーバーの時刻（ミリ秒）と、送った・受けた端末の時刻から、ずれを見積もる */
export function noteServerTime(serverMs: unknown, sentMs: number, recvMs: number): void {
  const s = Number(serverMs)
  const rtt = recvMs - sentMs
  if (!Number.isFinite(s) || s <= 0 || !(rtt >= 0) || rtt > MAX_RTT_MS) return
  const est = s + rtt / 2 - recvMs
  // 初めて、または大きく変わった（端末の時計を直した）ときはそのまま。普段はならす
  _offset = _samples === 0 || Math.abs(est - _offset) > 2_000 ? est : Math.round(_offset * 0.8 + est * 0.2)
  _samples++
  try { localStorage.setItem(STORAGE_KEYS.clockOffset, String(Math.round(_offset))) } catch (_) { /* 保存できなくても動く */ }
}

/** ずれを直した今（ミリ秒） */
export const serverNow = (): number => Date.now() + _offset
/** ずれを直した今（ISO） */
export const serverIso = (): string => new Date(serverNow()).toISOString()
/** ずれ（サーバー − 端末・ミリ秒）。画面で「端末の時計がずれています」に使う */
export const clockOffset = (): number => _offset
/** テスト用 */
export function _resetClock(offset = 0): void { _offset = offset; _samples = 0 }
