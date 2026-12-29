// 経路の門（TS-001 段階2・§16-9）: ログインした店か・役割の権限があるか・記録に刻む「誰が」・金額を見られるか。
// 経路の表（index.js）の処理が呼ぶ。断るときは CORS 付きの応答を返し、通すときは null を返す
import { verifyAuth } from './authHandler.js'
import { authContext, ctxCan, type AuthCtx } from './staffHandler.js'
import { OWNER_ID, ensureOwnerUnified } from './ownerHandler.js'
import { securityEvent } from './securityLog.js'
import { jsonResponse } from './httpResponse.js'
import { getField } from './unknownField.js'
import type { StoreRow } from './d1Rows.js'
import { PERMS } from '../../shared/permissions.js'

const PERM_LABEL: Readonly<Record<string, string | undefined>> = PERMS

export async function _requireAuth(db: D1Database, request: Request, code: string, origin: string, allowedOrigin: string): Promise<Response | null> {
  const authCode = await verifyAuth(db, request)
  if (authCode !== code) return jsonResponse({ error: '認証が必要です' }, 401, origin, allowedOrigin)
  return null
}

/** 応答に付ける CORS の値（ルーターが持っている origin と、許した origin） */
export interface Cors { origin: string, allowedOrigin: string }

/**
 * 役割の権限を確かめる（段 2-3）。オーナー・管理者は全部できる。スタッフは役割＋足し引き。
 * PIN の無い古い店舗（トークン無しで使える）は、これまで通りオーナーと同じに扱う。
 */
export async function _requirePerm(
  db: D1Database, request: Request, code: string, perms: string | string[], { origin, allowedOrigin }: Cors,
): Promise<Response | null> {
  const ctx = await authContext(db, request)
  if (!ctx) {
    const store = await db.prepare('SELECT pin_hash FROM stores WHERE shop_code = ?').bind(code).first<Pick<StoreRow, 'pin_hash'>>()
    if (store && !store.pin_hash) return null
    return jsonResponse({ error: '認証が必要です' }, 401, origin, allowedOrigin)
  }
  if (ctx.shopCode !== code) return jsonResponse({ error: '認証が必要です' }, 401, origin, allowedOrigin)
  const missing = (Array.isArray(perms) ? perms : [perms]).filter(p => !ctxCan(ctx, p))
  if (!missing.length) return null
  securityEvent('perm_denied', { shop: code, role: ctx.role, missing, path: new URL(request.url).pathname, method: request.method })
  return jsonResponse({
    code: 'forbidden', missing,
    error: `この操作（${missing.map(p => PERM_LABEL[p] ?? p).join('・')}）はできません。管理者に許可してもらってください`,
  }, 403, origin, allowedOrigin)
}
/** perms のどれか1つがあれば通す（_requirePerm は全部を要求する） */
export async function _requireAnyPerm(
  db: D1Database, request: Request, code: string, perms: readonly [string, ...string[]], cors: Cors,
): Promise<Response | null> {
  const ctx = await authContext(db, request)
  if (ctx && ctx.shopCode === code && perms.some(p => ctxCan(ctx, p))) return null
  return _requirePerm(db, request, code, perms[0], cors)
}

/** 記録に刻む「誰が」。ctx は店のトークンの持ち主（無い・別の店なら null） */
export interface Actor {
  name: string | null
  id: string
  staff: boolean
  admin: boolean
  ctx: AuthCtx | null
}
/**
 * 記録に刻む「誰が」（段 2-2）。スタッフはトークンの本人（画面から偽れない）、
 * オーナーと暗証番号なしの古い店は、画面が送る端末名・端末 ID のまま。
 */
export async function _actor(db: D1Database, request: Request, code: string, body: unknown): Promise<Actor> {
  const ctx = await authContext(db, request)
  if (ctx?.staffId && ctx.shopCode === code) return { name: ctx.name, id: ctx.staffId, staff: true, admin: ctx.isAdmin, ctx }
  const str = (v: unknown, n: number): string => (typeof v === 'string' ? v.trim().slice(0, n) : '')
  // オーナーはどの端末でも ID 'owner'（User決定 2026-10-14）。初回は既存の記録を寄せ、名前が無ければ端末名で決める
  if (ctx && ctx.shopCode === code) {
    const name = ctx.name || await ensureOwnerUnified(db, code, str(getField(body, 'by'), 40))
    return { name, id: OWNER_ID, staff: false, admin: true, ctx }
  }
  return { name: str(getField(body, 'by'), 40), id: str(getField(body, 'byId'), 64), staff: false, admin: false, ctx: null }
}

/**
 * 金額（単価・小計・在庫金額）を見られるか（段 2-3 の money）。オーナー・管理者・社員は見られる。
 * PIN の無い古い店舗（トークン無しで使える）は、これまで通りオーナーと同じに扱う。
 * 呼ぶのは店舗の認証を通った後。それでもトークンが読めない・店が違うときは見せない側に倒す。
 */
export async function _canSeeMoney(db: D1Database, request: Request, code: string): Promise<boolean> {
  const ctx = await authContext(db, request)
  if (!ctx) {
    const store = await db.prepare('SELECT pin_hash FROM stores WHERE shop_code = ?').bind(code).first<Pick<StoreRow, 'pin_hash'>>()
    return !!store && !store.pin_hash
  }
  return ctx.shopCode === code && ctxCan(ctx, 'money')
}
