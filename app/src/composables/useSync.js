import { reactive, computed, watch } from 'vue'
import { state, conn, noteRev, markDisconnected, RECONNECT_DELAYS, WS_ERROR_MESSAGES } from './syncState.js'
import { deviceId, deviceName, actorId } from './useDeviceId.js'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { WS_BASE as WORKER_URL } from '../utils/api.js'
import { shopCode } from './useStore.js'
import { sendRoomClientMsg, parseMsg } from '../../../shared/wsMessage.js'
import { isRoomServerMsg } from './syncInbound.js'
import { loadHostToken, saveHostToken, clearHostTokenOf, typeQuery, dissolveRoomRemote, fetchRoomStatus, fetchRoomResult } from './syncRoomApi.js'
import { auditLog, MAX_AUDIT_ENTRIES, capAuditLog, addLocalAuditEntry, clearAuditLog, mergeAuditLog } from './syncAudit.js'
import { CONFLICT_WINDOW_MS, classifyIncomingUpdate, resolveOfflineItem } from './syncMerge.js'
import { hooks } from './syncHooks.js'
import { participants, messages, unreadCount, typingMap, setTyping, clearTyping, addSysMsg, updateParticipants, clearPresence } from './syncPresence.js'
import { lockedIngredients, conflictCount, putConflict, addConflictIfAbsent, dropConflict, publishConflicts, lockConflicts, clearConflicts } from './syncConflicts.js'

// 移した先から今までどおり出す（REF-001）
export { dissolveRoomRemote, fetchRoomStatus, fetchRoomResult, MAX_AUDIT_ENTRIES, addLocalAuditEntry, clearAuditLog, mergeAuditLog }
export { CONFLICT_WINDOW_MS, classifyIncomingUpdate, resolveOfflineItem }
export { lockedIngredients } from './syncConflicts.js'
export { typingMap, markMessagesRead } from './syncPresence.js'
export {
  setInventoryCallbacks, setItemAddRequestCallback, setItemAddResponseCallback, setRecountFlagCallback, registerInventoryGetter, registerRecountFlagsGetter, registerNotesGetter, setNoteCallbacks, registerConfigGetter, setConfigCallback, setResetConfigCallback, setDoneCallback, setMessageCallback, setDissolvedCallback, setConflictCallback, setConflictQueueCallback, setConflictNotifyCallback, setNameTakenCallback, setParticipantJoinCallback, setParticipantLeaveCallback, setGuestLeaveCallback, setRemoteUpdateCallback, setClearInventoryCallback, setSessionEndedCallback, setNewSessionStartedCallback, setOrderCallbacks, setOrdersSnapshotCallback, registerOrdersGetter, setAuditEntryCallback,
} from './syncHooks.js'

function _saveSession() {
  if (!state.roomCode || state.mode === 'idle') return
  try { localStorage.setItem(STORAGE_KEYS.syncSession, JSON.stringify({ roomCode: state.roomCode, roomType: state.roomType, mode: state.mode, sessionId: state.sessionId })) } catch (_) {}
}

function _clearSession() {
  try { localStorage.removeItem(STORAGE_KEYS.syncSession) } catch (_) {}
}

// ── ホストトークン管理とルームの REST は composables/syncRoomApi.ts（REF-001）。種類を省くと今のルームの種類
const _rt = type => (type === undefined ? state.roomType : type)
function _loadHostToken(type) { return loadHostToken(_rt(type)) }
function _saveHostToken(token, type) { saveHostToken(token, _rt(type)) }
export function clearHostToken(type) { clearHostTokenOf(_rt(type)) }
function _typeQuery(type) { return typeQuery(_rt(type)) }

/**
 * 接続世代。**新しい接続を張るたび**に進む（解散・退出では進まない）。
 *
 * 呼び出し側（App）が「解散通知の遅延処理を実行してよいか」を判断するために使う。
 * App の session lifecycle 世代だけでは、**同じ pendingSession のまま新しいルームを
 * 作る**場合を検出できない（`SyncModal` は `begin()` を呼ばないので世代が変わらない）。
 * 旧ルームのタイマーが、新ルームで使用中のセッション・在庫を消せてしまう。
 */
export function captureSyncConnection() { return { gen: conn.connectGeneration } }
export function isSyncConnectionStale(token) {
  return !token || token.gen !== conn.connectGeneration
}
export function hasHostToken(type) {
  return !!_loadHostToken(type)
}

/** 自分の変更履歴に付く ID（ルーム参加中は DO が返した ID、それ以外は actorId()） */
export function myRecordId() { return state.actorId || actorId() }

// 参加者・チャット・入力中は composables/syncPresence.ts（REF-001）
export const pendingItemRequests  = reactive([])  // ホスト側: ゲストからの品目追加申請キュー
// ホスト側: ゲストからの**非表示**申請キュー。追加申請と別に持つ（承認したときの動作が逆で、
// 1つのキューに混ぜると承認ボタンがどちらの意味か画面から読めなくなる）。

// ── deviceName 変更を即時反映 ─────────────────────────────────────────────────
conn.prevDeviceName = deviceName.value

watch(deviceName, (newName, oldName) => {
  if (conn.skipRename) { conn.skipRename = false; return }
  conn.prevDeviceName = oldName ?? ''
  const name = newName || '名前未設定'
  if (participants[deviceId]) {
    participants[deviceId].name = name
  }
  _sendIfOpen({ type: 'rename', deviceName: name })
})

// ── コールバック（登録の口は composables/syncHooks.ts・REF-001） ──────────────────────
export function setExpectedSessionId(id)         { conn.expectedSessionId   = id }

// ── 送信 API ──────────────────────────────────────────────────────────────────
export function broadcastConfig(cfg) {
  _sendIfOpen({ type: 'config', ...cfg })
}

// 開いていれば送る。閉じていれば何もしない（送る形は shared/wsMessage.ts の RoomClientMsg）
function _sendIfOpen(msg) {
  if (conn.ws?.readyState === WebSocket.OPEN) sendRoomClientMsg(conn.ws, msg)
}

export function broadcastUpdate(ingredient, qty, unit, enteredBy = '', isAdd = false) {
  _sendIfOpen({ type: 'update', ingredient, qty, unit: unit ?? '', enteredBy, isAdd })
}

export function broadcastRemove(ingredient) {
  _sendIfOpen({ type: 'remove', ingredient })
}

// 発注数の同期（発注ルーム専用・在庫とは別チャネル）。
export function broadcastOrderUpdate(ingredient, orderQty, unit = '', lot = 1, enteredBy = '') {
  _sendIfOpen({ type: 'order_update', ingredient, orderQty, unit: unit ?? '', lot: lot ?? 1, enteredBy })
}

export function broadcastOrderRemove(ingredient) {
  _sendIfOpen({ type: 'order_remove', ingredient })
}


export function broadcastRecountFlag(ingredient, on) {
  _sendIfOpen({ type: 'recount_flag', ingredient, on: !!on })
}

export function broadcastNote(ingredient, text) {
  _sendIfOpen({ type: 'note', ingredient, text: text ?? '' })
}

export function broadcastDone(isFinal = false) {
  _sendIfOpen({ type: 'done', isFinal })
}

export function broadcastUndone() {
  _sendIfOpen({ type: 'undone' })
}

export function broadcastSessionStart(sessionId) {
  if (conn.ws?.readyState !== WebSocket.OPEN) return
  state.sessionId       = sessionId
  state.isSessionActive = true
  // 現在のローカル在庫＋品目リストをまとめて送り、DO側で原子的に保存させる
  // → ゲストはどのタイミングで参加しても完全なスナップショット（在庫＋品目）を受け取れる
  const inv    = hooks.getInventory?.() ?? {}
  const cfg    = hooks.getConfig?.() ?? null
  const flags  = hooks.getRecountFlags?.() ?? {}
  const orders = hooks.getOrders?.() ?? {}
  const notes  = hooks.getNotes?.() ?? {}
  sendRoomClientMsg(conn.ws, { type: 'session_start', sessionId, inventory: inv, config: cfg, recountFlags: flags, orders, notes })
}

/** ゲストの受付を止める（true）／再開する（false）。ホストだけが送れる（DO も確かめる） */
export function setGuestsClosed(closed) {
  if (conn.ws?.readyState !== WebSocket.OPEN) return false
  sendRoomClientMsg(conn.ws, { type: 'guests_closed', closed: !!closed })
  return true
}

export function broadcastSessionEnd(status = 'completed') {
  _sendIfOpen({ type: 'session_end', status })
}

export function broadcastMessage(text, replyTo = null) {
  _sendIfOpen({ type: 'message', text, replyTo })
}

// メッセージの送信取り消し（自分のメッセージのみ・サーバー側で所有者検証）
export function broadcastMessageDelete(id) {
  _sendIfOpen({ type: 'message_delete', id })
}

export function broadcastTyping(ingredient, active) {
  _sendIfOpen({ type: 'typing', ingredient, active })
}

export function broadcastConflictNotify(ingredient, fromName, guestQty, guestUnit, hostQty, hostUnit) {
  _sendIfOpen({ type: 'conflict_notify', ingredient, fromName, guestQty, guestUnit, hostQty, hostUnit })
}

export function broadcastItemAddRequest(name, unit, code, requestId) {
  _sendIfOpen({ type: 'item_add_request', name, unit: unit ?? '', code: code ?? '', requestId })
}

export function broadcastItemAddResponse(requestId, approved, name) {
  _sendIfOpen({ type: 'item_add_response', requestId, approved, name })
}

export function dismissItemAddRequest(requestId) {
  const idx = pendingItemRequests.findIndex(r => r.requestId === requestId)
  if (idx !== -1) pendingItemRequests.splice(idx, 1)
}

// 競合の待ち行列は composables/syncConflicts.ts（REF-001）
function _syncConflictLock() { lockConflicts(ingredients => _sendIfOpen({ type: 'conflict_lock', ingredients })) }

// 解決済み競合をキューから除去
export function dismissConflict(ingredient) {
  dropConflict(ingredient)
  publishConflicts()
  _syncConflictLock()
}

// 再接続時のオフライン分岐マージ（ホスト・ゲスト共通）。品目ごとに updatedAt で解決し、
// 「自分だけ変更」は再送信、「相手だけ変更」はサーバー値を適用、
// 「両方が変更して値が違う」は競合として扱う。
//   ホスト: 自分の競合キューへ積み、UI（sum/mine/theirs）で確定する。
//   ゲスト: 解決権はホスト側にあるため、自分の値をロックしてホストへ競合を通知する
//           （ライブ競合と同じ経路。ホストが確定 → update をブロードキャスト → 反映）。
function _mergeOnReconnect(serverInv, disc, discRev = null) {
  const localInv = { ...(hooks.getInventory?.() ?? {}) }
  const names = new Set([...Object.keys(localInv), ...Object.keys(serverInv)])
  const isHost = state.mode === 'hosting'
  let hostConflicts = 0
  for (const name of names) {
    const local  = localInv[name]
    const server = serverInv[name]
    switch (resolveOfflineItem(local, server, disc, discRev)) {
      case 'conflict':
        if (isHost) {
          putConflict({ ingredient: name, remoteQty: server.qty, remoteUnit: server.unit ?? '', remoteBy: server.enteredBy ?? '', local })
          hostConflicts++
          hooks.onConflictNotify?.(name, server.enteredBy ?? '')
        } else {
          lockedIngredients.add(name)
          // fromName は**この端末（ゲスト自身）**の名前。ホストは「相手: fromName が入れた guestQty」と出す。
          // 以前は server.enteredBy（相手側の値を入れた人）を送り、ホストのカードが「オーナー: 4」と取り違えていた（2026-11-27）
          broadcastConflictNotify(name, local.enteredBy || deviceName.value || '', local.qty, local.unit ?? '', server.qty, server.unit ?? '')
        }
        break
      case 'local':
        broadcastUpdate(name, local.qty, local.unit ?? '', local.enteredBy ?? '')
        break
      case 'server':
        hooks.onItemUpdate?.(name, server.qty, server.unit ?? '', server.enteredBy ?? '', server.updatedAt)
        break
    }
  }
  if (hostConflicts > 0) {
    publishConflicts()
    _syncConflictLock()
  }
}

// ── 内部ヘルパー ──────────────────────────────────────────────────────────────
function _startHeartbeat() {
  _stopHeartbeat()
  conn.heartbeatTimer = setInterval(() => _sendIfOpen({ type: 'ping' }), 25000)
}

function _stopHeartbeat() {
  if (conn.heartbeatTimer) { clearInterval(conn.heartbeatTimer); conn.heartbeatTimer = null }
}

function _clearReconnectTimer() {
  if (conn.reconnectTimer) { clearTimeout(conn.reconnectTimer); conn.reconnectTimer = null }
}

function _updateParticipants(list, notify = false) {
  updateParticipants(list, notify, () => { if (state.mode === 'hosting' && conflictCount() > 0) _syncConflictLock() })
}

function _resetClientState() {
  _clearReconnectTimer()
  _stopHeartbeat()
  _clearSession()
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
  conn.expectedSessionId = null
}

// アカウント削除・切替時の強制切断。再接続timerと旧店舗の同期データを残さない。
// 通常の退室通知やguest callbackは不要なため、leaveRoomとは分ける。
export function resetAccountData() {
  state.mode = 'idle'
  state.roomCode = null
  if (conn.connectingWs) {
    const pending = conn.connectingWs
    try { pending.close(1000, 'Account reset') } catch (_) {}
    if (conn.connectingWs === pending) conn.connectingWs = null
  }
  if (conn.ws) {
    try { conn.ws.close(1000, 'Account reset') } catch (_) {}
    conn.ws = null
  }
  _resetClientState()
}

function _handleMessage(msg) {
  if (state.mode === 'idle') return
  switch (msg.type) {
    case 'joined': {
      const serverInv = msg.inventory ?? {}

      // 切断からの復帰（ホスト・ゲスト共通）。初回接続は conn.disconnectedAt === 0。
      const reconnecting = conn.disconnectedAt > 0

      // 初回参加のゲストのみローカルを破棄してホスト状態を採用する。
      // 再接続ではオフライン中の入力を _mergeOnReconnect で保全するため破棄しない。
      if (state.mode === 'joining' && !reconnecting) {
        hooks.onClearInventory?.()
      }

      // ホスト新規接続（conn.disconnectedAt=0）の場合、DO在庫を適用するのは
      // _reconnectToRoom が「同一セッション」と判断して設定した期待IDと一致する時のみ。
      // 新規セッション作成・別セッション復帰では DO の旧在庫をスキップし、
      // ローカル在庫（ホストが入力済みのデータ）を正とする。
      const skipInventory = state.mode === 'hosting'
        && conn.disconnectedAt === 0
        && (!conn.expectedSessionId || msg.sessionId !== conn.expectedSessionId)
      conn.expectedSessionId = null

      if (reconnecting) {
        // オフライン中の分岐を品目ごとに解決（消失・分岐・再送レースを防ぐ）。相手の変更は版、自分の変更は時刻で見る
        _mergeOnReconnect(serverInv, conn.discAt, conn.discRev)
      } else if (!skipInventory) {
        for (const [ingredient, entry] of Object.entries(serverInv)) {
          hooks.onItemUpdate?.(ingredient, entry.qty, entry.unit ?? '', entry.enteredBy ?? '', entry.updatedAt)
        }
      }

      // 発注数のスナップショット同期。在庫と同じく、ホストが自分の下書きを正とする
      // 新規接続（skipInventory）のときは適用しない。それ以外（ゲスト参加・再接続）は
      // DO の共有状態へ揃える。
      if (!skipInventory && msg.orders && typeof msg.orders === 'object') {
        hooks.onOrdersSnapshot?.(msg.orders)
      }

      // 備考。ルームの分を取り込み、手元にしか無い（オフライン中に書いた等）ものは送り直す
      if (!skipInventory) {
        const serverNotes = (msg.notes && typeof msg.notes === 'object') ? msg.notes : {}
        hooks.onNotesSnapshot?.(serverNotes)
        if (reconnecting) {
          for (const [item, n] of Object.entries(hooks.getNotes?.() ?? {})) {
            if ((n?.at ?? 0) > (serverNotes[item]?.at ?? 0) && (n.text || serverNotes[item]?.text)) broadcastNote(item, n.text)
          }
        }
      }

      conn.disconnectedAt = 0
      conn.discAt = 0; conn.discRev = null
      conn.lastRev = Number.isFinite(msg.rev) ? msg.rev : 0   // joined は全体を渡すので、ここからの版

      state.guestsClosed = !!msg.guestsClosed
      state.actorId = msg.actorId || null
      _updateParticipants(msg.participants ?? [])
      participants[deviceId] = { name: deviceName.value || '名前未設定', actorId: myRecordId(), isMe: true }

      if (state.mode === 'joining') {
        if (msg.config?.order?.length) {
          hooks.onConfigReceived?.(msg.config)
        } else {
          hooks.onResetConfig?.()
        }
        const serverFlags = msg.recountFlags ?? {}
        const localFlags  = hooks.getRecountFlags?.() ?? {}
        for (const item of Object.keys(localFlags)) {
          if (!serverFlags[item]) hooks.onRecountFlag?.(item, false)
        }
        for (const [item, info] of Object.entries(serverFlags)) {
          hooks.onRecountFlag?.(item, true, info?.by ?? '', info?.at)
        }
      }
      if (Array.isArray(msg.messages)) {
        messages.splice(0, messages.length, ...msg.messages)
      }
      // 在庫をスキップした場合は監査ログもスキップ（ホスト自身のログを保持）
      if (!skipInventory) mergeAuditLog(msg.auditLog)
      state.isSessionActive = msg.isSessionActive ?? false
      state.sessionId       = msg.sessionId ?? null
      if (msg.hostToken) _saveHostToken(msg.hostToken)
      break
    }

    case 'update':
      noteRev(msg.rev)
      if (msg.fromDeviceId !== deviceId) {
        const currentInv = hooks.getInventory?.()
        const local = currentInv?.[msg.ingredient]
        if (local && state.mode !== 'hosting' && lockedIngredients.has(msg.ingredient)) {
          // ゲスト: 競合中（ホストの解決待ち）の品目に届いた値は、ホストが選んだ解決。新しい競合にせず当てる。
          // 競合中の品目は他の端末からは変えられない（App で止めている）ので、届くのはホストの解決だけ。
          // 以前は自分の入力から3秒以内（CONFLICT_WINDOW_MS）に解決が届くと、もう一度競合として通知し、
          // ゲストは古い値のまま・ホストには同じカードが出直していた（2026-11-27 E2E で発見）。
          hooks.onRemoteUpdate?.(msg.ingredient, msg.qty, msg.unit ?? '', msg.enteredBy ?? '')
          hooks.onItemUpdate?.(msg.ingredient, msg.qty, msg.unit ?? '', msg.enteredBy ?? '')
        } else if (local) {
          // localEntry フラグが無い値（リモート同期で入った値）は競合対象にしない
          if (classifyIncomingUpdate(local) === 'conflict') {
            if (state.mode === 'hosting') {
              // ホスト: 自分が競合を検知 → キューに積む（既存エントリは上書き）
              putConflict({ ingredient: msg.ingredient, remoteQty: msg.qty, remoteUnit: msg.unit ?? '', remoteBy: msg.enteredBy ?? '', local })
              publishConflicts()
              _syncConflictLock()
              hooks.onConflictNotify?.(msg.ingredient, msg.enteredBy ?? '')
            } else {
              // ゲスト: ローカルキューには積まずホストへ通知（qty付き）
              // ホストからの conflict_lock を待たず即座にロックして変更を阻止
              lockedIngredients.add(msg.ingredient)
              broadcastConflictNotify(msg.ingredient, local.enteredBy || deviceName.value || '', local.qty, local.unit ?? '', msg.qty, msg.unit ?? '')
            }
          } else if (local.localEntry) {
            // 時間差あり: 自分が入れた値を相手が後から上書き → 「あなた: …」のトースト、リモート値を適用
            hooks.onConflict?.(msg.ingredient, msg.qty, msg.unit ?? '', msg.enteredBy ?? '', local)
            hooks.onItemUpdate?.(msg.ingredient, msg.qty, msg.unit ?? '', msg.enteredBy ?? '')
          } else {
            // 他の人が入れた値（同期で届いた値）が直っただけ。自分は入れていないので「あなた: …」とは出さない
            //（2026-11-30 実機: 見ていただけのホストに「（あなた: 4ﾎﾝ）」と出た）
            hooks.onRemoteUpdate?.(msg.ingredient, msg.qty, msg.unit ?? '', msg.enteredBy ?? '')
            hooks.onItemUpdate?.(msg.ingredient, msg.qty, msg.unit ?? '', msg.enteredBy ?? '')
          }
        } else {
          // 自分が未入力の品目: 通常更新
          hooks.onRemoteUpdate?.(msg.ingredient, msg.qty, msg.unit ?? '', msg.enteredBy ?? '')
          hooks.onItemUpdate?.(msg.ingredient, msg.qty, msg.unit ?? '', msg.enteredBy ?? '')
        }
      }
      break

    case 'rev':
      noteRev(msg.rev)
      break

    case 'remove':
      noteRev(msg.rev)
      if (msg.fromDeviceId !== deviceId) {
        hooks.onRemoteUpdate?.(msg.ingredient, null, '', msg.enteredBy ?? '')
        hooks.onItemRemove?.(msg.ingredient)
      }
      break

    case 'order_update':
      if (msg.fromDeviceId !== deviceId) {
        hooks.onOrderUpdate?.(msg.ingredient, msg.orderQty, msg.unit ?? '', msg.lot ?? 1, msg.enteredBy ?? '')
      }
      break

    case 'order_remove':
      if (msg.fromDeviceId !== deviceId) {
        hooks.onOrderRemove?.(msg.ingredient)
      }
      break

    case 'participants':
      _updateParticipants(msg.list ?? [], true)  // 通知あり
      participants[deviceId] = { name: deviceName.value || '名前未設定', actorId: myRecordId(), isMe: true }
      break

    case 'done': {
      const sysLabel = msg.isFinal
        ? `${msg.deviceName} が棚卸を締めました ✓`
        : `${msg.deviceName} が棚卸完了を報告しました ✓`
      addSysMsg(sysLabel)
      if (!msg.isFinal && msg.fromDeviceId && Object.hasOwn(participants, msg.fromDeviceId)) {  // __proto__ などで Object.prototype を書き換えない
        participants[msg.fromDeviceId].isDone = true
      }
      if (msg.fromDeviceId !== deviceId) {
        hooks.onDone?.(msg.deviceName, msg.isFinal ?? false)
      }
      break
    }

    case 'message': {
      if (!messages.some(m => m.id === msg.id)) {
        messages.push(msg)
        if (msg.senderId !== deviceId) unreadCount.value++
      }
      hooks.onMessage?.(msg)
      break
    }

    case 'message_deleted': {
      const i = messages.findIndex(m => m.id === msg.id)
      if (i >= 0) messages.splice(i, 1)
      break
    }

    case 'audit_entry': {
      const entry = msg.entry
      if (entry?.id && !auditLog.some(e => e.id === entry.id)) {
        auditLog.push(entry)
        capAuditLog()
        // ルームで発生した記録も D1 へ残す（DO はルームの生存期間しか持たない）。
        hooks.onAuditEntry?.(entry)
      }
      break
    }

    case 'config_update':
      hooks.onConfigReceived?.(msg)
      break

    case 'note':
      if (msg.fromDeviceId !== deviceId) hooks.onNote?.(msg.ingredient, msg.text ?? '', msg.by ?? '', msg.at)
      break

    case 'recount_flag':
      if (msg.fromDeviceId !== deviceId) {
        hooks.onRecountFlag?.(msg.ingredient, msg.on, msg.enteredBy ?? '', msg.at)
      }
      break

    case 'session_started': {
      const prevSessionId   = state.sessionId
      const isNewSession    = !!(msg.sessionId && msg.sessionId !== prevSessionId)
      noteRev(msg.rev)
      state.sessionId       = msg.sessionId ?? null
      state.isSessionActive = true
      if (isNewSession) {
        for (const id of Object.keys(participants)) {
          if (participants[id]) participants[id].isDone = false
        }
      }
      // 発注数のスナップショットを反映（新規・再開いずれも）。
      if (msg.orders && typeof msg.orders === 'object') {
        hooks.onOrdersSnapshot?.(msg.orders)
      }
      // セッションIDが変わった（新規セッション）かつゲスト接続中: 完全な状態同期を行う
      // 在庫・フラグ・品目リストをすべて session_started スナップショットで上書き
      if (isNewSession && state.mode === 'joining') {
        hooks.onNewSessionStarted?.()
        break
      }
      addSysMsg(isNewSession
        ? 'セッションが開始されました。参加者を招待してください。'
        : 'まとめ役が再接続しました。')
      break
    }

    case 'session_ended':
      state.isSessionActive = false
      addSysMsg(msg.status === 'completed' ? '棚卸セッションが完了しました ✓' : 'セッションが中断されました')
      hooks.onSessionEnded?.(msg.status, msg.sessionId, msg.itemCount)
      break

    case 'guests_state':
      state.guestsClosed = !!msg.closed
      break

    // ゲスト: まとめ役が受付を止めた。ルームから外れる（再接続しない）
    case 'guests_closed': {
      if (state.mode !== 'joining') break
      state.mode     = 'idle'
      state.roomCode = null
      if (conn.ws) { try { conn.ws.close(1000, 'Guests closed') } catch (_) {} ; conn.ws = null }
      _resetClientState()
      hooks.onGuestLeave?.('guests_closed')
      break
    }

    case 'dissolved':
      addSysMsg('招待が終わりました')
      conn.ws = null
      _resetClientState()
      hooks.onDissolved?.()
      break

    case 'error':
      if (msg.code === 'name_taken' && msg.context === 'rename') {
        conn.skipRename = true
        hooks.onNameTaken?.(conn.prevDeviceName)
      } else if (msg.code === 'session_not_active') {
        state.error    = WS_ERROR_MESSAGES.session_not_active
        state.mode     = 'idle'
        state.roomCode = null
      }
      break

    case 'typing':
      if (msg.deviceId && msg.deviceId !== deviceId) {
        if (msg.active) setTyping(msg.ingredient, msg.deviceId, msg.deviceName ?? '')
        else            clearTyping(msg.ingredient, msg.deviceId)
      }
      break

    case 'conflict_notify':
      if (state.mode === 'hosting') {
        // ゲストから届いた競合通知 — ホストのキューにまだ無ければ追加
        const added = addConflictIfAbsent({
          ingredient: msg.ingredient,
          remoteQty:  msg.guestQty ?? 0,
          remoteUnit: msg.guestUnit ?? '',
          remoteBy:   msg.fromName ?? '',
          local: { qty: msg.hostQty ?? 0, unit: msg.hostUnit ?? '' },
        })
        if (added) {
          publishConflicts()
          _syncConflictLock()
        }
      }
      hooks.onConflictNotify?.(msg.ingredient, msg.fromName ?? '')
      break

    case 'conflict_lock':
      lockedIngredients.clear()
      for (const ing of (msg.ingredients ?? [])) lockedIngredients.add(ing)
      break

    case 'item_add_request': {
      // Host receives approval request from a guest (routed by DO)
      const req = {
        requestId:      msg.requestId ?? '',
        name:           msg.name ?? '',
        unit:           msg.unit ?? '',
        code:           msg.code ?? '',
        fromDeviceName: msg.fromDeviceName ?? '',
        fromDeviceId:   msg.fromDeviceId ?? '',
      }
      pendingItemRequests.push(req)
      hooks.onItemAddRequest?.(req)
      break
    }

    case 'item_add_response':
      // Guest receives approval/rejection from host
      hooks.onItemAddResponse?.(msg.requestId ?? '', !!msg.approved, msg.name ?? '', msg.reason ?? '')
      break

    case 'pong':
      break
  }
}

function _connect(code) {
  const connection = ++conn.connectGeneration   // 新しい接続。解散通知の遅延処理を失効させる
  if (!WORKER_URL) {
    state.error = 'サーバーURLが未設定です（.env の VITE_SYNC_WORKER_URL を確認）'
    state.mode  = 'idle'
    return Promise.reject(new Error('no worker url'))
  }

  // 既存WSが残っていたら先に閉じる（古いoncloseが_ws=nullにしてループを起こすのを防ぐ）
  // ハンドラを外してから閉じる: 意図的なクローズが onclose を発火させ、
  // conn.ws===null を素通りして再接続タイマーを無限にスケジュールする増殖ループを防ぐ。
  _clearReconnectTimer()
  // 前の接続試行がまだopenしていなくても失効させる。各handlerは接続世代を
  // 確認するため、close後に旧Promiseがrejectしても現在のstateを変更しない。
  if (conn.connectingWs) {
    const stale = conn.connectingWs
    conn.connectingWs = null
    try { stale.close(1000, 'reconnect') } catch (_) {}
  }
  if (conn.ws) {
    const stale = conn.ws
    conn.ws = null
    stale.onopen = stale.onmessage = stale.onerror = stale.onclose = null
    try { stale.close(1000, 'reconnect') } catch (_) {}
  }

  return new Promise((resolve, reject) => {
    let settled = false
    const isHostMode = state.mode === 'hosting'
    let hostFallbackTimer = null

    const ws    = new WebSocket(`${WORKER_URL}/room/${code}/ws${_typeQuery()}`)
    conn.connectingWs = ws
    const forgetConnecting = () => {
      if (conn.connectingWs === ws) conn.connectingWs = null
    }
    const timer = setTimeout(() => {
      if (!settled) {
        settled = true
        if (hostFallbackTimer) { clearTimeout(hostFallbackTimer); hostFallbackTimer = null }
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
        try { ws.close(1000, 'stale connection') } catch (_) {}
        return
      }
      forgetConnecting()
      conn.ws             = ws
      conn.reconnectCount = 0
      state.isConnected = true
      state.error       = null
      _saveSession()

      sendRoomClientMsg(ws, {
        type:       'join',
        deviceId,
        deviceName: deviceName.value || '名前未設定',
        actorId:    actorId(),   // 同じ人の別の端末（オーナーのスマホと PC）を名前の重なりで断らないため
        role:       isHostMode ? 'host' : 'guest',
        // authToken = D1認証トークン。PIN設定店舗のホスト権限（再）発行時に
        // DO 側で照合し、店舗コードを知るだけの第三者による乗っ取りを防ぐ。
        ...(isHostMode
          ? { hostToken: _loadHostToken(), authToken: localStorage.getItem(STORAGE_KEYS.authToken) || '' }
          : { joinSessionId: conn.joinSessionId || '' }),
      })

      if (isHostMode) {
        // 新規接続は session_start が一括同期。オフライン切断からの再接続時は
        // 'joined' 受信時に _mergeOnReconnect が品目ごとに解決・再送する（レース排除）。
        _startHeartbeat()
        hostFallbackTimer = setTimeout(() => {
          if (!settled) { settled = true; resolve() }
        }, 3000)
      }
      // ゲスト: 'joined' または 'error' メッセージを待つ
    }

    ws.onmessage = (e) => {
      if (connection !== conn.connectGeneration || conn.ws !== ws || state.mode === 'idle') return
      try {
        const data = parseMsg(e.data); if (!isRoomServerMsg(data)) return   // 知っている種類だけ（syncInbound.ts。知らないものは今も何もしない）
        if (!settled) {
          if (data.type === 'joined') {
            settled = true
            if (hostFallbackTimer) { clearTimeout(hostFallbackTimer); hostFallbackTimer = null }
            if (!isHostMode) _startHeartbeat()
            _handleMessage(data)
            resolve()
            return
          } else if (data.type === 'error') {
            settled = true
            if (hostFallbackTimer) { clearTimeout(hostFallbackTimer); hostFallbackTimer = null }
            const errMsg = WS_ERROR_MESSAGES[data.code] ?? 'エラーが発生しました'
            state.error    = errMsg
            state.mode     = 'idle'
            state.roomCode = null
            reject(new Error(errMsg))
            return
          }
        }
        _handleMessage(data)
      } catch (_) {}
    }

    ws.onerror = () => {
      const isCurrent = connection === conn.connectGeneration
        && (conn.connectingWs === ws || conn.ws === ws)
      if (!isCurrent) return  // 旧WSのエラーは無視
      clearTimeout(timer)
      if (hostFallbackTimer) { clearTimeout(hostFallbackTimer); hostFallbackTimer = null }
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
        if (hostFallbackTimer) { clearTimeout(hostFallbackTimer); hostFallbackTimer = null }
        if (!settled) { settled = true; reject(new Error('接続が切り替わりました')) }
        return
      }
      forgetConnecting()
      if (conn.ws === ws) conn.ws = null
      _stopHeartbeat()
      state.isConnected = false

      if (!settled) {
        settled = true
        if (hostFallbackTimer) { clearTimeout(hostFallbackTimer); hostFallbackTimer = null }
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
          if (state.mode !== 'idle') _connect(code).catch(() => {})
        }, delay)
      } else {
        state.error = '再接続に失敗しました。ネットワーク環境を確認してください。'
      }
    }
  })
}

// ── 画面ON時の自動再接続 ──────────────────────────────────────────────────────
if (typeof document !== 'undefined') {
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState !== 'visible') return
    if (state.mode === 'idle' || !state.roomCode) return
    if (conn.ws?.readyState === WebSocket.OPEN) return
    _clearReconnectTimer()
    conn.reconnectCount = 0
    markDisconnected()  // 再接続扱いにして onerror で idle 落ちしないよう
    _connect(state.roomCode).catch(() => {})
  })
}

// ── ページ再読み込み後のセッション復元 ───────────────────────────────────────

/** 保存されているゲストセッション情報を返す（自動復元はしない） */
export function getSavedGuestSession() {
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.syncSession) ?? 'null')
    return (saved?.mode === 'joining' && saved?.roomCode) ? saved : null
  } catch (_) { return null }
}

/** 保存済みセッション情報を破棄する（再参加スキップ時など） */
export function discardSavedSession() {
  _clearSession()
}

export function restoreSession() {
  if (state.mode !== 'idle') return
  try {
    const saved = JSON.parse(localStorage.getItem(STORAGE_KEYS.syncSession) ?? 'null')
    if (!saved?.roomCode || !saved?.mode) return
    // ゲストセッションは自動復元しない（getSavedGuestSession で確認・再参加を促す）
    if (saved.mode === 'joining') return
    state.roomCode  = saved.roomCode
    state.roomType  = saved.roomType === 'order' ? 'order' : 'stock'
    state.mode      = saved.mode
    markDisconnected(false)  // 再接続扱い: onerror で即 idle にせず onclose の再接続チェーンに委ねる
    _connect(saved.roomCode).catch(() => {})
  } catch (_) {}
}

// ── useSync composable ────────────────────────────────────────────────────────
export function useSync() {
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

  async function createRoom(type = 'stock') {
    state.error     = null
    conn.disconnectedAt = 0  // ユーザー操作による新規接続: 再接続サイクルをリセット
    const code  = shopCode.value
    if (!code) throw new Error('店舗コードが未登録です。先に店舗を登録してください。')
    // 既に同じ種類のルームにホストとして接続済みなら再接続しない
    if (state.mode === 'hosting' && state.roomCode === code && state.roomType === type && state.isConnected) return code
    state.roomType = type
    state.roomCode = code
    state.mode     = 'hosting'
    const connecting = _connect(code)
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

  async function joinRoom(code, joinSessionId = null, type = 'stock') {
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
    const connecting = _connect(normalized)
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

  function leaveRoom() {
    const wasGuest = state.mode === 'joining'
    // mode を先に idle にして _handleMessage が以後のメッセージを無視するようにする
    state.mode     = 'idle'
    state.roomCode = null
    // onopen前のsocketも閉じる。これを残すと、leaveRoom完了後に旧ルームへ
    // joinしてhost/guest接続だけが復活する。
    if (conn.connectingWs) {
      const pending = conn.connectingWs
      try { pending.close(1000, 'User left') } catch (_) {}
      if (conn.connectingWs === pending) conn.connectingWs = null
    }
    if (conn.ws?.readyState === WebSocket.OPEN) {
      try { sendRoomClientMsg(conn.ws, { type: 'leave' }) } catch (_) {}
    }
    if (conn.ws) { try { conn.ws.close(1000, 'User left') } catch (_) {} ; conn.ws = null }
    _resetClientState()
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
  async function dissolveRoom() {
    const socket     = conn.ws
    const code       = shopCode.value
    const room       = state.roomCode
    const type       = state.roomType
    const connection = conn.connectGeneration

    if (socket?.readyState === WebSocket.OPEN) {
      try { sendRoomClientMsg(socket, { type: 'dissolve' }) } catch (_) {}
      await new Promise(r => setTimeout(r, 150))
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

  function getShareUrl() {
    if (!shopCode.value) return ''
    const base = window.location.origin + window.location.pathname.replace(/\/$/, '')
    const sid  = state.sessionId
    const t    = state.roomType === 'order' ? '&type=order' : ''
    // セッションIDを鍵として付与（そのルーム限りのURL）。未開始時は store のみ。
    return sid
      ? `${base}?store=${shopCode.value}&s=${encodeURIComponent(sid)}${t}`
      : `${base}?store=${shopCode.value}${t}`
  }

  return {
    state, participants, participantList, messages, auditLog, unreadCount,
    isActive, isHost, isGuest,
    createRoom, joinRoom, leaveRoom, dissolveRoom, getShareUrl,
  }
}
