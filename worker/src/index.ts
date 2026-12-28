import { RoomDO } from './RoomDO.js'
import { handleRoomResult, setDebugErrors } from './storeHandler.js'
import { handleRegister, handleLogin, handleLogout, verifyAuth, verifyStoreAccess, handlePinChange, extractBearerToken } from './authHandler.js'
import { handleAccountDelete } from './accountDeletion.js'
import { handleImageGet, purgeShopImages } from './imageHandler.js'
import { cleanupTaskFiles } from './taskFileCleanup.js'
import { guardBody, readJsonBodyWithLimit } from './bodyLimit.js'
import { clientIp, isIpBlocked, recordIpFail } from './rateLimiter.js'
import { securityEvent } from './securityLog.js'
import { normalizeErrors, safeRecordErrors } from './errorLog.js'
import { handleErrorReport, handleOpsErrors } from './opsErrors.js'
import { rejectReusedToken, rotateIfDue } from './tokenRotation.js'
import { setConfigSplitMode } from './configStore.js'
import { handleCron, notifyStaffJoin, sendDueReminders } from './pushHandler.js'
import { handleInviteInfo, handleStaffJoin, handleStaffPending, handleStaffLogin, handleMe } from './staffHandler.js'
import { ACCOUNT_DELETION_INTERNAL_HEADER } from './constants.js'
export { RoomDO }
export { StoreFeedDO } from './StoreFeedDO.js'
import { notifyFeed, feedKindsFor } from './StoreFeedDO.js'
import { isAllowedOrigin, corsHeaders, jsonResponse, resultResponse } from './httpResponse.js'
import { Pass, DB, route, dispatch } from './routeTable.js'
import type { Route, RouteCtx, StoreCtx } from './routeTable.js'
import { getField } from './unknownField.js'
import type { StoreRow } from './d1Rows.js'
import { STORE_DATA_ROUTES } from './storeDataRoutes.js'
import { STORE_STAFF_ROUTES } from './storeStaffRoutes.js'
import { STORE_SESSION_ROUTES, STORE_SESSION_OP_ROUTES } from './storeSessionRoutes.js'
import { STORE_TASK_ROUTES } from './storeTaskRoutes.js'
import { STORE_AI_KEY_ROUTES } from './storeAiKeyRoutes.js'
import { MCP_ROUTES } from './mcpRoutes.js'
import { OAUTH_ROUTES } from './oauthRoutes.js'
export { isAllowedOrigin }

export async function purgeAccountRooms(rooms: Env['ROOMS'], shopCode: string): Promise<void> {
  const results = await Promise.allSettled(['', ':order'].map(async suffix => {
    const id = rooms.idFromName(`room:${shopCode}${suffix}`)
    const room = rooms.get(id)
    const response = await room.fetch(new Request('https://internal/internal/account-delete', {
      method: 'DELETE',
      headers: { 'X-Inventory-Internal-Action': ACCOUNT_DELETION_INTERNAL_HEADER },
    }))
    if (!response.ok) throw new Error(`Durable Object purge failed (${response.status})`)
  }))
  const failed = results.find(result => result.status === 'rejected')
  if (failed) throw new Error('Durable Object purge failed', { cause: failed.reason })
}

/** 店の削除: 常時接続（SYNC-2）の端末を切る。中身を持たないので、失敗しても削除は止めない */
async function closeStoreFeed(env: Env, shopCode: string): Promise<void> {
  if (!env.FEED) return
  try { await env.FEED.get(env.FEED.idFromName(`feed:${shopCode}`)).fetch(`https://feed/close?code=${shopCode}`, { method: 'POST' }) } catch { /* 常時接続を閉じられなくても進める */ }
}

export default {
  // ログインのトークン（SEC-006・D-058）: 入れ替え済みの古いトークンが猶予の後に使われたら、同じ流れを全部取り消す（この要求も通らない）。
  // 端末が入れ替えてよい（X-Token-Rotate: 1）と言い、要求が成功したら、1日たったトークンを入れ替えて X-Auth-Token で渡す
  async fetch(request: Request, env: Env, ctx: ExecutionContext): Promise<Response> {
    setConfigSplitMode(env.CONFIG_SPLIT)   // 設定の置き方（CAP-001 段2）
    const bearer = env.DB ? extractBearerToken(request) : null
    if (bearer) await rejectReusedToken(env.DB, bearer).catch(e => console.warn('[token] reuse check failed:', getField(e, 'message') ?? e))
    const res = await _fetch(request, env, ctx)
    // 店に1本の常時接続（SYNC-2）: 保存が成功したら、店の端末へ「変わった」を知らせる（待たない）
    const feed = feedKindsFor(request.method, new URL(request.url).pathname, res.status)
    if (feed && ctx?.waitUntil) ctx.waitUntil(notifyFeed(env, feed.code, feed.kinds))
    if (!bearer || request.headers.get('X-Token-Rotate') !== '1' || res.status < 200 || res.status >= 300 || res.webSocket) return res
    const next = await rotateIfDue(env.DB, bearer).catch(e => { console.warn('[token] rotate failed:', getField(e, 'message') ?? e); return null })
    if (!next) return res
    const out = new Response(res.body, res)
    out.headers.set('X-Auth-Token', next)
    return out
  },

  async scheduled(event: ScheduledController, env: Env, ctx: ExecutionContext): Promise<void> {
    setConfigSplitMode(env.CONFIG_SPLIT)
    // 毎分はリマインドだけ。ほかの定期処理は毎時0分のまま（wrangler.toml の crons）
    if (event.cron === '* * * * *') {
      ctx.waitUntil(sendDueReminders(env).catch(e => console.warn('[push] reminder failed:', getField(e, 'message') ?? e)))
      return
    }
    ctx.waitUntil(handleCron(env))
    ctx.waitUntil(cleanupTaskFiles(env).catch(e => console.warn('[files] cleanup failed:', getField(e, 'message') ?? e)))   // 消して30日を過ぎた業務の添付
  },
}

async function _fetch(request: Request, env: Env, ctx: ExecutionContext | undefined): Promise<Response> {
  {
    // 検証環境だけ、失敗応答へ原因の要約を載せる（本番は DEBUG_ERRORS を設定しない）
    setDebugErrors(env.DEBUG_ERRORS === '1')

    const url    = new URL(request.url)
    const origin = request.headers.get('Origin') || ''
    const allowedOrigin = env.ALLOWED_ORIGIN || ''

    // CORS プリフライト
    if (request.method === 'OPTIONS') {
      return new Response(null, {
        status: 204,
        headers: { ...corsHeaders(origin, allowedOrigin), 'Access-Control-Max-Age': '86400' },
      })
    }

    // Origin 検証（フェイルクローズ・S-E）: Origin が有り、かつ許可リスト外なら拒否。
    // ALLOWED_ORIGIN 未設定でも既定の許可（本番/プレビュー/ローカル）以外は通さない。
    if (origin && !isAllowedOrigin(origin, allowedOrigin)) {
      return new Response('Forbidden', { status: 403 })
    }

    const path = url.pathname

    // 本文の大きさ（SEC-05）: 認証・D1・DO より前に、経路の形で決めた上限を超える本文を断る（bodyLimit.js）
    const capped = await guardBody(request, path)
    if (capped.error) return resultResponse(capped.error, origin, allowedOrigin)
    request = capped.request

    // ── 全ルートを try/catch で包む（例外時も必ずCORSヘッダーを返す）─────────
    try {
    const res = await dispatch(ROUTES, { request, env, ctx, url, path, origin, allowedOrigin }, path)
    if (res instanceof Pass) return res.p   // DO へつなぐ応答は、前と同じく待たずに返す
    if (res !== undefined) return res
    return jsonResponse({ code: 'no_route', error: 'Not found' }, 404, origin, allowedOrigin)   // 経路が無い（SDD-02 の照合が見分ける）
    } catch (e) {
      // 未処理の例外でも必ずCORSヘッダー付きでエラーを返す
      // 内部の例外メッセージ（SQL・テーブル名・ライブラリの文言）は利用者へ返さない。log にだけ残す
      console.error('[Worker] Unhandled error:', request.method, path, getField(e, 'message') ?? e)
      securityEvent('internal_error', { method: request.method, path })
      // サーバー自身のエラーも同じ表に（OBS-001）。応答は待たせない
      if (env.DB) {
        const job = safeRecordErrors(env.DB, normalizeErrors([{ kind: 'worker', message: `${request.method} ${getField(e, 'name') ?? 'Error'}: ${getField(e, 'message') ?? e}`, stack: getField(e, 'stack') ?? '', path }], 'worker'), {})
        if (ctx?.waitUntil) ctx.waitUntil(job)
      }
      return jsonResponse({ code: 'internal_error', error: 'サーバーでエラーが発生しました。しばらく待ってから再度お試しください' }, 500, origin, allowedOrigin)
    }
  }
}


// ── 経路の表（§16-9）。上から順に見て、最初に当たった経路の応答を返す（振り分けは routeTable.ts）
const _staffInviteOrPending = async ({ request, env, url, path, origin, allowedOrigin }: RouteCtx): Promise<Response> => {
  const ip = clientIp(request)
  if (await isIpBlocked(env.DB, ip, 'login')) {
    return jsonResponse({ error: '試行が多すぎます。しばらく待ってから再度お試しください' }, 429, origin, allowedOrigin)
  }
  const result = path === '/staff/invite'
    ? await handleInviteInfo(env.DB, url.searchParams.get('token') ?? '')
    : await handleStaffPending(env.DB, url.searchParams.get('key') ?? '')
  if (getField(result, '_status') === 404) await recordIpFail(env.DB, ip, 'login')
  return resultResponse(result, origin, allowedOrigin)
}

const STORE_ROUTES: Route<StoreCtx>[] = [
  ...STORE_DATA_ROUTES,

  ...STORE_STAFF_ROUTES,

  ...STORE_SESSION_ROUTES,

  ...STORE_TASK_ROUTES,
  ...STORE_SESSION_OP_ROUTES,

  ...STORE_AI_KEY_ROUTES,
]

const ROUTES: Route<RouteCtx>[] = [
  // ── 品目の画像（読み出し）── 認証なし。id が推測できない乱数であることで守る（imageHandler.js）
  route('GET', /^\/img\/([A-Z]{4,8})\/([0-9a-f]{32})\/([tf])$/, async ({ env }, imgMatch) => {
    return await handleImageGet(env.IMAGES, imgMatch[1] ?? '', imgMatch[2] ?? '', imgMatch[3] ?? '')
  }),

  // ── 認証 API ──────────────────────────────────────────────────────────────
  // POST /errors … 画面で起きたエラー（OBS-001・D-057）。ログインしていなくても送れる（ログイン前の画面の不具合も拾う）。
  // IP ごとに15分30回まで。中身は伏せてから残し、同じエラーは1日1行にまとめる
  route('POST', '/errors', async ({ request, env, origin, allowedOrigin }) => {
    const r = await handleErrorReport(env.DB, request, max => readJsonBodyWithLimit(request, max))
    return jsonResponse(r.body, r.status, origin, allowedOrigin)
  }, DB),
  // GET /ops/errors … 集めたエラーの要約（運用の人と AI が読む・鍵 OPS_READ_KEY・HARN-001）。中身は opsErrors.js
  route('GET', '/ops/errors', async ({ request, env, url, origin, allowedOrigin }) => {
    const r = await handleOpsErrors(env, request, url)
    return jsonResponse(r.body, r.status, origin, allowedOrigin)
  }, DB),
  // 新規登録の受付中か（ログイン画面の「新規登録」を出すか）。止めている間は POST も断る
  route('GET', '/auth/register', async ({ env, origin, allowedOrigin }) => {
    return jsonResponse({ open: env.REGISTRATION_CLOSED !== '1' }, 200, origin, allowedOrigin)
  }, DB),
  route('POST', '/auth/register', async ({ request, env, origin, allowedOrigin }) => {
    if (env.REGISTRATION_CLOSED === '1') {
      return jsonResponse({ code: 'registration_closed', error: '新規登録はいま受け付けていません' }, 403, origin, allowedOrigin)
    }
    // 店舗の量産を止める（SEC-005）。成否に関わらず IP ごとに数える（1時間に5回まで）
    const ip = clientIp(request)
    if (await isIpBlocked(env.DB, ip, 'register')) {
      return jsonResponse({ code: 'rate_limited', error: '登録の回数が多すぎます。しばらく待ってから再度お試しください' }, 429, origin, allowedOrigin)
    }
    await recordIpFail(env.DB, ip, 'register')
    return resultResponse(await handleRegister(
      env.DB,
      await request.json(),
      { defaultPlan: env.DEFAULT_STORE_PLAN },
    ), origin, allowedOrigin)
  }, DB),
  route('POST', '/auth/login', async ({ request, env, origin, allowedOrigin }) => {
    // IP単位の横断制限（店舗コードを変えながらの総当たりを塞ぐ。店舗単位制限は handleLogin 内）
    const ip = clientIp(request)
    if (await isIpBlocked(env.DB, ip, 'login')) {
      return jsonResponse({ error: 'ログイン試行が多すぎます。しばらく待ってから再度お試しください' }, 429, origin, allowedOrigin)
    }
    const body: unknown = await request.json()
    const result = await handleLogin(env.DB, body)
    const status = getField(result, '_status')
    if (status === 401) await recordIpFail(env.DB, ip, 'login')
    if (status === 401 || status === 429) {
      securityEvent(status === 429 ? 'login_locked' : 'login_failed', { ip, shop: String(getField(body, 'shopCode') ?? '').toUpperCase().slice(0, 8) })
    }
    return resultResponse(result, origin, allowedOrigin)
  }, DB),
  // ── スタッフ（段 2-1）。ログイン前の経路は IP 単位で総当たりを止める ──
  route('POST', '/auth/staff-login', async ({ request, env, origin, allowedOrigin }) => {
    const ip = clientIp(request)
    if (await isIpBlocked(env.DB, ip, 'login')) {
      return jsonResponse({ error: 'ログイン試行が多すぎます。しばらく待ってから再度お試しください' }, 429, origin, allowedOrigin)
    }
    const body: unknown = await request.json().catch(() => ({}))
    const result = await handleStaffLogin(env.DB, body)
    const status = getField(result, '_status')
    if (status === 401) await recordIpFail(env.DB, ip, 'login')
    if (status === 401 || status === 429) {
      securityEvent(status === 429 ? 'staff_login_locked' : 'staff_login_failed', { ip, shop: String(getField(body, 'shopCode') ?? '').toUpperCase().slice(0, 8) })
    }
    return resultResponse(result, origin, allowedOrigin)
  }, DB),
  route('POST', '/auth/pin', async ({ request, env, origin, allowedOrigin }) => {
    const ip = clientIp(request)
    if (await isIpBlocked(env.DB, ip, 'login')) {
      return jsonResponse({ error: '試行が多すぎます。しばらく待ってから再度お試しください' }, 429, origin, allowedOrigin)
    }
    const result = await handlePinChange(env.DB, request, await request.json().catch(() => ({})))
    if (getField(result, '_status') === 401 && getField(result, 'code') === 'wrong_pin') await recordIpFail(env.DB, ip, 'login')
    return resultResponse(result, origin, allowedOrigin)
  }, DB),
  route('GET', '/auth/me', async ({ request, env, origin, allowedOrigin }) => {
    return resultResponse(await handleMe(env.DB, request), origin, allowedOrigin)
  }, DB),
  route('GET', '/staff/invite', _staffInviteOrPending, DB),
  route('GET', '/staff/pending', _staffInviteOrPending, DB),
  route('POST', '/staff/join', async ({ request, env, ctx, origin, allowedOrigin }) => {
    const ip = clientIp(request)
    if (await isIpBlocked(env.DB, ip, 'login')) {
      return jsonResponse({ error: '試行が多すぎます。しばらく待ってから再度お試しください' }, 429, origin, allowedOrigin)
    }
    const result = await handleStaffJoin(env.DB, await request.json().catch(() => ({})))
    if (getField(result, '_status') === 404) await recordIpFail(env.DB, ip, 'login')
    if ('pendingKey' in result && result.pendingKey) {
      const job = notifyStaffJoin(env, result.shopCode, result.name, result.assigneeId).catch(e => console.warn('[push] staff join notify failed:', getField(e, 'message') ?? e))
      if (ctx?.waitUntil) ctx.waitUntil(job)
    }
    return resultResponse(result, origin, allowedOrigin)
  }, DB),
  route('POST', '/auth/logout', async ({ request, env, origin, allowedOrigin }) => {
    return jsonResponse(await handleLogout(env.DB, request), 200, origin, allowedOrigin)
  }, DB),
  route('DELETE', '/auth/account', async ({ request, env, origin, allowedOrigin }) => {
    const body: unknown = await request.json().catch(() => ({}))
    const result = await handleAccountDelete(
      env.DB,
      request,
      body,
      // 画像（R2）も同じ削除で消す。失敗したら部屋の削除と同じく失敗として返す
      shopCode => Promise.all([purgeAccountRooms(env.ROOMS, shopCode), purgeShopImages(env.IMAGES, shopCode), closeStoreFeed(env, shopCode)]),
    )
    return resultResponse(result, origin, allowedOrigin)
  }, DB),

  // ── 店舗 API ──────────────────────────────────────────────────────────────
  // POST /store/create（PIN の無い店舗を認証なしで作る旧経路）は廃止した。
  // 店舗は /auth/register（PIN 必須）でだけ作る。旧経路は誰でも無制限に店を作れ、
  // できた店は店舗コードだけで全データを読み書きできた。
  // /store/:code/*
  route('*', /^\/store\/([A-Z]{4,8})(\/.*)?$/i, async (c, storeMatch) => {
    const { request, env, origin, allowedOrigin } = c
    const code    = (storeMatch[1] ?? '').toUpperCase()
    const subpath = storeMatch[2] ?? ''

    // データ系API（config/inventory/history/room）は後方互換ソフト認証で保護。
    // PIN設定済み店舗はトークン必須、レガシー店舗は従来通り許可。
    if (/^\/(config|inventory|history|room|orders|movements)(\/|$)/.test(subpath)) {
      if (!(await verifyStoreAccess(env.DB, code, request))) {
        return jsonResponse({ error: '認証が必要です' }, 401, origin, allowedOrigin)
      }
    }
    return dispatch(STORE_ROUTES, { ...c, code, subpath }, subpath)
  }, DB),

  // ── プッシュ通知 ───────────────────────────────────────────────────────────
  route('GET', '/api/push/vapid-key', async ({ env, origin, allowedOrigin }) => {
    return jsonResponse({ key: env.VAPID_PUBLIC_KEY || null }, 200, origin, allowedOrigin)
  }),

  // POST /pdf（サーバーでのPDF解析）は廃止した（User決定 2026-10-08・DS-07）。
  // App は端末内の pdfjs で解析しており、呼び出しは無かった。Worker に pdfjs を置かないことで、
  // 細工したPDFを解析させる経路（pdfjs-dist の既知の脆弱性を含む）そのものを無くす。

  // ── 完了後ゲスト閲覧（無認証・URLが鍵）────────────────────────────────────
  // GET /room/:code/result?s=<sessionId> — D1 スナップショットから金額抜きの結果を返す
  route('GET', /^\/room\/([A-Z0-9]{4,8})\/result$/i, async ({ request, env, url, origin, allowedOrigin }, resultMatch) => {
    const code = (resultMatch[1] ?? '').toUpperCase()
    const sid  = url.searchParams.get('s') ?? ''
    if (!env.DB) return jsonResponse({ error: 'サービスを利用できません' }, 503, origin, allowedOrigin)
    const ip = clientIp(request)
    if (await isIpBlocked(env.DB, ip, 'probe')) {
      return jsonResponse({ error: 'アクセスが多すぎます。しばらく待ってから再度お試しください' }, 429, origin, allowedOrigin)
    }
    const activeStore = await env.DB.prepare(
      'SELECT shop_code FROM stores WHERE shop_code = ? AND deleted_at IS NULL AND deletion_pending_at IS NULL'
    ).bind(code).first<Pick<StoreRow, 'shop_code'>>()
    if (!activeStore) {
      await recordIpFail(env.DB, ip, 'probe')
      return jsonResponse({ error: 'この棚卸は閲覧できません' }, 404, origin, allowedOrigin)
    }
    const result = await handleRoomResult(env.DB, code, sid)
    // 「見つからない・無効」は総当たり探索とみなして記録（期間切れ 410 は除外）
    const status = getField(result, '_status')
    if (status === 400 || status === 404) await recordIpFail(env.DB, ip, 'probe')
    return resultResponse(result, origin, allowedOrigin)
  }),

  // ── ルーム API（ルームID = 店舗コード）────────────────────────────────────
  // 存在しない店舗コードは Worker 層で 404 にして DO を起動させない。
  // 失敗を IP 単位で記録し、上限超過でブロック（ルームコード総当たり対策）
  route('*', /^\/room\/([A-Z0-9]{4,8})\/(dissolve|status|ws)$/i, async ({ request, env, url, origin, allowedOrigin }, roomMatch) => {
    const code   = (roomMatch[1] ?? '').toUpperCase()
    const action = (roomMatch[2] ?? '').toLowerCase()

    // 店舗存在確認はルーム認可境界の一部。DB未設定・D1障害を「存在するかもしれない」と
    // 解釈してDOへ通すと、DO側でも保護状態を確認できず新規ホスト発行へ倒れ得るため閉じる。
    if (!env.DB) {
      return jsonResponse({ code: 'service_unavailable', error: 'サービスを一時的に利用できません' }, 503, origin, allowedOrigin)
    }

    const ip = clientIp(request)
    // レート制限の読取失敗は本体を止めないが、直後の店舗認可は必ず成功を要求する。
    if (await isIpBlocked(env.DB, ip, 'probe')) {
      return jsonResponse({ error: 'アクセスが多すぎます。しばらく待ってから再度お試しください' }, 429, origin, allowedOrigin)
    }
    let store: Pick<StoreRow, 'shop_code'> | null
    try {
      store = await env.DB.prepare(
        'SELECT shop_code FROM stores WHERE shop_code = ? AND deleted_at IS NULL AND deletion_pending_at IS NULL'
      ).bind(code).first<Pick<StoreRow, 'shop_code'>>()
    } catch (e) {
      console.error('[Worker] room gate store lookup failed (fail-closed):', getField(e, 'message') ?? e)
      return jsonResponse({ code: 'service_unavailable', error: 'サービスを一時的に利用できません' }, 503, origin, allowedOrigin)
    }
    if (!store) {
      await recordIpFail(env.DB, ip, 'probe')
      return jsonResponse({ error: 'ルームが見つかりません' }, 404, origin, allowedOrigin)
    }

    // 種類でルーム（DOインスタンス）を分ける。棚卸=既定、発注=:order。
    // ユーザーが見るコードは shopCode のままで、?type=order でDO名だけ切り替える。
    const rtype  = url.searchParams.get('type') === 'order' ? ':order' : ''
    const id   = env.ROOMS.idFromName(`room:${code}${rtype}`)
    const room = env.ROOMS.get(id)
    if (action === 'ws' && request.method === 'GET') return new Pass(room.fetch(request))
    if ((action === 'dissolve' && request.method === 'POST') ||
        (action === 'status'   && request.method === 'GET')) {
      const res  = await room.fetch(request)
      const body: unknown = await res.json().catch(() => ({}))
      // 最近の変更（品目名・数量・名前）と sessionId は、この店にログインしている端末にだけ渡す。
      // sessionId はゲスト参加の鍵（joinSessionId）と完了結果リンクの鍵を兼ねるため、
      // 店舗コードだけで読めると招待リンク無しでルームへ入れてしまう。
      // 未ログインの端末には、リンクで同じ ID を既に持っている（?s= が一致する）ときだけ返す。
      if (action === 'status' && body && typeof body === 'object') {
        const authCode = await verifyAuth(env.DB, request).catch(() => null)
        if (authCode !== code) {
          Reflect.deleteProperty(body, 'recent')
          const s = url.searchParams.get('s')
          if (!s || s !== getField(body, 'sessionId')) Reflect.deleteProperty(body, 'sessionId')
        }
      }
      return jsonResponse(body, res.status, origin, allowedOrigin)
    }
  }),

  // ── AI の入口（MCP・AI 用の鍵だけで入る）── mcpRoutes.ts・docs/mcp-server.md
  ...MCP_ROUTES,
  ...OAUTH_ROUTES,

  // ── ヘルスチェック ────────────────────────────────────────────────────────
  route('GET|HEAD', '/health', async () => {
    return new Response('OK', { headers: { 'Content-Type': 'text/plain' } })
  }),

]
