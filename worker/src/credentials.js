// 認証の部品（暗証番号のハッシュと照合・トークンの保存形・Bearer の取り出し・暗証番号の決まり）。
// authHandler・staffHandler・tokenRotation・accountDeletion が使う。ここは他の handler を読まない（循環を作らない → ARCH-04）
import { PBKDF2_ITERATIONS, OWNER_PIN_DIGITS } from './constants.js'
import { bytesEqual, safeEqualText } from './safeCompare.js'

// ── PIN ハッシュ（PBKDF2・ランダムsalt）─────────────────────────────────────────
// 新形式: "pbkdf2$<iterations>$<saltB64>$<hashB64>"。
// 旧形式（SHA-256(shopCode:pin) の64桁hex）はログイン成功時に透過的に再ハッシュする。
function _b64(bytes)  { return btoa(String.fromCharCode(...new Uint8Array(bytes))) }
function _unb64(s)    { return Uint8Array.from(atob(s), c => c.charCodeAt(0)) }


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
    return { ok: bytesEqual(derived, _unb64(hashB64)), needsRehash: iterations < PBKDF2_ITERATIONS }
  }
  const legacy = await _legacySha256(shopCode, pin)
  return { ok: await safeEqualText(legacy, storedHash), needsRehash: true }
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

export function extractBearerToken(request) {
  const auth = request.headers.get('Authorization') ?? ''
  return auth.startsWith('Bearer ') ? auth.slice(7).trim() : ''
}

/** 6桁の暗証番号として使えるか。同じ数字の並び・連番などは使わせない */
export function pinProblem(pin) {
  if (!/^\d{6}$/.test(pin)) return '暗証番号は6桁の数字で入れてください'
  if (/^(\d)\1{5}$/.test(pin)) return '同じ数字だけの暗証番号は使えません'
  const asc = '01234567890', desc = '09876543210'
  if (asc.includes(pin) || desc.includes(pin)) return '連続した数字の暗証番号は使えません'
  if (/^(\d\d\d)\1$/.test(pin) || /^(\d\d)\1\1$/.test(pin)) return '同じ並びのくり返しは使えません'
  return ''
}

/** { due, overdue } … 6桁に変える期限。6桁なら null */
export function pinUpgradeInfo(row, now = Date.now()) {
  const digits = row?.pin_digits ?? 4   // 列より前の店は4桁
  if (digits >= OWNER_PIN_DIGITS) return null
  const due = row?.pin_upgrade_due || null
  return { due, overdue: !!due && Date.parse(due) <= now }
}
