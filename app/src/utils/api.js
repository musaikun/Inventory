import { STORAGE_KEYS } from './storageKeys.js'
import { noteServerTime } from './clock.js'

// VITE_SYNC_WORKER_URL の正規化（HTTP用・WebSocket用）を一元管理
const RAW = (import.meta.env.VITE_SYNC_WORKER_URL ?? '').replace(/\/$/, '')

export const HTTP_BASE = RAW.replace(/^wss:\/\//, 'https://').replace(/^ws:\/\//, 'http://')
export const WS_BASE   = RAW.replace(/^https:\/\//, 'wss://').replace(/^http:\/\//, 'ws://')

// 別端末ログインなどでトークンが失効したときに呼ばれるハンドラ（App.vue が登録）
let _onAuthInvalidated = null
let _invalidatedNotified = false
export function setAuthInvalidatedHandler(fn) { _onAuthInvalidated = fn }

// エラーの報告（errorReport.js が api.js を読むので、循環しないよう後から登録する）
let _report = null
export function setApiErrorReporter(fn) { _report = fn }

// トークンの入れ替え（SEC-006）。サーバーが新しいトークンを返したら保存して知らせる（useAuth が聞く）
export const TOKEN_ROTATED_EVENT = 'pantops:token-rotated'
export function adoptRotatedToken(sentToken, next) {
  if (!sentToken || !next || next === sentToken) return false
  // 送った後にログアウト・別アカウントへ切り替わっていたら受け取らない
  if (localStorage.getItem(STORAGE_KEYS.authToken) !== sentToken) return false
  localStorage.setItem(STORAGE_KEYS.authToken, next)
  try { window.dispatchEvent(new CustomEvent(TOKEN_ROTATED_EVENT, { detail: next })) } catch (_) {}
  return true
}

export function apiFetch(path, options = {}) {
  if (!HTTP_BASE) return Promise.reject(new Error('WORKER_URL未設定'))
  // FormData（画像）は境界つきの Content-Type をブラウザに付けさせる
  const isForm = typeof FormData !== 'undefined' && options.body instanceof FormData
  const headers = { ...(isForm ? {} : { 'Content-Type': 'application/json' }), ...(options.headers ?? {}) }
  const token = localStorage.getItem(STORAGE_KEYS.authToken)
  if (token) { headers['Authorization'] = `Bearer ${token}`; headers['X-Token-Rotate'] = '1' }
  const sent = Date.now()
  return fetch(`${HTTP_BASE}${path}`, { ...options, headers }).then(async r => {
    noteServerTime(r.headers?.get?.('X-Server-Time'), sent, Date.now())   // 時計のずれ（CLOCK-001）
    if (token) adoptRotatedToken(token, r.headers?.get?.('X-Auth-Token'))
    const body = await r.json().catch(() => ({}))
    if (r.ok) { _invalidatedNotified = false; return body }
    // サーバーの不具合（5xx）は報告する（OBS-001。店舗コードは伏せる）
    if (r.status >= 500) _report?.('api', { message: `HTTP ${r.status} ${options.method ?? 'GET'} ${path.replace(/\/store\/[^/]+/, '/store/:code').split('?')[0]}` })
    // 認証付きリクエストが 401 → 別端末ログイン等でトークン失効（/auth/* は対象外）
    if (r.status === 401 && token && !path.startsWith('/auth/') && !_invalidatedNotified) {
      _invalidatedNotified = true
      _onAuthInvalidated?.()
    }
    const err = new Error(body.error || `HTTP ${r.status}`)
    err.status = r.status
    err.code   = body.code   // サーバーの機械可読コード（例: confirmation_mismatch / deletion_in_progress）
    err.body   = body        // retryable など追加フィールドを参照する呼び出し向け
    throw err
  })
}
