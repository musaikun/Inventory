// ── 認証（店舗アカウント登録・ログイン・トークン検証）────────────────────────

import { _now, genUniqueShopCode } from './workerUtils.js'
import { revokeTokenFamily } from './tokenRotation.js'
import { LOGIN_WINDOW_MS, LOGIN_MAX_FAILS, TOKEN_EXPIRY_MS, MAX_STORE_NAME_LEN, PBKDF2_ITERATIONS, OWNER_PIN_DIGITS, PIN_UPGRADE_DAYS } from './constants.js'
import { pinProblem } from './staffHandler.js'
import { entitlement } from './entitlements.js'

// ── PIN ハッシュ（PBKDF2・ランダムsalt）─────────────────────────────────────────
// 新形式: "pbkdf2$<iterations>$<saltB64>$<hashB64>"。
// 旧形式（SHA-256(shopCode:pin) の64桁hex）はログイン成功時に透過的に再ハッシュする。
function _b64(bytes)  { return btoa(String.fromCharCode(...new Uint8Array(bytes))) }
function _unb64(s)    { return Uint8Array.from(atob(s), c => c.charCodeAt(0)) }

function _ctEqual(a, b) {
  if (a.length !== b.length) return false
  let diff = 0
  for (let i = 0; i < a.length; i++) diff |= a[i] ^ b[i]
  return diff === 0
}

async function _deriveBits(pin, salt, iterations) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(pin), 'PBKDF2', false, ['deriveBits'])
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', salt, iterations, hash: 'SHA-256' }, key, 256)
  return new Uint8Array(bits)
}

// 新形式ハッシュを生成する（登録・透過移行で使用）
export async function _hashPin(pin) {
  const salt = crypto.getRandomValues(new Uint8Array(16))
  const hash = await _deriveBits(pin, salt, PBKDF2_ITERATIONS)
  return `pbkdf2$${PBKDF2_ITERATIONS}$${_b64(salt)}$${_b64(hash)}`
}

// 旧 SHA-256 ハッシュ（後方互換の検証専用）
async function _legacySha256(shopCode, pin) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`${shopCode}:${pin}`))
  return Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('')
}

// PIN 照合。{ ok, needsRehash } を返す。
// needsRehash = 旧形式、または反復回数が現行値より低い（＝より強い形式へ更新すべき）。
export async function verifyPinHash(shopCode, pin, storedHash) {
  if (typeof storedHash === 'string' && storedHash.startsWith('pbkdf2$')) {
    const [, iterStr, saltB64, hashB64] = storedHash.split('$')
    const iterations = parseInt(iterStr, 10) || PBKDF2_ITERATIONS
    let derived
    try { derived = await _deriveBits(pin, _unb64(saltB64), iterations) }
    catch { return { ok: false, needsRehash: false } }
    return { ok: _ctEqual(derived, _unb64(hashB64)), needsRehash: iterations < PBKDF2_ITERATIONS }
  }
  const legacy = await _legacySha256(shopCode, pin)
  return { ok: legacy === storedHash, needsRehash: true }
}

// ── トークンの保存形 ────────────────────────────────────────────────────────────
// D1 にはトークンのハッシュだけを置く（"h1:" + SHA-256 の16進）。DB の中身が漏れても、
// そのまま Bearer に使える値は出ない。トークンは 24 バイトの乱数なので、遅いハッシュは要らない。
// この変更より前に生のまま保存したトークン（30日で失効）も引けるよう、照合は2つの鍵で行う。
export async function tokenHash(token) {
  const buf = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(String(token)))
  return 'h1:' + Array.from(new Uint8Array(buf)).map(b => b.toString(16).padStart(2, '0')).join('')
}
/**
 * `WHERE token IN (?, ?)` に渡す鍵（ハッシュ・旧形式の生）。
 * 送られてきた値が保存形（"h1:..."）なら旧形式としては引かない。引くと、漏れた DB の
 * ハッシュ値をそのまま Bearer に使えてしまう。発行するトークンは16進だけなので "h1:" で始まらない。
 */
export async function tokenKeys(token) {
  const t = String(token)
  const hash = await tokenHash(t)
  return [hash, t.startsWith('h1:') ? hash : t]
}

function _genToken() {
  return Array.from(crypto.getRandomValues(new Uint8Array(24)))
    .map(b => b.toString(16).padStart(2, '0')).join('')
}

export function extractBearerToken(request) {
  const auth = request.headers.get('Authorization') ?? ''
  return auth.startsWith('Bearer ') ? auth.slice(7).trim() : ''
}

// POST /auth/register  body: { storeName?, pin }
// defaultPlan='pro' は分離されたPro Review Workerだけで指定する。
export async function handleRegister(db, body, { defaultPlan = 'free' } = {}) {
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
export async function handleLogin(db, body) {
  const shopCode = String(body.shopCode ?? '').toUpperCase().trim()
  const pin      = String(body.pin      ?? '').replace(/\D/g, '')

  const store = await db.prepare(
    'SELECT shop_code, store_name, pin_hash, plan, created_at, deleted_at, deletion_pending_at FROM stores WHERE shop_code = ?'
  ).bind(shopCode).first()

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
    ).bind(shopCode, since).first()
    if ((fails?.n ?? 0) >= LOGIN_MAX_FAILS) {
      return { _status: 429, error: 'ログイン試行が多すぎます。15分ほど待ってから再度お試しください' }
    }
  } catch (e) {
    console.error('[auth] login_attempts check failed (fail-open):', e?.message ?? e)
  }

  const { ok, needsRehash } = await verifyPinHash(shopCode, pin, store.pin_hash)
  if (!ok) {
    await db.prepare('INSERT INTO login_attempts (shop_code, attempted_at) VALUES (?, ?)')
      .bind(shopCode, _now()).run().catch(e =>
        console.error('[auth] login_attempts insert failed (fail-open):', e?.message ?? e))
    return { _status: 401, error: '暗証番号が正しくありません' }
  }

  // 透過移行: 旧 SHA-256 / 低反復のハッシュを現行 PBKDF2 へ更新する（失敗しても続行）
  if (needsRehash) {
    try {
      await db.prepare('UPDATE stores SET pin_hash = ?, updated_at = ? WHERE shop_code = ?')
        .bind(await _hashPin(pin), _now(), shopCode).run()
    } catch (e) {
      console.error('[auth] pin rehash failed (continue):', e?.message ?? e)
    }
  }

  // 成功: 失敗履歴をクリア
  await db.prepare('DELETE FROM login_attempts WHERE shop_code = ?').bind(shopCode).run().catch(e =>
    console.error('[auth] login_attempts clear failed (fail-open):', e?.message ?? e))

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
async function _setPinDigits(db, code, digits, due) {
  try {
    await db.prepare('UPDATE stores SET pin_digits = ?, pin_upgrade_due = ? WHERE shop_code = ?').bind(digits, due, code).run()
  } catch (e) { console.error('[auth] pin_digits update failed (fail-open):', e?.message ?? e) }
}
/** { due, overdue } … 6桁に変える期限。6桁なら null */
export function pinUpgradeInfo(row, now = Date.now()) {
  const digits = row?.pin_digits ?? 4   // 列より前の店は4桁
  if (digits >= OWNER_PIN_DIGITS) return null
  const due = row?.pin_upgrade_due || null
  return { due, overdue: !!due && Date.parse(due) <= now }
}
// 4桁でログインしたら、期限が無ければ今から30日で入れる。6桁でログインしたら6桁と覚える
async function _pinUpgradeOnLogin(db, code, pin) {
  try {
    if (pin.length >= OWNER_PIN_DIGITS) {
      await db.prepare('UPDATE stores SET pin_digits = ?, pin_upgrade_due = NULL WHERE shop_code = ? AND (pin_digits IS NULL OR pin_digits <> ?)').bind(pin.length, code, pin.length).run()
      return { pinUpgrade: null }
    }
    const row = await db.prepare('SELECT pin_digits, pin_upgrade_due FROM stores WHERE shop_code = ?').bind(code).first()
    let due = row?.pin_upgrade_due
    if (!due) {
      due = new Date(Date.now() + PIN_UPGRADE_DAYS * 86400_000).toISOString()
      await db.prepare('UPDATE stores SET pin_digits = ?, pin_upgrade_due = ? WHERE shop_code = ?').bind(pin.length, due, code).run()
    }
    return { pinUpgrade: pinUpgradeInfo({ pin_digits: pin.length, pin_upgrade_due: due }) }
  } catch (e) {
    console.error('[auth] pin upgrade check failed (fail-open):', e?.message ?? e)
    return {}
  }
}

/**
 * POST /auth/pin  body: { currentPin, newPin } … オーナーが自分の暗証番号を変える（D-036）。
 * 今の番号を確かめる（間違いはログインと同じ回数制限に数える）。新しい番号は6桁・弱い並びは不可。
 * 他の端末のログインは切らない（オーナーのトークンは1つだけなので、いまの端末がそのまま使える）
 */
export async function handlePinChange(db, request, body) {
  const token = extractBearerToken(request)
  if (!token) return { _status: 401, error: '認証が必要です' }
  const row = await db.prepare(
    "SELECT shop_code, staff_id FROM auth_tokens WHERE token IN (?, ?) AND expires_at > datetime('now')"
  ).bind(...await tokenKeys(token)).first()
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
    const fails = await db.prepare('SELECT COUNT(*) AS n FROM login_attempts WHERE shop_code = ? AND attempted_at > ?').bind(code, since).first()
    if ((fails?.n ?? 0) >= LOGIN_MAX_FAILS) return { _status: 429, error: '間違いが多すぎます。15分ほど待ってから再度お試しください' }
  } catch (e) { console.error('[auth] login_attempts check failed (fail-open):', e?.message ?? e) }
  const store = await db.prepare('SELECT pin_hash, deleted_at, deletion_pending_at FROM stores WHERE shop_code = ?').bind(code).first()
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
export async function handleLogout(db, request) {
  const token = extractBearerToken(request)
  // 入れ替えてきた同じ流れのトークンもまとめて消す（SEC-006）
  if (token) await revokeTokenFamily(db, token)
  return { ok: true }
}

// 生トークン文字列を検証して active な shopCode を返す（無効なら null）
// WebSocket の join メッセージなど、ヘッダを使えない経路からも呼べるよう分離する。
export async function verifyAuthToken(db, token) {
  if (!token) return null
  const row = await db.prepare(
    "SELECT shop_code, staff_id FROM auth_tokens WHERE token IN (?, ?) AND expires_at > datetime('now')"
  ).bind(...await tokenKeys(token)).first()
  if (!row?.shop_code) return null
  // スタッフのトークンは、その人が使える状態（承認済み・停止でも削除でもない）のときだけ有効
  if (row.staff_id) {
    const st = await db.prepare('SELECT status FROM staff WHERE id = ? AND shop_code = ?').bind(row.staff_id, row.shop_code).first()
    if (st?.status !== 'active') return null
  }
  const store = await db.prepare(
    'SELECT deleted_at, deletion_pending_at FROM stores WHERE shop_code = ?'
  ).bind(row.shop_code).first()
  return store && !store.deleted_at && !store.deletion_pending_at ? row.shop_code : null
}

// Bearer トークンを検証して shopCode を返す（無効なら null）
export async function verifyAuth(db, request) {
  return verifyAuthToken(db, extractBearerToken(request))
}

// 店舗データAPIのアクセス可否（後方互換ソフト認証）。
// PIN設定済みの店舗は有効なトークン必須。PIN未設定のレガシー店舗は従来通り許可。
export async function verifyStoreAccess(db, code, request) {
  const row = await db.prepare(
    'SELECT pin_hash, deleted_at, deletion_pending_at FROM stores WHERE shop_code = ?'
  ).bind(code).first()
  if (!row || row.deleted_at || row.deletion_pending_at) return false
  if (!row.pin_hash) return true
  const authCode = await verifyAuth(db, request)
  return authCode === code
}
