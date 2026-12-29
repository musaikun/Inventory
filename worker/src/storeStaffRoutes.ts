// 店の経路のうち、通知の購読・在席・スタッフ・オーナーと店の名前・品目の画像（REF-001）。
// index.js の STORE_ROUTES から移した。並びは今のまま（index.js が STORE_DATA_ROUTES の後に並べる）
import { authContext, handleStaffList, handleStaffInvite, handleStaffInviteRevoke, handleStaffUnlock } from './staffHandler.js'
import { handleStaffAction } from './staffAction.js'
import { savePushSubscription, deletePushSubscription, savePushOwner, sendTestPush } from './pushHandler.js'
import { handlePresenceBeat, handlePresenceGet } from './presenceHandler.js'
import { OWNER_ID, ensureOwnerUnified, setOwnerName, setStoreName } from './ownerHandler.js'
import { handleStaffActivity } from './activityHandler.js'
import { personalPrefix, purgeFiles } from './fileOwner.js'
import { handleImageUpload, handleImageDelete } from './imageHandler.js'
import { readJsonBodyWithLimit } from './bodyLimit.js'
import { MAX_PUSH_SUBSCRIPTION_BYTES } from './constants.js'
import { jsonResponse, resultResponse } from './httpResponse.js'
import { storeRoute } from './routeTable.js'
import type { Route, StoreCtx } from './routeTable.js'
import { _requireAuth, _requirePerm, _actor } from './routeGuards.js'
import { getField } from './unknownField.js'
import type { StoreRow, StaffRow } from './d1Rows.js'

const _pushOwnerOrTest = async ({ request, env, origin, allowedOrigin, code, subpath }: StoreCtx): Promise<Response> => {
  const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
  if (deny) return deny
  const parsed = await readJsonBodyWithLimit(request, MAX_PUSH_SUBSCRIPTION_BYTES)
  if (parsed.error) return resultResponse(parsed.error, origin, allowedOrigin)
  const result = subpath === '/push/prefs'
    ? await savePushOwner(env.DB, code, parsed.body, (await _actor(env.DB, request, code, { byId: getField(parsed.body, 'byId') })).id)
    : await sendTestPush(env, code, parsed.body)
  return resultResponse(result, origin, allowedOrigin)
}

export const STORE_STAFF_ROUTES: Route<StoreCtx>[] = [
  // POST/DELETE /store/:code/push/subscribe（strict auth + bounded payload）
  storeRoute('POST|DELETE', '/push/subscribe', async ({ request, env, origin, allowedOrigin, code }) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    const parsed = await readJsonBodyWithLimit(request, MAX_PUSH_SUBSCRIPTION_BYTES)
    if (parsed.error) return resultResponse(parsed.error, origin, allowedOrigin)
    const result = request.method === 'POST'
      ? await savePushSubscription(env.DB, code, parsed.body, (await _actor(env.DB, request, code, { byId: getField(parsed.body, 'byId') })).id)
      : await deletePushSubscription(env.DB, code, getField(parsed.body, 'endpoint'))
    return resultResponse(result, origin, allowedOrigin)
  }),

  // ── スタッフの管理（段 2-1・管理者だけ。権限の確認は staffHandler の中）──
  // POST /store/:code/presence … アプリを開いている知らせ（90秒ごと・閉じるとき state:'off'。段 2-5）
  storeRoute('POST', '/presence', async ({ request, env, origin, allowedOrigin, code }) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    const parsed = await readJsonBodyWithLimit(request, 1024)
    const body = parsed.error ? {} : (parsed.body ?? {})
    const who = await _actor(env.DB, request, code, body)
    return resultResponse(await handlePresenceBeat(env.DB, code, who, getField(body, 'state') === 'off' ? 'off' : 'on'), origin, allowedOrigin)
  }),
  // GET /store/:code/presence?days=7 … いま開いている人・開いていた記録（管理者だけ）
  storeRoute('GET', '/presence', async ({ request, env, url, origin, allowedOrigin, code }) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    const denyP = await _requirePerm(env.DB, request, code, 'monitor', { origin, allowedOrigin })
    if (denyP) return denyP
    return jsonResponse(await handlePresenceGet(env.DB, code, url.searchParams.get('days')), 200, origin, allowedOrigin)
  }),

  // GET /store/:code/staff/names … 担当を選ぶための名前（承認済みの人だけ。ログインしていれば誰でも・段 2-4）
  storeRoute('GET', '/staff/names', async ({ request, env, origin, allowedOrigin, code }) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    const rows = (await env.DB.prepare("SELECT id, name FROM staff WHERE shop_code = ? AND status = 'active' ORDER BY created_at")
      .bind(code).all<Pick<StaffRow, 'id' | 'name'>>()).results ?? []
    // オーナーも担当に入れられる（先頭。User決定 2026-10-14）
    const ownerName = (await env.DB.prepare('SELECT owner_name FROM stores WHERE shop_code = ?').bind(code).first<Pick<StoreRow, 'owner_name'>>().catch(() => null))?.owner_name
    const people = [{ id: OWNER_ID, name: ownerName || 'オーナー', owner: true }, ...rows.map(r => ({ id: r.id, name: r.name }))]
    return jsonResponse({ staff: people }, 200, origin, allowedOrigin)
  }),
  // GET /store/:code/staff/:id/activity?days=30 … その人の作業時間とやったこと（ほかのスタッフの使用履歴の権限）
  storeRoute('GET', /^\/staff\/([\w-]{1,64})\/activity$/, async ({ request, env, url, origin, allowedOrigin, code }, actMatch) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    const denyP = await _requirePerm(env.DB, request, code, 'monitor', { origin, allowedOrigin })
    if (denyP) return denyP
    return jsonResponse(await handleStaffActivity(env.DB, code, actMatch[1] ?? '', url.searchParams.get('days')), 200, origin, allowedOrigin)
  }),
  // PUT /store/:code/owner-name { name } … オーナーの名前を変える（オーナー本人だけ。過去の記録の名前もそろえる）
  storeRoute('PUT', '/owner-name', async ({ request, env, origin, allowedOrigin, code }) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    const ctx = await authContext(env.DB, request)
    if (!ctx || ctx.shopCode !== code || ctx.role !== 'owner') {
      return jsonResponse({ code: 'forbidden', error: 'オーナーの名前はオーナーだけが変えられます' }, 403, origin, allowedOrigin)
    }
    const body: unknown = await request.json().catch(() => ({}))
    await ensureOwnerUnified(env.DB, code, getField(body, 'name'))
    return resultResponse(await setOwnerName(env.DB, code, getField(body, 'name')), origin, allowedOrigin)
  }),
  // PUT /store/:code/store-name { name } … 店名を変える（オーナーと管理者）
  storeRoute('PUT', '/store-name', async ({ request, env, origin, allowedOrigin, code }) => {
    const deny = await _requireAuth(env.DB, request, code, origin, allowedOrigin)
    if (deny) return deny
    const ctx = await authContext(env.DB, request)
    if (!ctx || ctx.shopCode !== code || !['owner', 'admin'].includes(ctx.role)) {
      return jsonResponse({ code: 'forbidden', error: '店名はオーナーと管理者だけが変えられます' }, 403, origin, allowedOrigin)
    }
    const body: unknown = await request.json().catch(() => ({}))
    return resultResponse(await setStoreName(env.DB, code, getField(body, 'name')), origin, allowedOrigin)
  }),
  storeRoute('GET', '/staff', async ({ request, env, origin, allowedOrigin, code }) => {
    return resultResponse(await handleStaffList(env.DB, request, code), origin, allowedOrigin)
  }),
  storeRoute('POST', '/staff/invites', async ({ request, env, origin, allowedOrigin, code }) => {
    const parsed = await readJsonBodyWithLimit(request, 4096)
    if (parsed.error) return resultResponse(parsed.error, origin, allowedOrigin)
    return resultResponse(await handleStaffInvite(env.DB, request, code, parsed.body), origin, allowedOrigin)
  }),
  storeRoute('DELETE', /^\/staff\/invites\/(inv_[0-9a-f]{16})$/, async ({ request, env, origin, allowedOrigin, code }, invDel) => {
    return resultResponse(await handleStaffInviteRevoke(env.DB, request, code, invDel[1] ?? ''), origin, allowedOrigin)
  }),
  storeRoute('POST', /^\/staff\/(st_[0-9a-f]{16})\/(approve|reject|stop|resume|delete|role|grants|unlock)$/, async ({ request, env, ctx, origin, allowedOrigin, code }, stAct) => {
    const parsed = await readJsonBodyWithLimit(request, 4096)
    const body = parsed.error ? {} : (parsed.body ?? {})
    const result = stAct[2] === 'unlock'
      ? await handleStaffUnlock(env.DB, request, code, stAct[1] ?? '')
      : await handleStaffAction(env.DB, request, { code: code, id: stAct[1] ?? '' }, stAct[2] ?? '', body)
    if (stAct[2] === 'delete' && getField(result, 'staff')) ctx?.waitUntil?.(purgeFiles(env.IMAGES, personalPrefix(code, stAct[1] ?? '')))
    return resultResponse(result, origin, allowedOrigin)
  }),

  // PUT /store/:code/push/prefs … この端末が誰のものか（道の名前は昔のまま） / POST /store/:code/push/test … 試しの通知
  storeRoute('PUT', '/push/prefs', _pushOwnerOrTest),
  storeRoute('POST', '/push/test', _pushOwnerOrTest),

  // POST /store/:code/images … 品目の画像を保存（要認証・端末で圧縮済みの thumb / full）
  storeRoute('POST', '/images', async ({ request, env, origin, allowedOrigin, code }) => {
    const deny = await _requirePerm(env.DB, request, code, 'item.edit', { origin, allowedOrigin })
    if (deny) return deny
    return resultResponse(await handleImageUpload(env.IMAGES, code, request), origin, allowedOrigin)
  }),
  // DELETE /store/:code/images/:id （要認証）
  storeRoute('DELETE', /^\/images\/([0-9a-f]{32})$/, async ({ request, env, origin, allowedOrigin, code }, imageDelMatch) => {
    const deny = await _requirePerm(env.DB, request, code, 'item.edit', { origin, allowedOrigin })
    if (deny) return deny
    return resultResponse(await handleImageDelete(env.IMAGES, code, imageDelMatch[1] ?? ''), origin, allowedOrigin)
  }),

]
