// ルームへの接続（WebSocket を張る・参加を名乗る・届いたメッセージを処理へ振り分ける・切れたら間を空けてつなぎ直す）。
// REF-001 で useSync.js の _connect と _handleMessage から移した。
// 接続ごとに世代（conn.connectGeneration）を振り、古いソケットの知らせは今の状態に触れない。
import type { ReceivedRoomServerMsg } from '../../../shared/wsMessage.js'
import { sendRoomClientMsg, parseMsg } from '../../../shared/wsMessage.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { WS_BASE as WORKER_URL } from '../utils/api.js'
import { deviceId, deviceName, actorId } from './useDeviceId.js'
import { state, conn, noteRev, markDisconnected, RECONNECT_DELAYS, WS_ERROR_MESSAGES } from './syncState.js'
import { isRoomServerMsg } from './syncInbound.js'
import { loadHostToken, typeQuery } from './syncRoomApi.js'
import { saveSession, startHeartbeat, stopHeartbeat, clearReconnectTimer } from './syncLifecycle.js'
import { onUpdate, onRemove, onOrderUpdate, onOrderRemove, onNote, onRecountFlag, onConflictNotify, onConflictLock, onItemAddRequest, onItemAddResponse } from './syncItemMsgs.js'
import { onJoined } from './syncJoined.js'
import { onParticipants, onDone, onChatMessage, onChatDeleted, onAuditEntry, onConfigUpdate, onSessionStarted, onSessionEnded, onGuestsState, onGuestsClosed, onDissolved, onError, onTyping } from './syncRoomMsgs.js'

// 品目名を持つメッセージ。品目名が文字でないものは受けない（品目の表を文字で引く。ルームは空でなければそのまま中継する）
const _ITEM_MSG_TYPES = new Set<string>(['update', 'remove', 'order_update', 'order_remove', 'note', 'recount_flag', 'typing', 'conflict_notify'])

export function handleMessage(msg: ReceivedRoomServerMsg): void {
  if (state.mode === 'idle') return
  if (_ITEM_MSG_TYPES.has(msg.type) && typeof ('ingredient' in msg ? msg.ingredient : undefined) !== 'string') return
  switch (msg.type) {
    case 'joined':            onJoined(msg); break
    case 'update':            onUpdate(msg); break
    case 'rev':               noteRev(msg.rev); break
    case 'remove':            onRemove(msg); break
    case 'order_update':      onOrderUpdate(msg); break
    case 'order_remove':      onOrderRemove(msg); break
    case 'participants':      onParticipants(msg); break
    case 'done':              onDone(msg); break
    case 'message':           onChatMessage(msg); break
    case 'message_deleted':   onChatDeleted(msg); break
    case 'audit_entry':       onAuditEntry(msg); break
    case 'config_update':     onConfigUpdate(msg); break
    case 'note':              onNote(msg); break
    case 'recount_flag':      onRecountFlag(msg); break
    case 'session_started':   onSessionStarted(msg); break
    case 'session_ended':     onSessionEnded(msg); break
    case 'guests_state':      onGuestsState(msg); break
    case 'guests_closed':     onGuestsClosed(); break
    case 'dissolved':         onDissolved(); break
    case 'error':             onError(msg); break
    case 'typing':            onTyping(msg); break
    case 'conflict_notify':   onConflictNotify(msg); break
    case 'conflict_lock':     onConflictLock(msg); break
    case 'item_add_request':  onItemAddRequest(msg); break
    case 'item_add_response': onItemAddResponse(msg); break
    case 'pong':              break
  }
}

export function connect(code: string): Promise<void> {
  const connection = ++conn.connectGeneration   // 新しい接続。解散通知の遅延処理を失効させる
  if (!WORKER_URL) {
    state.error = 'サーバーURLが未設定です（.env の VITE_SYNC_WORKER_URL を確認）'
    state.mode  = 'idle'
    return Promise.reject(new Error('no worker url'))
  }

  // 既存WSが残っていたら先に閉じる（古いoncloseが_ws=nullにしてループを起こすのを防ぐ）
  // ハンドラを外してから閉じる: 意図的なクローズが onclose を発火させ、
  // conn.ws===null を素通りして再接続タイマーを無限にスケジュールする増殖ループを防ぐ。
  clearReconnectTimer()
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

  return new Promise<void>((resolve, reject) => {
    let settled = false
    const isHostMode = state.mode === 'hosting'
    let hostFallbackTimer: ReturnType<typeof setTimeout> | null = null
    const clearHostFallback = () => {
      if (hostFallbackTimer) { clearTimeout(hostFallbackTimer); hostFallbackTimer = null }
    }

    const ws    = new WebSocket(`${WORKER_URL}/room/${code}/ws${typeQuery(state.roomType)}`)
    conn.connectingWs = ws
    const forgetConnecting = () => {
      if (conn.connectingWs === ws) conn.connectingWs = null
    }
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true
        clearHostFallback()
        ws.close()
        reject(new Error('接続タイムアウト（10秒）'))
      }
    }, 10000)

    ws.onopen = () => {
      clearTimeout(timer)
      // closeとopenが同じevent loopで競合しても、退出済み・置換済みのsocketを
      // 現役へ昇格させない。CONNECTING socketを閉じた後の遅延onopen対策。
      if (connection !== conn.connectGeneration || conn.connectingWs !== ws || state.mode === 'idle') {
        if (!settled) { settled = true; reject(new Error('接続が切り替わりました')) }
        try { ws.close(1000, 'stale connection') } catch { /* 閉じた接続には送れない。続ける */ }
        return
      }
      forgetConnecting()
      conn.ws             = ws
      conn.reconnectCount = 0
      state.isConnected = true
      state.error       = null
      saveSession()

      sendRoomClientMsg(ws, {
        type:       'join',
        deviceId,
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
        startHeartbeat()
        hostFallbackTimer = setTimeout(() => {
          if (!settled) { settled = true; resolve() }
        }, 3000)
      }
      // ゲスト: 'joined' または 'error' メッセージを待つ
    }

    ws.onmessage = (e: MessageEvent) => {
      if (connection !== conn.connectGeneration || conn.ws !== ws || state.mode === 'idle') return
      try {
        // 知っている種類だけ（syncInbound.ts。知らないものは今も何もしない）。文字でない中身は読めない
        const data = typeof e.data === 'string' ? parseMsg(e.data) : undefined
        if (!isRoomServerMsg(data)) return
        if (!settled) {
          if (data.type === 'joined') {
            settled = true
            clearHostFallback()
            if (!isHostMode) startHeartbeat()
            handleMessage(data)
            resolve()
            return
          } else if (data.type === 'error') {
            settled = true
            clearHostFallback()
            const errMsg = (typeof data.code === 'string' ? WS_ERROR_MESSAGES[data.code] : undefined) ?? 'エラーが発生しました'
            state.error    = errMsg
            state.mode     = 'idle'
            state.roomCode = null
            reject(new Error(errMsg))
            return
          }
        }
        handleMessage(data)
      } catch { /* 片付けの1つが失敗しても残りを進める */ }
    }

    ws.onerror = () => {
      const isCurrent = connection === conn.connectGeneration
        && (conn.connectingWs === ws || conn.ws === ws)
      if (!isCurrent) return  // 旧WSのエラーは無視
      clearTimeout(timer)
      clearHostFallback()
      if (!settled && !state.isConnected) {
        settled = true
        // 自動再接続サイクル中（conn.disconnectedAt > 0）は mode を idle にしない。
        // onclose が続けて発火して次の再接続タイマーをスケジュールできるよう mode を維持する。
        if (conn.disconnectedAt === 0) {
          state.error = 'サーバーへの接続に失敗しました'
          state.mode  = 'idle'
          state.roomCode = null
        }
        reject(new Error('WebSocket error'))
      }
    }

    ws.onclose = () => {
      const isCurrent = connection === conn.connectGeneration
        && (conn.connectingWs === ws || conn.ws === ws)
      // 自分が現役の接続試行でない場合は、旧Promiseだけを決着させて
      // 現在のroom/state/reconnect timerへは触れない。
      if (!isCurrent) {
        clearTimeout(timer)
        clearHostFallback()
        if (!settled) { settled = true; reject(new Error('接続が切り替わりました')) }
        return
      }
      forgetConnecting()
      if (conn.ws === ws) conn.ws = null
      stopHeartbeat()
      state.isConnected = false

      if (!settled) {
        settled = true
        clearHostFallback()
        reject(new Error('接続が切れました'))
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
          if (state.mode !== 'idle') connect(code).catch(() => {})
        }, delay)
      } else {
        state.error = '再接続に失敗しました。ネットワーク環境を確認してください。'
      }
    }
  })
}
