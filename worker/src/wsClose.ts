// 端末から閉じられた WebSocket に、閉じたことを返す（Cloudflare の基準 D6）。
// 互換日が 2026-04-07 より前は、返さないと端末側が 1006（異常切断）になる。
// 返してよい終了コードは 1000〜4999 のうち 1004・1005・1006・1015 を除いたもの（公式の例と同じ）。それ以外はコードなしで返す
const NOT_SENDABLE = new Set([1004, 1005, 1006, 1015])

export function replyClose(ws: Pick<WebSocket, 'close'>, code: number, reason: unknown): void {
  const sendable = Number.isInteger(code) && code >= 1000 && code <= 4999 && !NOT_SENDABLE.has(code)
  try {
    if (sendable) ws.close(code, typeof reason === 'string' ? reason.slice(0, 120) : '')
    else ws.close()
  } catch (_) { /* もう閉じている */ }
}
