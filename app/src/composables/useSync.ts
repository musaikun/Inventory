import { computed, watch } from 'vue'
import { state, conn, markDisconnected } from './syncState.js'
import { deviceId, deviceName } from './useDeviceId.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { shopCode } from './useStore.js'
import { sendRoomClientMsg } from '../../../shared/wsMessage.js'
import { loadHostToken, clearHostTokenOf, dissolveRoomRemote, fetchRoomStatus, fetchRoomResult } from './syncRoomApi.js'
import { auditLog, MAX_AUDIT_ENTRIES, addLocalAuditEntry, clearAuditLog, mergeAuditLog } from './syncAudit.js'
import { CONFLICT_WINDOW_MS, classifyIncomingUpdate, resolveOfflineItem } from './syncMerge.js'
import { hooks } from './syncHooks.js'
import { sendIfOpen } from './syncSend.js'
import { participants, messages, unreadCount } from './syncPresence.js'
import { isRecord } from './configShape.js'
import { connect } from './syncConnect.js'
import { clearSession, clearReconnectTimer, resetClientState } from './syncLifecycle.js'

// 移した先から今までどおり出す（REF-001）
export { dissolveRoomRemote, fetchRoomStatus, fetchRoomResult, MAX_AUDIT_ENTRIES, addLocalAuditEntry, clearAuditLog, mergeAuditLog }
export { CONFLICT_WINDOW_MS, classifyIncomingUpdate, resolveOfflineItem }
export { lockedIngredients } from './syncConflicts.js'
export { typingMap, markMessagesRead } from './syncPresence.js'
export { resetAccountData } from './syncLifecycle.js'
export { myRecordId } from './syncState.js'
export {
  pendingItemRequests, broadcastConfig, broadcastUpdate, broadcastRemove, broadcastOrderUpdate, broadcastOrderRemove, broadcastRecountFlag, broadcastNote, broadcastDone, broadcastUndone, broadcastSessionStart, setGuestsClosed, broadcastSessionEnd, broadcastMessage, broadcastMessageDelete, broadcastTyping, broadcastConflictNotify, broadcastItemAddRequest, broadcastItemAddResponse, dismissItemAddRequest, dismissConflict,
} from './syncSend.js'
export {
  setInventoryCallbacks, setItemAddRequestCallback, setItemAddResponseCallback, setRecountFlagCallback, registerInventoryGetter, registerRecountFlagsGetter, registerNotesGetter, setNoteCallbacks, registerConfigGetter, setConfigCallback, setResetConfigCallback, setDoneCallback, setMessageCallback, setDissolvedCallback, setConflictCallback, setConflictQueueCallback, setConflictNotifyCallback, setNameTakenCallback, setParticipantJoinCallback, setParticipantLeaveCallback, setGuestLeaveCallback, setRemoteUpdateCallback, setClearInventoryCallback, setSessionEndedCallback, setNewSessionStartedCallback, setOrderCallbacks, setOrdersSnapshotCallback, registerOrdersGetter, setAuditEntryCallback,
} from './syncHooks.js'

// 接続の片付け（保存したセッション・タイマー・離れたときの片付け）は composables/syncLifecycle.ts（REF-001）

// ── ホストトークン管理とルームの REST は composables/syncRoomApi.ts（REF-001）。種類を省くと今のルームの種類
const _rt = (type: unknown): unknown => (type === undefined ? state.roomType : type)
function _loadHostToken(type?: unknown): string { return loadHostToken(_rt(type)) }
export function clearHostToken(type?: unknown): void { clearHostTokenOf(_rt(type)) }

/**
 * 接続世代。**新しい接続を張るたび**に進む（解散・退出では進まない）。
 *
 * 呼び出し側（App）が「解散通知の遅延処理を実行してよいか」を判断するために使う。
 * App の session lifecycle 世代だけでは、**同じ pendingSession のまま新しいルームを
 * 作る**場合を検出できない（`SyncModal` は `begin()` を呼ばないので世代が変わらない）。
 * 旧ルームのタイマーが、新ルームで使用中のセッション・在庫を消せてしまう。
 */
export interface SyncConnectionToken { gen: number }
export function captureSyncConnection(): SyncConnectionToken { return { gen: conn.connectGeneration } }
export function isSyncConnectionStale(token: unknown): boolean {
  return !isRecord(token) || token.gen !== conn.connectGeneration
}
export function hasHostToken(type?: unknown): boolean {
  return !!_loadHostToken(type)
}


// 参加者・チャット・入力中は composables/syncPresence.ts（REF-001）

// ── deviceName 変更を即時反映 ─────────────────────────────────────────────────
conn.prevDeviceName = deviceName.value

watch(deviceName, (newName, oldName) => {
  if (conn.skipRename) { conn.skipRename = false; return }
  conn.prevDeviceName = oldName ?? ''
  const name = newName || '名前未設定'
  const me = participants[deviceId]
  if (me) me.name = name
  sendIfOpen({ type: 'rename', deviceName: name })
})

// ── コールバック（登録の口は composables/syncHooks.ts・REF-001） ──────────────────────
export function setExpectedSessionId(id: unknown): void { conn.expectedSessionId   = id }

// ── 送信 API は composables/syncSend.ts（REF-001） ─────────────────────────────

// ── 接続とメッセージの振り分けは composables/syncConnect.ts（REF-001） ─────────────────

// ── 画面ON時の自動再接続 ──────────────────────────────────────────────────────
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return
    if (state.mode === 'idle' || !state.roomCode) return
    if (conn.ws?.readyState === WebSocket.OPEN) return
    clearReconnectTimer()
    conn.reconnectCount = 0
    markDisconnected()  // 再接続扱いにして onerror で idle 落ちしないよう
    connect(state.roomCode).catch(() => {})
  })
}

// ── ページ再読み込み後のセッション復元 ───────────────────────────────────────

/** 保存したセッション（localStorage。saveSession が書く）。読めなければ null */
function _savedSession(): Record<string, unknown> | null {
  const saved: unknown = JSON.parse(localStorage.getItem(STORAGE_KEYS.syncSession) ?? 'null')
  return isRecord(saved) ? saved : null
}

/** 保存されているゲストセッション情報を返す（自動復元はしない） */
export function getSavedGuestSession(): Record<string, unknown> | null {
  try {
    const saved = _savedSession()
    return (saved?.mode === 'joining' && saved?.roomCode) ? saved : null
  } catch { return null }
}

/** 保存済みセッション情報を破棄する（再参加スキップ時など） */
export function discardSavedSession(): void {
  clearSession()
}

/**
 * 再読み込みしたゲストを、同じルームへ戻す。圏外なら外さず、つながるまで間を空けて試し続ける。
 * 断られたとき（終わった・受付を止めた）だけ state.mode が idle に戻る
 */
export function resumeGuest(saved: Record<string, unknown>): Promise<void> {
  state.error     = null
  state.roomCode  = String(saved['roomCode'])
  state.roomType  = saved['roomType'] === 'order' ? 'order' : 'stock'
  state.mode      = 'joining'
  conn.joinSessionId = saved['sessionId'] ?? null
  conn.freshGuest    = true
  conn.disconnectedAt = 0
  markDisconnected(false)
  return connect(state.roomCode)
}

export function restoreSession(): void {
  if (state.mode !== 'idle') return
  try {
    const saved = _savedSession()
    if (!saved?.roomCode || !saved?.mode) return
    // ゲストセッションは自動復元しない（getSavedGuestSession で確認・再参加を促す）
    if (saved.mode === 'joining') return
    // 戻せるのはホストのセッションだけ（saveSession は hosting か joining だけを書く）。ルームのコードは文字
    if (saved.mode !== 'hosting' || typeof saved.roomCode !== 'string') return
    state.roomCode  = saved.roomCode
    state.roomType  = saved.roomType === 'order' ? 'order' : 'stock'
    state.mode      = saved.mode
    markDisconnected(false)  // 再接続扱い: onerror で即 idle にせず onclose の再接続チェーンに委ねる
    connect(saved.roomCode).catch(() => {})
  } catch { /* 保存した部屋を読めなければ戻さない */ }
}

// ── useSync composable ────────────────────────────────────────────────────────
/** 状態と、使う他の composable */
function _syncSetup() {
  const isActive = computed(() => state.mode !== 'idle')
  const isHost   = computed(() => state.mode === 'hosting')
  const isGuest  = computed(() => state.mode === 'joining')

  const participantList = computed(() =>
    Object.entries(participants).map(([id, info]) => ({
      id,
      name: info.name || '名前未設定',
      actorId: info.actorId || id,
      isMe: id === deviceId,
      isDone: !!info.isDone,
      isHost: info.isMe ? state.mode === 'hosting' : !!info.isHost,
    }))
  )
  return {
    isActive, isHost, isGuest, participantList,
  }
}

async function createRoom(type = 'stock'): Promise<string> {
  state.error     = null
  conn.disconnectedAt = 0  // ユーザー操作による新規接続: 再接続サイクルをリセット
  const code  = shopCode.value
  if (!code) throw new Error('店舗コードが未登録です。先に店舗を登録してください。')
  // 既に同じ種類のルームにホストとして接続済みなら再接続しない
  if (state.mode === 'hosting' && state.roomCode === code && state.roomType === type && state.isConnected) return code
  state.roomType = type
  state.roomCode = code
  state.mode     = 'hosting'
  const connecting = connect(code)
  const connection = conn.connectGeneration
  try {
    await connecting
  } catch (e) {
    // 別の接続試行に置換された旧Promiseは、現在のroom stateを巻き戻さない。
    if (connection === conn.connectGeneration) {
      state.mode     = 'idle'
      state.roomCode = null
    }
    throw e
  }
  return code
}

async function joinRoom(code: string, joinSessionId: unknown = null, type: unknown = 'stock'): Promise<string> {
  state.error     = null
  conn.disconnectedAt = 0  // ユーザー操作による新規接続: 再接続サイクルをリセット
  const normalized = code.trim().toUpperCase().replace(/[^A-Z0-9]/g, '')
  if (normalized.length < 4 || normalized.length > 8) {
    state.error = '正しいコード形式ではありません（4〜8文字）'
    throw new Error('invalid code')
  }
  // 自分の店舗コードが入力された場合はホストとして再接続する
  const isOwnCode = !!(shopCode.value && normalized === shopCode.value.toUpperCase())
  // ゲスト参加時は招待リンクのセッションIDを鍵として保持（再接続時も使う）
  if (!isOwnCode) conn.joinSessionId = joinSessionId || null
  state.roomType = type === 'order' ? 'order' : 'stock'
  state.roomCode = normalized
  state.mode     = isOwnCode ? 'hosting' : 'joining'
  const connecting = connect(normalized)
  const connection = conn.connectGeneration
  try {
    await connecting
  } catch (e) {
    if (connection === conn.connectGeneration) {
      state.mode     = 'idle'
      state.roomCode = null
    }
    throw e
  }
  return normalized
}

function leaveRoom(): void {
  const wasGuest = state.mode === 'joining'
  // mode を先に idle にして handleMessage（syncConnect.ts）が以後のメッセージを無視するようにする
  state.mode     = 'idle'
  state.roomCode = null
  // onopen前のsocketも閉じる。これを残すと、leaveRoom完了後に旧ルームへ
  // joinしてhost/guest接続だけが復活する。
  if (conn.connectingWs) {
    const pending = conn.connectingWs
    try { pending.close(1000, 'User left') } catch { /* 閉じた接続には送れない。続ける */ }
    if (conn.connectingWs === pending) conn.connectingWs = null
  }
  if (conn.ws?.readyState === WebSocket.OPEN) {
    try { sendRoomClientMsg(conn.ws, { type: 'leave' }) } catch { /* 閉じた接続には送れない。続ける */ }
  }
  if (conn.ws) { try { conn.ws.close(1000, 'User left') } catch { /* 閉じた接続には送れない。続ける */ } ; conn.ws = null }
  resetClientState()
  if (wasGuest) hooks.onGuestLeave?.()
}

/**
 * ルームを解散する（ホスト）。
 *
 * **150ms 待つ間に接続先が変わりうる。** `clearHostToken()` / `leaveRoom()` は
 * グローバルな `conn.ws` / `state` / `shopCode` に対して働くため、待機中に別ルーム・
 * 別店舗へつなぎ替えられていると
 *   - 新しいアカウントの host token を消す
 *   - 新しい WebSocket を close する
 *   - 新しいルーム状態を idle へ戻し、ゲストの leave callback を実行する
 * が起きる。呼び出し側（App）の世代確認は await の後なので間に合わない。
 * 待機前の socket・店舗・ルーム・種別を捕まえ、待機後に一致を確かめる。
 */
async function dissolveRoom(): Promise<{ ok: boolean, reason?: string }> {
  const socket     = conn.ws
  const code       = shopCode.value
  const room       = state.roomCode
  const type       = state.roomType
  const connection = conn.connectGeneration

  if (socket?.readyState === WebSocket.OPEN) {
    try { sendRoomClientMsg(socket, { type: 'dissolve' }) } catch { /* 閉じた接続には送れない。続ける */ }
    await new Promise<void>(r => setTimeout(r, 150))
    // **「socket が変わった」だけでは中止しない。**
    // Worker（RoomDO の dissolve）はホスト自身へ dissolved を送らず、直後に socket を
    // 閉じる。正常な解散でも onclose が `conn.ws = null` にするため、`conn.ws !== socket` を
    // 中止条件にすると hosting 状態・host token・再接続タイマーが残り、
    // 解散したはずのルームを作り直してしまう。
    //
    // 中止するのは「**新しい接続が始まった**」場合。`conn.ws` への代入は onopen 後なので、
    // 同じ shop/room/type へ張り直した socket が CONNECTING の間は `conn.ws` が null のまま。
    // socket の比較だけでは検出できないため、接続世代も見る（見落とすと token を消して
    // leaveRoom した後に、接続中の socket が onopen して接続が復活する）。
    const switched = conn.connectGeneration !== connection
      || (conn.ws && conn.ws !== socket)
      || shopCode.value !== code || state.roomCode !== room || state.roomType !== type
    if (switched) {
      console.warn('[sync] dissolveRoom: connection changed while waiting; leaving the new one intact')
      return { ok: false, reason: 'connection_changed' }
    }
  }
  clearHostToken(type)
  leaveRoom()
  return { ok: true }
}

function getShareUrl(): string {
  if (!shopCode.value) return ''
  const base = window.location.origin + window.location.pathname.replace(/\/$/, '')
  const sid  = state.sessionId
  const t    = state.roomType === 'order' ? '&type=order' : ''
  // セッションIDを鍵として付与（そのルーム限りのURL）。未開始時は store のみ。
  return sid
    ? `${base}?store=${shopCode.value}&s=${encodeURIComponent(String(sid))}${t}`
    : `${base}?store=${shopCode.value}${t}`
}

export function useSync() {
  const ax = _syncSetup()
  return {
    state, participants, participantList: ax.participantList, messages, auditLog, unreadCount, isActive: ax.isActive, isHost: ax.isHost,
    isGuest: ax.isGuest, createRoom, joinRoom, leaveRoom, dissolveRoom, getShareUrl,
  }
}
