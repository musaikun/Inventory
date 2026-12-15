// MCP の入口の経路（docs/mcp-server.md）。POST /mcp を AI 用の鍵（Bearer pak_…）か「許可する」のトークン（pat_…）で受ける。
// ログインのトークンは通さない（aiKeys.checkAiKey）。鍵の発行・取り消しは storeAiKeyRoutes.ts
import { checkAiKey } from './aiKeys.js'
import { handleRpc } from './mcpServer.js'
import { resourceMetadataUrl } from './oauth.js'
import { readJsonBodyWithLimit } from './bodyLimit.js'
import { securityEvent } from './securityLog.js'
import { route, DB } from './routeTable.js'
import type { Route, RouteCtx } from './routeTable.js'
import { MAX_SMALL_BODY_BYTES } from './constants.js'

const JSON_HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }

export const MCP_ROUTES: Route<RouteCtx>[] = [
  // POST /mcp … JSON-RPC を1つ受けて1つ返す（通知は 202）。鍵が無い・違う・取り消し済みは 401、回数を超えたら 429
  route('POST', '/mcp', async ({ request, env, ctx, url }) => {
    const auth = await checkAiKey(env.DB, request)
    if (!auth.ok) {
      if (auth.status === 401) securityEvent('ai_key_denied', { path: url.pathname })
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32001, message: auth.error } }), {
        status: auth.status,
        // 401 には認可サーバーの設定の場所を付ける（AI はここから「つなぐ」を始める・RFC 9728）
        headers: { ...JSON_HEADERS, ...(auth.status === 401 ? { 'WWW-Authenticate': `Bearer resource_metadata="${resourceMetadataUrl(url.origin)}"` } : { 'Retry-After': '60' }) },
      })
    }
    const parsed = await readJsonBodyWithLimit(request, MAX_SMALL_BODY_BYTES)
    if (parsed.error) {
      return new Response(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'Parse error' } }), { status: 400, headers: JSON_HEADERS })
    }
    const out = await handleRpc(parsed.body, { env, ctx, key: auth.key, nowMs: Date.now() })
    if (!out) return new Response(null, { status: 202 })
    return new Response(JSON.stringify(out), { status: 'error' in out && out.error.code === -32600 ? 400 : 200, headers: JSON_HEADERS })
  }, DB),
  // GET /mcp … サーバーからの SSE は出さない（MCP の決まりどおり 405）
  route('GET', '/mcp', async () => new Response(null, { status: 405, headers: { Allow: 'POST' } })),
]
