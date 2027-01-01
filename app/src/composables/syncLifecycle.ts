// 同期の接続の片付け（REF-001 で useSync.js から移した）。
// 保存したセッション・生存確認・再接続のタイマーと、ルームを離れたときに端末の同期の状態を空に戻す処理。
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { state, conn } from './syncState.js'
import { auditLog } from './syncAudit.js'
import { sendIfOpen, pendingItemRequests, conflictTick } from './syncSend.js'
import { outboxTick, outboxOffline, RETRY_MS } from './syncOutbox.js'
import { clearPresence } from './syncPresence.js'
import { clearConflicts } from './syncConflicts.js'

/** ページを読み直してもルームへ戻れるように、今のルームを端末に残す */
export function saveSession(): void {
  if (!state.roomCode || state.mode === 'idle') return
  // ゲストは招待の鍵を残す。state.sessionId は参加の返事が来るまで空で、鍵なしでは戻れない（SYNC-006）
  const sessionId = state.mode === 'joining' ? conn.joinSessionId : state.sessionId
  try { localStorage.setItem(STORAGE_KEYS.syncSession, JSON.stringify({ roomCode: state.roomCode, roomType: state.roomType, mode: state.mode, sessionId })) } catch { /* 端末に保存できない・読めないときは諦める */ }
}

export function clearSession(): void {
  try { localStorage.removeItem(STORAGE_KEYS.syncSession) } catch { /* 端末に保存できない・読めないときは諦める */ }
}

/** 生存確認と、返事の無い変更・答えの無い競合の送り直し。revive = 接続が死んでいたときのつなぎ直し */
export function startHeartbeat(revive: () => void): void {
  stopHeartbeat()
  conn.heartbeatTimer = setInterval(() => sendIfOpen({ type: 'ping' }), 25000)
  conn.outboxTimer = setInterval(() => { if (outboxTick()) revive(); else conflictTick() }, RETRY_MS)
}

export function stopHeartbeat(): void {
  if (conn.heartbeatTimer) { clearInterval(conn.heartbeatTimer); conn.heartbeatTimer = null }
  if (conn.outboxTimer) { clearInterval(conn.outboxTimer); conn.outboxTimer = null }
}

export function clearReconnectTimer(): void {
  if (conn.reconnectTimer) { clearTimeout(conn.reconnectTimer); conn.reconnectTimer = null }
}

/** ルームを離れた。タイマーを止め、状態・参加者・変更履歴・申請・競合を空に戻す */
export function resetClientState(): void {
  clearReconnectTimer()
  stopHeartbeat()
  outboxOffline()
  clearSession()
  conn.disconnectedAt       = 0
  conn.discAt = 0; conn.discRev = null; conn.lastRev = 0
  state.mode            = 'idle'
  state.roomCode        = null
  state.roomType        = 'stock'
  state.isConnected     = false
  state.error           = null
  state.sessionId       = null
  state.actorId         = null
  state.isSessionActive = false
  state.guestsClosed    = false
  clearPresence()
  auditLog.splice(0, auditLog.length)
  pendingItemRequests.splice(0, pendingItemRequests.length)
  clearConflicts()
  conn.joinSessionId = null
  conn.freshGuest = false
  conn.expectedSessionId = null
}

// アカウント削除・切替時の強制切断。再接続timerと旧店舗の同期データを残さない。
// 通常の退室通知やguest callbackは不要なため、leaveRoomとは分ける。
export function resetAccountData(): void {
  state.mode = 'idle'
  state.roomCode = null
  if (conn.connectingWs) {
    const pending = conn.connectingWs
    try { pending.close(1000, 'Account reset') } catch { /* 閉じた接続には送れない。続ける */ }
    if (conn.connectingWs === pending) conn.connectingWs = null
  }
  if (conn.ws) {
    try { conn.ws.close(1000, 'Account reset') } catch { /* 閉じた接続には送れない。続ける */ }
    conn.ws = null
  }
  resetClientState()
}
