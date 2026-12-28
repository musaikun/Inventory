// ルームの入口の確かめ（存在しない店舗コードは DO を起動させずに 404。失敗は IP ごとに数えて総当たりを止める）
import { clientIp, isIpBlocked, recordIpFail } from './rateLimiter.js'
import { jsonResponse } from './httpResponse.js'
import { getField } from './unknownField.js'
import type { StoreRow } from './d1Rows.js'

/**
 * 店舗があれば null、無い・確かめられないときは返す応答。
 * 店舗存在確認はルーム認可境界の一部。DB未設定・D1障害を「存在するかもしれない」と
 * 解釈してDOへ通すと、DO側でも保護状態を確認できず新規ホスト発行へ倒れ得るため閉じる。
 */
export async function roomStoreGate(db: D1Database | undefined, request: Request, code: string, origin: string, allowedOrigin: string): Promise<Response | null> {
  if (!db) {
    return jsonResponse({ code: 'service_unavailable', error: 'サービスを一時的に利用できません' }, 503, origin, allowedOrigin)
  }
  const ip = clientIp(request)
  // レート制限の読取失敗は本体を止めないが、直後の店舗認可は必ず成功を要求する。
  if (await isIpBlocked(db, ip, 'probe')) {
    return jsonResponse({ error: 'アクセスが多すぎます。しばらく待ってから再度お試しください' }, 429, origin, allowedOrigin)
  }
  let store: Pick<StoreRow, 'shop_code'> | null
  try {
    store = await db.prepare(
      'SELECT shop_code FROM stores WHERE shop_code = ? AND deleted_at IS NULL AND deletion_pending_at IS NULL'
    ).bind(code).first<Pick<StoreRow, 'shop_code'>>()
  } catch (e) {
    console.error('[Worker] room gate store lookup failed (fail-closed):', getField(e, 'message') ?? e)
    return jsonResponse({ code: 'service_unavailable', error: 'サービスを一時的に利用できません' }, 503, origin, allowedOrigin)
  }
  if (!store) {
    await recordIpFail(db, ip, 'probe')
    return jsonResponse({ error: 'ルームが見つかりません' }, 404, origin, allowedOrigin)
  }
  return null
}
