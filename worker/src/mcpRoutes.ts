// MCP の入口の経路（docs/mcp-server.md）。POST /mcp を AI 用の鍵（Bearer pak_…）か「許可する」のトークン（pat_…）で受ける。
// ログインのトークンは通さない（aiKeys.checkAiKey）。鍵の発行・取り消しは storeAiKeyRoutes.ts
import { checkAiKey, AI_KEY_CALLS_PER_MIN } from './aiKeys.js'
import { handleRpc, MCP_PROTOCOL_VERSIONS, RPC_INSUFFICIENT_SCOPE } from './mcpServer.js'
import { resourceMetadataUrl } from './oauth.js'
import { readJsonBodyWithLimit } from './bodyLimit.js'
import { securityEvent } from './securityLog.js'
import { route, DB } from './routeTable.js'
import type { Route, RouteCtx } from './routeTable.js'
import { MAX_MCP_BODY_BYTES } from './constants.js'

const JSON_HEADERS = { 'Content-Type': 'application/json', 'Cache-Control': 'no-store' }
/** 鍵が通らないとき AI が次にすること（MCP の AI は 401 の WWW-Authenticate から自分でつなぎ直せる） */
const NEXT_401 = 'つなぎ直す（OAuth で利用者に「許可する」を押してもらう）。手で入れた鍵なら、利用者に pantops のメニュー「AI とつなぐ」で新しい鍵を作ってもらう'

/** JSON-RPC の誤り。data に次にすること（next）を入れる */
function _rpcError(code: number, message: string, data: Record<string, unknown>, status: number, headers: Record<string, string> = {}): Response {
  return new Response(JSON.stringify({ jsonrpc: '2.0', id: null, error: { code, message, data } }), { status, headers: { ...JSON_HEADERS, ...headers } })
}

export const MCP_ROUTES: Route<RouteCtx>[] = [
  // POST /mcp … JSON-RPC を1つ受けて1つ返す（通知は 202）。鍵が無い・違う・取り消し済みは 401、回数を超えたら 429
  route('POST', '/mcp', async ({ request, env, ctx, url }) => {
    const nowMs = Date.now()
    const auth = await checkAiKey(env.DB, request, nowMs)
    if (!auth.ok) {
      if (auth.status === 401) securityEvent('ai_key_denied', { path: url.pathname })
      const retry = Math.max(1, 60 - Math.floor((nowMs % 60_000) / 1000))
      const data = auth.status === 401 ? { next: NEXT_401 } : { next: `${retry}秒ほど待ってから同じ呼び出しをもう一度送る（1分に${AI_KEY_CALLS_PER_MIN}回まで）`, retryAfterSeconds: retry }
      return _rpcError(-32001, auth.error, data, auth.status,
        // 401 には認可サーバーの設定の場所を付ける（AI はここから「つなぐ」を始める・RFC 9728）
        auth.status === 401 ? { 'WWW-Authenticate': `Bearer resource_metadata="${resourceMetadataUrl(url.origin)}"` } : { 'Retry-After': String(retry) })
    }
    // MCP-Protocol-Version: 決めた版のあとの要求に付く。知らない版なら 400（無ければ 2025-03-26 として受ける）
    const pv = request.headers.get('MCP-Protocol-Version')
    if (pv && !MCP_PROTOCOL_VERSIONS.some(v => v === pv)) {
      return _rpcError(-32600, `MCP-Protocol-Version ${pv} は使えません`, { supported: [...MCP_PROTOCOL_VERSIONS], next: 'initialize をやり直し、返った protocolVersion を見出しに入れる' }, 400)
    }
    const parsed = await readJsonBodyWithLimit(request, MAX_MCP_BODY_BYTES)
    if (parsed.error) {
      return parsed.error._status === 413
        ? _rpcError(-32600, `本文が大きすぎます（${MAX_MCP_BODY_BYTES / 1024}KB まで）`, { next: 'items・lines を半分ずつなど、いくつかに分けて送る' }, 413)
        : _rpcError(-32700, 'Parse error', { next: '本文を JSON-RPC 2.0 の形の JSON にして送り直す' }, 400)
    }
    const out = await handleRpc(parsed.body, { env, ctx, key: auth.key, nowMs })
    if (!out) return new Response(null, { status: 202 })
    if ('error' in out && out.error.code === RPC_INSUFFICIENT_SCOPE) {
      // 追加の許可（MCP の認可の step-up）: 今の許可と足りないものを scope に並べ、AI がつなぎ直せるようにする
      const scope = [...auth.key.scopes, String(out.error.data?.requiredScope ?? '')].join(' ')
      return new Response(JSON.stringify(out), { status: 403, headers: { ...JSON_HEADERS,
        'WWW-Authenticate': `Bearer error="insufficient_scope", scope="${scope}", resource_metadata="${resourceMetadataUrl(url.origin)}"` } })
    }
    return new Response(JSON.stringify(out), { status: 'error' in out && out.error.code === -32600 ? 400 : 200, headers: JSON_HEADERS })
  }, DB),
  // GET /mcp … サーバーからの SSE は出さない（MCP の決まりどおり 405）
  route('GET', '/mcp', async () => new Response(null, { status: 405, headers: { Allow: 'POST' } })),
  // GET /.well-known/openai-apps-challenge … ChatGPT のアプリの一覧に載せるときのドメインの確かめ。
  // OpenAI の画面が出す文字を User が秘密 OPENAI_APPS_CHALLENGE に入れると、それだけを返す（入れるまでは 404）
  route('GET', '/.well-known/openai-apps-challenge', async ({ env }) => {
    const token = (env.OPENAI_APPS_CHALLENGE ?? '').trim()
    if (!token) return new Response('Not found', { status: 404, headers: { 'Content-Type': 'text/plain' } })
    return new Response(token, { status: 200, headers: { 'Content-Type': 'text/plain; charset=utf-8', 'Cache-Control': 'no-store' } })
  }),
]
