// 「許可する」画面に出す、つなごうとしている AI の確かさ（User 2026-12-15「1と2を直して」の2）。
// AI のアプリの名前は相手が自由に名乗れる（RFC 7591）ので、名前ではなく戻り先で見分ける。
// 公式に載っている戻り先だけを「確かめた」とする（2026-12-15 に確認）:
//   Claude（claude.ai・Duet・Desktop・スマホ）… https://claude.ai/api/mcp/auth_callback
//     https://claude.com/docs/connectors/building/authentication
//   ChatGPT … https://chatgpt.com/connector_platform_oauth_redirect と https://chatgpt.com/connector/oauth/{callback_id}
//     https://developers.openai.com/apps-sdk/build/auth
// 手元のアプリ（Claude Code など・loopback）は、その端末で動くどのアプリでも名乗れるので別に注意する（MCP の認可の決まり）。

/** known: 公式の戻り先 ／ local: この端末の中のアプリ ／ unknown: それ以外（名前を確かめられない） */
export type ClientTrust = 'known' | 'local' | 'unknown'

const KNOWN: readonly { name: string, test: (u: URL) => boolean }[] = [
  { name: 'Claude', test: (u) => u.host === 'claude.ai' && u.pathname === '/api/mcp/auth_callback' },
  { name: 'ChatGPT', test: (u) => u.host === 'chatgpt.com' && (u.pathname === '/connector_platform_oauth_redirect' || /^\/connector\/oauth\/[A-Za-z0-9_-]{1,100}$/.test(u.pathname)) },
]
const LOOPBACK = new Set(['localhost', '127.0.0.1', '[::1]'])

/** 戻り先から、どの AI か（確かめられたときだけ名前）を決める */
export function clientTrust(redirectUri: string): { trust: ClientTrust, knownAs: string | null } {
  let u: URL
  try { u = new URL(redirectUri) } catch { return { trust: 'unknown', knownAs: null } }
  if (u.protocol === 'http:' && LOOPBACK.has(u.hostname)) return { trust: 'local', knownAs: null }
  if (u.protocol !== 'https:' || u.port || u.search || u.username) return { trust: 'unknown', knownAs: null }
  const hit = KNOWN.find((k) => k.test(u))
  return hit ? { trust: 'known', knownAs: hit.name } : { trust: 'unknown', knownAs: null }
}
