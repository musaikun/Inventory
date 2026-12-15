// AI の「つなぐ」の経路（OAuth 2.1・MCP の認可。oauth.ts・docs/mcp-server.md）。
// 設定（/.well-known/…）・アプリの登録・利用者の許可への入口・トークン。許可そのものはアプリの画面（storeAiKeyRoutes.ts）
import { authorizationServerMetadata, exchangeToken, oauthJson, protectedResourceMetadata, registerClient, startAuthorize } from './oauth.js'
import { readJsonBodyWithLimit } from './bodyLimit.js'
import { route, DB } from './routeTable.js'
import type { Route, RouteCtx } from './routeTable.js'
import { MAX_SMALL_BODY_BYTES } from './constants.js'
import { clientIp, isIpBlocked, recordIpFail } from './rateLimiter.js'

const _resource = ({ url }: RouteCtx): Response => oauthJson(protectedResourceMetadata(url.origin))

export const OAUTH_ROUTES: Route<RouteCtx>[] = [
  // RFC 9728: /mcp を守っている認可サーバー（MCP の決まりの2つの場所のどちらでも）
  route('GET', '/.well-known/oauth-protected-resource', _resource),
  route('GET', '/.well-known/oauth-protected-resource/mcp', _resource),
  // RFC 8414: 認可サーバーの設定
  route('GET', '/.well-known/oauth-authorization-server', ({ url }) => oauthJson(authorizationServerMetadata(url.origin))),
  // RFC 7591: AI のアプリが自分を登録する（戻り先と名前だけ）
  // 誰でも呼べるので、IP ごとに数える（成否を問わず。1時間に OAUTH_REGISTER_MAX_PER_IP 回まで）
  route('POST', '/oauth/register', async ({ request, env }) => {
    const ip = clientIp(request)
    if (await isIpBlocked(env.DB, ip, 'oauth_register')) return oauthJson({ error: 'too_many_requests', error_description: 'too many registrations from this address' }, 429)
    await recordIpFail(env.DB, ip, 'oauth_register', { quiet: true })
    const parsed = await readJsonBodyWithLimit(request, MAX_SMALL_BODY_BYTES)
    if (parsed.error) return oauthJson({ error: 'invalid_client_metadata', error_description: 'body must be JSON' }, 400)
    return registerClient(env.DB, parsed.body, new Date().toISOString())
  }, DB),
  // 利用者のブラウザが来る。確かめて控え、アプリの「許可する」画面へ送る
  route('GET', '/oauth/authorize', ({ env, url, allowedOrigin }) => startAuthorize(env.DB, url, allowedOrigin, Date.now()), DB),
  // code の交換・リフレッシュ（フォームで受ける）
  route('POST', '/oauth/token', async ({ request, env }) => {
    let form: URLSearchParams
    try { form = new URLSearchParams(await request.text()) } catch { return oauthJson({ error: 'invalid_request' }, 400) }
    return exchangeToken(env.DB, form, Date.now())
  }, DB),
]
