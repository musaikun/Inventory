// ── 認証（店舗アカウント登録・ログイン・トークン検証）────────────────────────

import { _now, genUniqueShopCode } from './workerUtils.js'
import { revokeTokenFamily } from './tokenRotation.js'
import { LOGIN_WINDOW_MS, LOGIN_MAX_FAILS, TOKEN_EXPIRY_MS, MAX_STORE_NAME_LEN, OWNER_PIN_DIGITS, PIN_UPGRADE_DAYS } from './constants.js'
import { _hashPin, verifyPinHash, tokenHash, tokenKeys, extractBearerToken, pinProblem, pinUpgradeInfo } from './credentials.js'
export { extractBearerToken } from './credentials.js'   // index.js が読む（入口の import を増やさない）
import { entitlement } from './entitlements.js'
import type { Entitlement } from './entitlements.js'
import type { AuthTokenRow, StaffRow, StoreRow } from './d1Rows.js'
import { getField } from './unknownField.js'

/** 断り（index.js の resultResponse が _status を HTTP のステータスにする） */
export interface AuthDeny {
  _status: number
  code?: string
  error: string
}
type PinUpgrade = ReturnType<typeof pinUpgradeInfo>

function _genToken(): string {
  return Array.from(crypto.getRandomValues(new Uint8Array(24)))
    .map(b => b.toString(16).padStart(2, '0')).join('')
}

// POST /auth/register  body: { storeName?, pin }
// defaultPlan='pro' は分離されたPro Review Workerだけで指定する。
export async function handleRegister(
  db: D1Database, body: { pin?: unknown, storeName?: unknown }, { defaultPlan = 'free' }: { defaultPlan?: string } = {},
): Promise<AuthDeny | ({ shopCode: string, token: string, storeName: string | null } & Entitlement)> {
  // 暗証番号は6桁（スタッフと同じ決まり・D-036。以前は4桁）
  const pin       = String(body.pin ?? '').replace(/\D/g, '')
  const storeName = String(body.storeName ?? '').trim().slice(0, MAX_STORE_NAME_LEN)
  const bad = pinProblem(pin)
  if (bad) return { _status: 400, code: 'invalid_pin', error: bad }

  const code    = await genUniqueShopCode(db)
  const pinHash = await _hashPin(pin)
  const token   = _genToken()
  const now     = _now()
  const expires = new Date(Date.now() + TOKEN_EXPIRY_MS).toISOString()
  const plan    = defaultPlan === 'pro' ? 'pro' : 'free'

  // 店とログインのトークンは1つの batch で（DATA-001。片方だけ残らない）
  await db.batch([
    db.prepare(
      'INSERT INTO stores (shop_code, store_name, pin_hash, plan, created_at, updated_at) VALUES (?, ?, ?, ?, ?, ?)'
    ).bind(code, storeName || null, pinHash, plan, now, now),
    db.prepare(
      'INSERT INTO auth_tokens (token, shop_code, expires_at, created_at) VALUES (?, ?, ?, ?)'
    ).bind(await tokenHash(token), code, expires, now),
  ])

  await _setPinDigits(db, code, pin.length, null)
  return { shopCode: code, token, storeName: storeName || null, ...entitlement({ plan }) }
}

// POST /auth/login  body: { shopCode, pin }
export async function handleLogin(
  db: D1Database, body: { shopCode?: unknown, pin?: unknown },
): Promise<AuthDeny | ({ token: string, shopCode: string, storeName: string | null, pinUpgrade?: PinUpgrade } & Entitlement)> {
  const shopCode = String(body.shopCode ?? '').toUpperCase().trim()
  const pin      = String(body.pin      ?? '').replace(/\D/g, '')

  const store = await db.prepare(
    'SELECT shop_code, store_name, pin_hash, plan, created_at, deleted_at, deletion_pending_at FROM stores WHERE shop_code = ?'
  ).bind(shopCode).first<Pick<StoreRow, 'shop_code' | 'store_name' | 'pin_hash' | 'plan' | 'created_at' | 'deleted_at' | 'deletion_pending_at'>>()

  if (!store)           return { _status: 401, error: '店舗コードが見つかりません' }
  if (store.deleted_at || store.deletion_pending_at) {
    return { _status: 401, error: '店舗コードまたは暗証番号を確認してください' }
  }
  if (!store.pin_hash)  return { _status: 401, error: 'このアカウントは暗証番号が未設定です。新規登録してください。' }

  // 直近の失敗回数が上限を超えていたらブロック（正しいPINでも429）
  // フェイルオープン: login_attempts が読めなくてもログイン自体は止めない
  try {
    const since = new Date(Date.now() - LOGIN_WINDOW_MS).toISOString()
    const fails = await db.prepare(
      'SELECT COUNT(*) AS n FROM login_attempts WHERE shop_code = ? AND attempted_at > ?'
    ).bind(shopCode, since).first<{ n: number }>()
    if ((fails?.n ?? 0) >= LOGIN_MAX_FAILS) {
      return { _status: 429, error: 'ログイン試行が多すぎます。15分ほど待ってから再度お試しください' }
    }
  } catch (e) {
    console.error('[auth] login_attempts check failed (fail-open):', getField(e, 'message') ?? e)
  }

  const { ok, needsRehash } = await verifyPinHash(shopCode, pin, store.pin_hash)
  if (!ok) {
    await db.prepare('INSERT INTO login_attempts (shop_code, attempted_at) VALUES (?, ?)')
      .bind(shopCode, _now()).run().catch((e: unknown) =>
        console.error('[auth] login_attempts insert failed (fail-open):', getField(e, 'message') ?? e))
    return { _status: 401, error: '暗証番号が正しくありません' }
  }

  // 透過移行: 旧 SHA-256 / 低反復のハッシュを現行 PBKDF2 へ更新する（失敗しても続行）
  if (needsRehash) {
    try {
      await db.prepare('UPDATE stores SET pin_hash = ?, updated_at = ? WHERE shop_code = ?')
        .bind(await _hashPin(pin), _now(), shopCode).run()
    } catch (e) {
      console.error('[auth] pin rehash failed (continue):', getField(e, 'message') ?? e)
    }
  }

  // 成功: 失敗履歴をクリア
  await db.prepare('DELETE FROM login_attempts WHERE shop_code = ?').bind(shopCode).run().catch((e: unknown) =>
    console.error('[auth] login_attempts clear failed (fail-open):', getField(e, 'message') ?? e))

  // 単一ホストセッション: 既存トークンを全て無効化してから新トークンを発行する。
  // これにより、同じ店舗を別端末/別ブラウザからログインすると前の端末は失効し、
  // 複数ホストが同一セッションを同時に開始/再開して整合性が壊れるのを防ぐ。
  // スタッフのトークン（staff_id あり・段 2-1）は消さない。オーナーのログインでスタッフが追い出されないように
  await db.prepare('DELETE FROM auth_tokens WHERE shop_code = ? AND staff_id IS NULL').bind(shopCode).run()

  const token   = _genToken()
  const now     = _now()
  const expires = new Date(Date.now() + TOKEN_EXPIRY_MS).toISOString()

  await db.prepare(
    'INSERT INTO auth_tokens (token, shop_code, expires_at, created_at) VALUES (?, ?, ?, ?)'
  ).bind(await tokenHash(token), shopCode, expires, now).run()

  return { token, shopCode, storeName: store.store_name ?? null, ...entitlement(store), ...await _pinUpgradeOnLogin(db, shopCode, pin) }
}

// ── 暗証番号の桁数（D-036・migration 0037）────────────────────────────────────
// 列が無い（migration 前）でもログイン・登録は止めない（読み書きに失敗したら何もしない）
async function _setPinDigits(db: D1Database, code: string, digits: number, due: string | null): Promise<void> {
  try {
    await db.prepare('UPDATE stores SET pin_digits = ?, pin_upgrade_due = ? WHERE shop_code = ?').bind(digits, due, code).run()
  } catch (e) { console.error('[auth] pin_digits update failed (fail-open):', getField(e, 'message') ?? e) }
}
// 4桁でログインしたら、期限が無ければ今から30日で入れる。6桁でログインしたら6桁と覚える
async function _pinUpgradeOnLogin(db: D1Database, code: string, pin: string): Promise<{ pinUpgrade?: PinUpgrade }> {
  try {
    if (pin.length >= OWNER_PIN_DIGITS) {
      await db.prepare('UPDATE stores SET pin_digits = ?, pin_upgrade_due = NULL WHERE shop_code = ? AND (pin_digits IS NULL OR pin_digits <> ?)').bind(pin.length, code, pin.length).run()
      return { pinUpgrade: null }
    }
    const row = await db.prepare('SELECT pin_digits, pin_upgrade_due FROM stores WHERE shop_code = ?').bind(code).first<Pick<StoreRow, 'pin_digits' | 'pin_upgrade_due'>>()
    let due = row?.pin_upgrade_due
    if (!due) {
      due = new Date(Date.now() + PIN_UPGRADE_DAYS * 86400_000).toISOString()
      await db.prepare('UPDATE stores SET pin_digits = ?, pin_upgrade_due = ? WHERE shop_code = ?').bind(pin.length, due, code).run()
    }
    return { pinUpgrade: pinUpgradeInfo({ pin_digits: pin.length, pin_upgrade_due: due }) }
  } catch (e) {
    console.error('[auth] pin upgrade check failed (fail-open):', getField(e, 'message') ?? e)
    return {}
  }
}

/**
 * POST /auth/pin  body: { currentPin, newPin } … オーナーが自分の暗証番号を変える（D-036）。
 * 今の番号を確かめる（間違いはログインと同じ回数制限に数える）。新しい番号は6桁・弱い並びは不可。
 * 他の端末のログインは切らない（オーナーのトークンは1つだけなので、いまの端末がそのまま使える）
 */
export async function handlePinChange(
  db: D1Database, request: Request, body: { currentPin?: unknown, newPin?: unknown } | null | undefined,
): Promise<AuthDeny | { ok: true, pinUpgrade: null }> {
  const token = extractBearerToken(request)
  if (!token) return { _status: 401, error: '認証が必要です' }
  const row = await db.prepare(
    "SELECT shop_code, staff_id FROM auth_tokens WHERE token IN (?, ?) AND expires_at > datetime('now')"
  ).bind(...await tokenKeys(token)).first<Pick<AuthTokenRow, 'shop_code' | 'staff_id'>>()
  if (!row?.shop_code) return { _status: 401, error: '認証が必要です' }
  if (row.staff_id) return { _status: 403, code: 'forbidden', error: 'オーナーの暗証番号を変えられるのはオーナーだけです' }
  const code = row.shop_code
  const currentPin = String(body?.currentPin ?? '').replace(/\D/g, '')
  const newPin     = String(body?.newPin ?? '').replace(/\D/g, '')
  const bad = pinProblem(newPin)
  if (bad) return { _status: 400, code: 'invalid_pin', error: bad }
  if (newPin === currentPin) return { _status: 400, code: 'same_pin', error: '今と同じ暗証番号です' }
  try {
    const since = new Date(Date.now() - LOGIN_WINDOW_MS).toISOString()
    const fails = await db.prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE shop_code = ? AND attempted_at > ?').bind(code, since).first<{ n: number }>()
    if ((fails?.n ?? 0) >= LOGIN_MAX_FAILS) return { _status: 429, error: '間違いが多すぎます。15分ほど待ってから再度お試しください' }
  } catch (e) { console.error('[auth] login_attempts check failed (fail-open):', getField(e, 'message') ?? e) }
  const store = await db.prepare('SELECT pin_hash, deleted_at, deletion_pending_at FROM stores WHERE shop_code = ?').bind(code)
    .first<Pick<StoreRow, 'pin_hash' | 'deleted_at' | 'deletion_pending_at'>>()
  if (!store || store.deleted_at || store.deletion_pending_at) return { _status: 401, error: '認証が必要です' }
  const { ok } = await verifyPinHash(code, currentPin, store.pin_hash)
  if (!ok) {
    await db.prepare('INSERT INTO login_attempts (shop_code, attempted_at) VALUES (?, ?)').bind(code, _now()).run().catch(() => {})
    return { _status: 401, code: 'wrong_pin', error: '今の暗証番号が正しくありません' }
  }
  await db.prepare('UPDATE stores SET pin_hash = ?, updated_at = ? WHERE shop_code = ?').bind(await _hashPin(newPin), _now(), code).run()
  await _setPinDigits(db, code, newPin.length, null)
  return { ok: true, pinUpgrade: null }
}

// POST /auth/logout
export async function handleLogout(db: D1Database, request: Request): Promise<{ ok: true }> {
  const token = extractBearerToken(request)
  // 入れ替えてきた同じ流れのトークンもまとめて消す（SEC-006）
  if (token) await revokeTokenFamily(db, token)
  return { ok: true }
}

// 生トークン文字列を検証して active な shopCode を返す（無効なら null）
// WebSocket の join メッセージなど、ヘッダを使えない経路からも呼べるよう分離する。
export async function verifyAuthToken(db: D1Database, token: unknown): Promise<string | null> {
  if (!token) return null
  const row = await db.prepare(
    "SELECT shop_code, staff_id FROM auth_tokens WHERE token IN (?, ?) AND expires_at > datetime('now')"
  ).bind(...await tokenKeys(token)).first<Pick<AuthTokenRow, 'shop_code' | 'staff_id'>>()
  if (!row?.shop_code) return null
  // スタッフのトークンは、その人が使える状態（承認済み・停止でも削除でもない）のときだけ有効
  if (row.staff_id) {
    const st = await db.prepare('SELECT status FROM staff WHERE id = ? AND shop_code = ?').bind(row.staff_id, row.shop_code).first<Pick<StaffRow, 'status'>>()
    if (st?.status !== 'active') return null
  }
  const store = await db.prepare(
    'SELECT deleted_at, deletion_pending_at FROM stores WHERE shop_code = ?'
  ).bind(row.shop_code).first<Pick<StoreRow, 'deleted_at' | 'deletion_pending_at'>>()
  return store && !store.deleted_at && !store.deletion_pending_at ? row.shop_code : null
}

// Bearer トークンを検証して shopCode を返す（無効なら null）
export async function verifyAuth(db: D1Database, request: Request): Promise<string | null> {
  return verifyAuthToken(db, extractBearerToken(request))
}

// 店舗データAPIのアクセス可否（後方互換ソフト認証）。
// PIN設定済みの店舗は有効なトークン必須。PIN未設定のレガシー店舗は従来通り許可。
export async function verifyStoreAccess(db: D1Database, code: string, request: Request): Promise<boolean> {
  const row = await db.prepare(
    'SELECT pin_hash, deleted_at, deletion_pending_at FROM stores WHERE shop_code = ?'
  ).bind(code).first<Pick<StoreRow, 'pin_hash' | 'deleted_at' | 'deletion_pending_at'>>()
  if (!row || row.deleted_at || row.deletion_pending_at) return false
  if (!row.pin_hash) return true
  const authCode = await verifyAuth(db, request)
  return authCode === code
}
