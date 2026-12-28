// ルームのまとめ役の鍵（ホストトークン）と、ルームの REST（解散・状態・完了後の結果）（REF-001 で useSync から移した）。
// どの種類のルームか（type）は呼ぶ側が決める（useSync は今のルームの種類を渡す）。
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { HTTP_BASE } from '../utils/api.js'
import { shopCode } from './useStore.js'

// ── ホストトークン管理（店舗コード×種類ごとに保持）────────────────────────────
export function hostTokenKey(type: unknown): string | null {
  if (!shopCode.value) return null
  const suffix = type === 'order' ? ':order' : ''
  return `${STORAGE_KEYS.hostTokenPrefix}${shopCode.value}${suffix}`
}
export function loadHostToken(type: unknown): string {
  const key = hostTokenKey(type)
  return key ? (localStorage.getItem(key) ?? '') : ''
}
export function saveHostToken(token: unknown, type: unknown): void {
  const key = hostTokenKey(type)
  if (key && token) try { localStorage.setItem(key, String(token)) } catch { /* 端末に保存できない・読めないときは諦める */ }
}
export function clearHostTokenOf(type: unknown): void {
  const key = hostTokenKey(type)
  if (key) try { localStorage.removeItem(key) } catch { /* 端末に保存できない・読めないときは諦める */ }
}

/**
 * 指定 key が指定 token のままなら消す（await をまたぐ解散用）。
 * key も token も**待機前に捕まえた値**を渡すこと。
 */
function _clearHostTokenIf(key: string | null, token: string): boolean {
  if (!key || !token) return false
  try {
    if (localStorage.getItem(key) !== token) return false
    localStorage.removeItem(key)
    return true
  } catch { return false }
}

// 種類ごとにDOを分けるためのURLクエリ（棚卸は無し・発注は ?type=order）
export function typeQuery(type: unknown): string {
  return type === 'order' ? '?type=order' : ''
}

// 接続有無に関わらず、保存済みホストトークンで残存ルームを解散する（退室済みルームの掃除）
export async function dissolveRoomRemote(type: string = 'stock'): Promise<void> {
  const code  = shopCode.value
  const token = loadHostToken(type)
  // 削除対象の key も**待機前に**確定させる。`clearHostToken()` は現在の shopCode から
  // key を作り直すため、fetch を待つ間に店舗が変わると別店舗の token を消してしまう。
  const key   = hostTokenKey(type)
  if (code && token && HTTP_BASE) {
    try {
      await fetch(`${HTTP_BASE}/room/${code}/dissolve${typeQuery(type)}`, {
        method:  'POST',
        headers: { 'Content-Type': 'application/json' },
        body:    JSON.stringify({ hostToken: token }),
      })
    } catch { /* 通信できなくても手元は解散する */ }
  }
  // 捕まえた key が、捕まえた token のままの場合だけ消す。
  // 同じ店舗でも新しいルームを作っていれば token は差し替わっているので消さない。
  _clearHostTokenIf(key, token)
}

// ルームの現在状態を取得（退室中ホストがゲストのライブ品目数を一覧表示するため）
// sessionId を渡すと、未ログインの端末でもそのIDが今のセッションと一致するときだけ status.sessionId が返る。
// 返事はサーバーの JSON をそのまま返す（読む側で確かめる）
export async function fetchRoomStatus(code: string | null | undefined, type: string = 'stock', sessionId: string | null = null): Promise<unknown> {
  if (!code || !HTTP_BASE) return null
  try {
    // ログインしている端末は鍵を付ける（recent と sessionId はログインしている店の端末にだけ返る）
    let token: string | null = null
    try { token = localStorage.getItem(STORAGE_KEYS.authToken) } catch { /* 端末に保存できない・読めないときは諦める */ }
    const params = new URLSearchParams()
    if (type === 'order') params.set('type', 'order')
    if (sessionId) params.set('s', sessionId)
    const qs = params.toString()
    const r = await fetch(`${HTTP_BASE}/room/${code}/status${qs ? `?${qs}` : ''}`, token ? { headers: { Authorization: `Bearer ${token}` } } : undefined)
    if (!r.ok) return null
    const body: unknown = await r.json()
    return body
  } catch { return null }
}

// 完了後ゲスト閲覧: 金額抜きの結果スナップショットを取得（閲覧期間外・未完了なら null）
export async function fetchRoomResult(code: string | null | undefined, sessionId: string | null | undefined): Promise<unknown> {
  if (!code || !sessionId || !HTTP_BASE) return null
  try {
    const r = await fetch(`${HTTP_BASE}/room/${code}/result?s=${encodeURIComponent(sessionId)}`)
    if (!r.ok) return null
    const body: unknown = await r.json().catch(() => null)
    return typeof body === 'object' && body !== null && 'result' in body ? (body.result ?? null) : null
  } catch { return null }
}
