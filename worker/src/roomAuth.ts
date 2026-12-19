// ルーム（RoomDO）のホストの確かめ: 店が PIN で守られているか・join のトークンがこの店のものか・金額を見られるか
import { MAX_TOKEN_LEN } from './constants.js'
import { verifyAuthToken } from './authHandler.js'
import { rejectReusedToken } from './tokenRotation.js'
import { authContext, ctxCan } from './staffHandler.js'
import { getField } from './unknownField.js'
import type { StoreRow } from './d1Rows.js'

// PIN設定済み（＝D1認証で保護すべき）店舗か。明示的に存在しPIN未設定と確認できた
// 店舗だけfalse（レガシー）にする。不明・DB未設定・D1障害は保護対象として扱い、
// 続くauth token検証も成功しない限り新規host tokenを発行しない。
export async function isStoreProtected(env: Env | undefined, shopCode: unknown): Promise<boolean> {
  if (!shopCode || !env?.DB) return true
  try {
    const row = await env.DB.prepare('SELECT pin_hash FROM stores WHERE shop_code = ?').bind(shopCode).first<Pick<StoreRow, 'pin_hash'>>()
    return !row || !!row.pin_hash
  } catch (e) {
    console.error('[RoomDO] store protection lookup failed (fail-closed):', getField(e, 'message') ?? e)
    return true
  }
}

/**
 * ホストが金額（単価）を見られるか（段 2-3 の money）。
 * トークンで人が分かれば役割で決める（オーナー・管理者・社員は見られる）。
 * 人が分からないとき（トークンなし・失効）は、PIN の無い古い店（役割が無い）だけ見せる。
 * D1 の無い環境（開発・単体テスト）は従来どおり見せる。D1 障害は見せない側へ倒す。
 */
export async function hostSeesMoney(env: Env | undefined, shopCode: unknown, rawToken: unknown): Promise<boolean> {
  if (!shopCode || !env?.DB) return true
  try {
    const token = String(rawToken ?? '').slice(0, MAX_TOKEN_LEN)
    const ctx = token
      ? await authContext(env.DB, new Request('https://internal/', { headers: { Authorization: `Bearer ${token}` } }))
      : null
    if (ctx && ctx.shopCode === shopCode) return ctxCan(ctx, 'money')
    return !(await isStoreProtected(env, shopCode))
  } catch (e) {
    console.error('[RoomDO] host money check failed (hide prices):', getField(e, 'message') ?? e)
    return false
  }
}

// join メッセージの認証トークンが、この店舗の有効な D1 トークンか。
export async function hostAuthOk(env: Env | undefined, shopCode: unknown, rawToken: unknown): Promise<boolean> {
  if (!shopCode || !env?.DB) return false
  try {
    const token = String(rawToken ?? '').slice(0, MAX_TOKEN_LEN)
    // 入れ替え済みの古いトークンが猶予の後に使われたら、同じ流れを取り消して断る（SEC-006）
    if (token && await rejectReusedToken(env.DB, token)) return false
    const tokenStore = await verifyAuthToken(env.DB, token)
    return !!tokenStore && tokenStore === shopCode
  } catch (e) {
    console.error('[RoomDO] host auth check failed:', getField(e, 'message') ?? e)
    return false
  }
}
