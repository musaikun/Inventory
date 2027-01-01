// ルームへの接続（WebSocket を張る・参加を名乗る・届いたメッセージを処理へ振り分ける・切れたら間を空けてつなぎ直す）。
// REF-001 で useSync.js の _connect と _handleMessage から移した。
// 接続ごとに世代（conn.connectGeneration）を振り、古いソケットの知らせは今の状態に触れない。
import type { ReceivedRoomServerMsg } from '../../../shared/wsMessage.js'
import { sendRoomClientMsg, parseMsg } from '../../../shared/wsMessage.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { TAB_ID } from '../utils/tabId.js'
import { WS_BASE as WORKER_URL } from '../utils/api.js'
import { deviceId, deviceName, actorId } from './useDeviceId.js'
import { state, conn, markDisconnected, RECONNECT_DELAYS, WS_ERROR_MESSAGES } from './syncState.js'
import { noteRev, ackChange, heard, outboxOffline } from './syncOutbox.js'
import { isRoomServerMsg } from './syncInbound.js'
import { loadHostToken, typeQuery } from './syncRoomApi.js'
import { saveSession, startHeartbeat, stopHeartbeat, clearReconnectTimer } from './syncLifecycle.js'
import { onUpdate, onRemove, onOrderUpdate, onOrderRemove, onNote, onRecountFlag, onConflictNotify, onConflictLock, onItemAddRequest, onItemAddResponse } from './syncItemMsgs.js'
import { onJoined } from './syncJoined.js'
import { onParticipants, onDone, onChatMessage, onChatDeleted, onAuditEntry, onConfigUpdate, onSessionStarted, onSessionEnded, onGuestsState, onGuestsClosed, onDissolved, onError, onTyping } from './syncRoomMsgs.js'

// 品目名を持つメッセージ。品目名が文字でないものは受けない（品目の表を文字で引く。ルームは空でなければそのまま中継する）
const _ITEM_MSG_TYPES = new Set<string>(['update', 'remove', 'order_update', 'order_remove', 'note', 'recount_flag', 'typing', 'conflict_notify'])

/** 品目のメッセージ（処理したら true） */
function _itemMsg(msg: ReceivedRoomServerMsg): boolean {
  switch (msg.type) {
    case 'update':            onUpdate(msg); return true
    case 'remove':            onRemove(msg); return true
    case 'order_update':      onOrderUpdate(msg); return true
    case 'order_remove':      onOrderRemove(msg); return true
    case 'note':              onNote(msg); return true
    case 'recount_flag':      onRecountFlag(msg); return true
    case 'typing':            onTyping(msg); return true
    case 'conflict_notify':   onConflictNotify(msg); return true
    case 'conflict_lock':     onConflictLock(msg); return true
    case 'item_add_request':  onItemAddRequest(msg); return true
    case 'item_add_response': onItemAddResponse(msg); return true
    default:                  return false
  }
}

/** ルームのメッセージ（参加・参加者・チャット・セッション・解散など） */
function _roomMsg(msg: ReceivedRoomServerMsg): void {
  switch (msg.type) {
    case 'joined':            onJoined(msg); break
    case 'rev':               noteRev(msg.rev); ackChange(msg.id); break
    case 'participants':      onParticipants(msg); break
    case 'done':              onDone(msg); break
    case 'message':           onChatMessage(msg); break
    case 'message_deleted':   onChatDeleted(msg); break
    case 'audit_entry':       onAuditEntry(msg); break
    case 'config_update':     onConfigUpdate(msg); break
    case 'session_started':   onSessionStarted(msg); break
    case 'session_ended':     onSessionEnded(msg); break
    case 'guests_state':      onGuestsState(msg); break
    case 'guests_closed':     onGuestsClosed(); break
    case 'dissolved':         onDissolved(); break
    case 'error':             onError(msg); break
    case 'pong':              break
  }
}

export function handleMessage(msg: ReceivedRoomServerMsg): void {
  if (state.mode === 'idle') return
  if (_ITEM_MSG_TYPES.has(msg.type) && typeof ('ingredient' in msg ? msg.ingredient : undefined) !== 'string') return
  if (!_itemMsg(msg)) _roomMsg(msg)
}

/** 1回の接続の試み（接続の世代・ソケット・決着したか・待ちの時計） */
interface Attempt {
  connection: number; code: string; ws: WebSocket; isHostMode: boolean
  settled: boolean; timer?: ReturnType<typeof setTimeout>; hostFallback: ReturnType<typeof setTimeout> | null
  resolve: () => void; reject: (e: Error) => void
}

function _clearHostFallback(at: Attempt): void {
  if (at.hostFallback) { clearTimeout(at.hostFallback); at.hostFallback = null }
}
function _forgetConnecting(at: Attempt): void {
  if (conn.connectingWs === at.ws) conn.connectingWs = null
}
/** この試みがまだ今の接続か（試み中か、つながった接続か） */
const _isCurrent = (at: Attempt): boolean => at.connection === conn.connectGeneration && (conn.connectingWs === at.ws || conn.ws === at.ws)

/**
 * 既存WSが残っていたら先に閉じる（古いoncloseが_ws=nullにしてループを起こすのを防ぐ）
 * ハンドラを外してから閉じる: 意図的なクローズが onclose を発火させ、
 * conn.ws===null を素通りして再接続タイマーを無限にスケジュールする増殖ループを防ぐ。
 */
function _closeStale(): void {
  // 前の接続試行がまだopenしていなくても失効させる。各handlerは接続世代を
  // 確認するため、close後に旧Promiseがrejectしても現在のstateを変更しない。
  if (conn.connectingWs) {
    const stale = conn.connectingWs
    conn.connectingWs = null
    try { stale.close(1000, 'reconnect') } catch { /* 閉じた接続には送れない。続ける */ }
  }
  if (conn.ws) {
    const stale = conn.ws
    conn.ws = null
    stale.onopen = stale.onmessage = stale.onerror = stale.onclose = null
    try { stale.close(1000, 'reconnect') } catch { /* 閉じた接続には送れない。続ける */ }
  }
}

function _onOpen(at: Attempt): void {
  const { ws, isHostMode } = at
  clearTimeout(at.timer)
  // closeとopenが同じevent loopで競合しても、退出済み・置換済みのsocketを
  // 現役へ昇格させない。CONNECTING socketを閉じた後の遅延onopen対策。
  if (at.connection !== conn.connectGeneration || conn.connectingWs !== ws || state.mode === 'idle') {
    if (!at.settled) { at.settled = true; at.reject(new Error('接続が切り替わりました')) }
    try { ws.close(1000, 'stale connection') } catch { /* 閉じた接続には送れない。続ける */ }
    return
  }
  _forgetConnecting(at)
  outboxOffline()
  heard()
  conn.ws             = ws
  conn.reconnectCount = 0
  state.isConnected = true
  state.error       = null
  saveSession()

  sendRoomClientMsg(ws, {
    type:       'join',
    deviceId,
    tabId:      TAB_ID,   // 同じ端末の別のタブの接続を、ルームが切らないように
    deviceName: deviceName.value || '名前未設定',
    actorId:    actorId(),   // 同じ人の別の端末（オーナーのスマホと PC）を名前の重なりで断らないため
    role:       isHostMode ? 'host' : 'guest',
    // authToken = D1認証トークン。PIN設定店舗のホスト権限（再）発行時に
    // DO 側で照合し、店舗コードを知るだけの第三者による乗っ取りを防ぐ。
    ...(isHostMode
      ? { hostToken: loadHostToken(state.roomType), authToken: localStorage.getItem(STORAGE_KEYS.authToken) || '' }
      : { joinSessionId: typeof conn.joinSessionId === 'string' ? conn.joinSessionId : '' }),
  })

  if (isHostMode) {
    // 新規接続は session_start が一括同期。オフライン切断からの再接続時は
    // 'joined' 受信時に mergeOnReconnect（syncJoined.ts）が品目ごとに解決・再送する（レース排除）。
    startHeartbeat(() => _revive(at))
    at.hostFallback = setTimeout(() => {
      if (!at.settled) { at.settled = true; at.resolve() }
    }, 3000)
  }
  // ゲスト: 'joined' または 'error' メッセージを待つ
}

/** まだ決着していない試みへの最初の返事（参加できた・断られた）。決着させたら true */
function _firstReply(at: Attempt, data: ReceivedRoomServerMsg): boolean {
  if (data.type === 'joined') {
    at.settled = true
    _clearHostFallback(at)
    if (!at.isHostMode) startHeartbeat(() => _revive(at))
    handleMessage(data)
    at.resolve()
    return true
  }
  if (data.type === 'error') {
    at.settled = true
    _clearHostFallback(at)
    const errMsg = (typeof data.code === 'string' ? WS_ERROR_MESSAGES[data.code] : undefined) ?? 'エラーが発生しました'
    state.error    = errMsg
    state.mode     = 'idle'
    state.roomCode = null
    at.reject(new Error(errMsg))
    return true
  }
  return false
}

function _onMessage(at: Attempt, e: MessageEvent): void {
  if (at.connection !== conn.connectGeneration || conn.ws !== at.ws || state.mode === 'idle') return
  heard()
  try {
    // 知っている種類だけ（syncInbound.ts。知らないものは今も何もしない）。文字でない中身は読めない
    const data = typeof e.data === 'string' ? parseMsg(e.data) : undefined
    if (!isRoomServerMsg(data)) return
    if (!at.settled && _firstReply(at, data)) return
    handleMessage(data)
  } catch { /* 片付けの1つが失敗しても残りを進める */ }
}

function _onError(at: Attempt): void {
  if (!_isCurrent(at)) return  // 旧WSのエラーは無視
  clearTimeout(at.timer)
  _clearHostFallback(at)
  if (!at.settled && !state.isConnected) {
    at.settled = true
    // 自動再接続サイクル中（conn.disconnectedAt > 0）は mode を idle にしない。
    // onclose が続けて発火して次の再接続タイマーをスケジュールできるよう mode を維持する。
    if (conn.disconnectedAt === 0) {
      state.error = 'サーバーへの接続に失敗しました'
      state.mode  = 'idle'
      state.roomCode = null
    }
    at.reject(new Error('WebSocket error'))
  }
}

function _onClose(at: Attempt): void {
  // 自分が現役の接続試行でない場合は、旧Promiseだけを決着させて
  // 現在のroom/state/reconnect timerへは触れない。
  if (!_isCurrent(at)) {
    clearTimeout(at.timer)
    _clearHostFallback(at)
    if (!at.settled) { at.settled = true; at.reject(new Error('接続が切り替わりました')) }
    return
  }
  _forgetConnecting(at)
  if (conn.ws === at.ws) conn.ws = null
  stopHeartbeat()
  outboxOffline()
  state.isConnected = false

  if (!at.settled) {
    at.settled = true
    _clearHostFallback(at)
    at.reject(new Error('接続が切れました'))
  }

  if (state.mode === 'idle') return

  // 再接続予定: 切断時刻を記録してマージ判定に使う。
  // **最初に切れた時刻を、つながり直すまで保つ**（joined で 0 に戻る）。再接続の失敗のたびに「今」へ
  // 上書きすると、それより前にオフラインで入れた数が「手元で変えていない」と判定され、サーバーの古い値で
  // 上書きされて黙って消えていた（2026-11-25 E2E reconnect.spec.js で発見）。
  markDisconnected()

  if (conn.reconnectCount < RECONNECT_DELAYS.length) {
    const delay = RECONNECT_DELAYS[conn.reconnectCount++]
    conn.reconnectTimer = setTimeout(() => {
      if (state.mode !== 'idle') connect(at.code).catch(() => {})
    }, delay)
  } else {
    state.error = '再接続に失敗しました。ネットワーク環境を確認してください。'
  }
}

/** 送っても何も返らない（電波だけ切れて、端末はつながっているつもり）。待たずにつなぎ直す */
function _revive(at: Attempt): void {
  if (state.mode === 'idle' || !_isCurrent(at)) return
  stopHeartbeat()
  outboxOffline()
  markDisconnected()
  state.isConnected   = false
  conn.reconnectCount = 0
  connect(at.code).catch(() => {})
}

export function connect(code: string): Promise<void> {
  const connection = ++conn.connectGeneration   // 新しい接続。解散通知の遅延処理を失効させる
  if (!WORKER_URL) {
    state.error = 'サーバーURLが未設定です（.env の VITE_SYNC_WORKER_URL を確認）'
    state.mode  = 'idle'
    return Promise.reject(new Error('no worker url'))
  }
  clearReconnectTimer()
  _closeStale()

  return new Promise<void>((resolve, reject) => {
    const isHostMode = state.mode === 'hosting'
    const ws    = new WebSocket(`${WORKER_URL}/room/${code}/ws${typeQuery(state.roomType)}`)
    conn.connectingWs = ws
    const at: Attempt = { connection, code, ws, isHostMode, settled: false, hostFallback: null, resolve, reject }
    at.timer = setTimeout(() => {
      if (!at.settled) {
        at.settled = true
        _clearHostFallback(at)
        ws.close()
        reject(new Error('接続タイムアウト（10秒）'))
      }
    }, 10000)
    ws.onopen = () => _onOpen(at)
    ws.onmessage = (e: MessageEvent) => _onMessage(at, e)
    ws.onerror = () => _onError(at)
    ws.onclose = () => _onClose(at)
  })
}
