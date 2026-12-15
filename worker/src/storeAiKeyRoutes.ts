// 店の経路のうち、AI 用の鍵の発行・一覧・取り消しと、AI の「つなぐ」の許可（MCP の入口・docs/mcp-server.md）。
// 扱えるのは管理者（オーナーを含む）だけ。暗証番号の無い古い店（トークン無しで使える）では発行しない
import { authContext } from './staffHandler.js'
import { issueAiKey, listAiKeys, revokeAiKey } from './aiKeys.js'
import { updateAiKeyScopes } from './aiKeyScopes.js'
import { OWNER_ID } from './ownerHandler.js'
import { answerConsent, readConsent } from './oauthConsent.js'
import { readJsonBodyWithLimit } from './bodyLimit.js'
import { jsonResponse, resultResponse } from './httpResponse.js'
import { storeRoute } from './routeTable.js'
import type { Route, StoreCtx } from './routeTable.js'
import { MAX_SMALL_BODY_BYTES } from './constants.js'

/** 管理者でなければ断る応答。通すときは発行した人の名前（オーナーで名前が無ければ null） */
async function _admin({ request, env, origin, allowedOrigin, code }: StoreCtx): Promise<{ deny: Response } | { by: string | null, byId: string }> {
  const ctx = await authContext(env.DB, request)
  if (!ctx || ctx.shopCode !== code) return { deny: jsonResponse({ error: '認証が必要です' }, 401, origin, allowedOrigin) }
  if (!ctx.isAdmin) return { deny: jsonResponse({ code: 'forbidden', error: '管理者だけができる操作です' }, 403, origin, allowedOrigin) }
  return { by: ctx.name, byId: ctx.staffId ?? OWNER_ID }
}

export const STORE_AI_KEY_ROUTES: Route<StoreCtx>[] = [
  // GET/POST /store/:code/ai-keys … 一覧（鍵そのものは出さない）／発行（鍵はこの応答でだけ返す）
  storeRoute('GET', '/ai-keys', async (c) => {
    const a = await _admin(c)
    if ('deny' in a) return a.deny
    return jsonResponse(await listAiKeys(c.env.DB, c.code), 200, c.origin, c.allowedOrigin)
  }),
  storeRoute('POST', '/ai-keys', async (c) => {
    const a = await _admin(c)
    if ('deny' in a) return a.deny
    const parsed = await readJsonBodyWithLimit(c.request, MAX_SMALL_BODY_BYTES)
    if (parsed.error) return resultResponse(parsed.error, c.origin, c.allowedOrigin)
    return resultResponse(await issueAiKey(c.env.DB, c.code, parsed.body, a.by), c.origin, c.allowedOrigin)
  }),
  // POST /store/:code/ai-keys/:id/revoke … 取り消し（すぐに通らなくなる）
  storeRoute('POST', /^\/ai-keys\/(aik_[0-9a-f]{16})\/revoke$/, async (c, m) => {
    const a = await _admin(c)
    if ('deny' in a) return a.deny
    return resultResponse(await revokeAiKey(c.env.DB, c.code, m[1] ?? ''), c.origin, c.allowedOrigin)
  }),
  // POST /store/:code/ai-keys/:id/scopes … 許可を変える（狭めても広げてもすぐ効く・記録帳に残す。aiKeyScopes.ts）
  storeRoute('POST', /^\/ai-keys\/(aik_[0-9a-f]{16})\/scopes$/, async (c, m) => {
    const a = await _admin(c)
    if ('deny' in a) return a.deny
    const parsed = await readJsonBodyWithLimit(c.request, MAX_SMALL_BODY_BYTES)
    if (parsed.error) return resultResponse(parsed.error, c.origin, c.allowedOrigin)
    return resultResponse(await updateAiKeyScopes(c.env.DB, c.code, m[1] ?? '', parsed.body, { id: a.byId, name: a.by }), c.origin, c.allowedOrigin)
  }),
  // GET/POST /store/:code/ai-connect/:id … アプリの「許可する」画面（OAuth の同意・oauthConsent.ts）。どちらも管理者だけ
  storeRoute('GET', /^\/ai-connect\/(oar_[0-9a-f]{32})$/, async (c, m) => {
    const a = await _admin(c)
    if ('deny' in a) return a.deny
    return resultResponse(await readConsent(c.env.DB, m[1] ?? '', Date.now()), c.origin, c.allowedOrigin)
  }),
  storeRoute('POST', /^\/ai-connect\/(oar_[0-9a-f]{32})$/, async (c, m) => {
    const a = await _admin(c)
    if ('deny' in a) return a.deny
    const parsed = await readJsonBodyWithLimit(c.request, MAX_SMALL_BODY_BYTES)
    if (parsed.error) return resultResponse(parsed.error, c.origin, c.allowedOrigin)
    return resultResponse(await answerConsent(c.env.DB, { code: c.code, id: m[1] ?? '', body: parsed.body, by: a.by, origin: c.url.origin, nowMs: Date.now() }), c.origin, c.allowedOrigin)
  }),
]
