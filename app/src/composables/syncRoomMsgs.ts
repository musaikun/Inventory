// ルームから届いた、ルームそのもののメッセージの処理（REF-001 で useSync.js の _handleMessage から移した）。
// 参加者・完了の報告・チャット・変更履歴・品目リスト・セッションの始まりと終わり・受付・解散・エラー・入力中。
// 値はルームから届いたものなので unknown のまま持つ・画面へ渡す。形の崩れた一覧・行は読み飛ばす
// （前は途中で例外になり、受け口の try/catch がその後ろを捨てていた。ルームはこの形で送らない）。
import type { ReceivedRoomServerMsg } from '../../../shared/wsMessage.js'
import { deviceId, deviceName } from './useDeviceId.js'
import { state, conn, myRecordId, WS_ERROR_MESSAGES } from './syncState.js'
import { noteRev, resetOutbox } from './syncOutbox.js'
import { hooks } from './syncHooks.js'
import { isRecord } from './configShape.js'
import { auditLog, capAuditLog } from './syncAudit.js'
import { participants, messages, unreadCount, setTyping, clearTyping, addSysMsg, updateParticipants } from './syncPresence.js'
import type { ParticipantRow } from './syncPresence.js'
import { conflictCount, clearConflicts, publishConflicts } from './syncConflicts.js'
import { syncConflictLock } from './syncSend.js'
import { resetClientState, saveSession } from './syncLifecycle.js'

type Msg<T extends ReceivedRoomServerMsg['type']> = Extract<ReceivedRoomServerMsg, { type: T }>

/** ルームが送る参加者の一覧（配列でなければ空・行はオブジェクトだけ） */
export function participantRows(v: unknown): ParticipantRow[] {
  return Array.isArray(v) ? v.filter(isRecord) : []
}

/** 参加者の一覧を揃え、自分を一覧に入れ直す。notify なら入退室を知らせ、誰か入ればホストは競合の止めを送り直す */
export function refreshParticipants(list: unknown, notify = false): void {
  updateParticipants(participantRows(list), notify, () => { if (state.mode === 'hosting' && conflictCount() > 0) syncConflictLock() })
  participants[deviceId] = { name: deviceName.value || '名前未設定', actorId: myRecordId(), isMe: true }
}

const _idOf = (v: unknown): unknown => (isRecord(v) ? v.id : undefined)

export function onParticipants(msg: Msg<'participants'>): void {
  refreshParticipants(msg.list ?? [], true)  // 通知あり
}

export function onDone(msg: Msg<'done'>): void {
  const sysLabel = msg.isFinal
    ? `${msg.deviceName} が棚卸を締めました`
    : `${msg.deviceName} が棚卸完了を報告しました`
  addSysMsg(sysLabel)
  const from = msg.fromDeviceId
  if (!msg.isFinal && typeof from === 'string' && from && Object.hasOwn(participants, from)) {  // __proto__ などで Object.prototype を書き換えない
    const p = participants[from]
    if (p) p.isDone = true
  }
  if (from !== deviceId) {
    hooks.onDone?.(msg.deviceName, msg.isFinal ?? false)
  }
}

export function onChatMessage(msg: Msg<'message'>): void {
  if (!messages.some(m => _idOf(m) === msg.id)) {
    messages.push(msg)
    if (msg.senderId !== deviceId) unreadCount.value++
  }
  hooks.onMessage?.(msg)
}

export function onChatDeleted(msg: Msg<'message_deleted'>): void {
  const i = messages.findIndex(m => _idOf(m) === msg.id)
  if (i >= 0) messages.splice(i, 1)
}

export function onAuditEntry(msg: Msg<'audit_entry'>): void {
  const entry = msg.entry
  if (isRecord(entry) && entry.id && !auditLog.some(e => e.id === entry.id)) {
    auditLog.push(entry)
    capAuditLog()
    // ルームで発生した記録も D1 へ残す（DO はルームの生存期間しか持たない）。
    hooks.onAuditEntry?.(entry)
  }
}

export function onConfigUpdate(msg: Msg<'config_update'>): void {
  hooks.onConfigReceived?.(msg)
}

export function onSessionStarted(msg: Msg<'session_started'>): void {
  const prevSessionId   = state.sessionId
  const isNewSession    = !!(msg.sessionId && msg.sessionId !== prevSessionId)
  noteRev(msg.rev)
  state.sessionId       = msg.sessionId ?? null
  state.isSessionActive = true
  if (isNewSession) { resetOutbox(state.sessionId); clearConflicts(); publishConflicts() }
  // ゲストの鍵も新しい棚卸のものへ。古い鍵のままだと、つなぎ直しと再読み込みで断られる
  if (isNewSession && state.mode === 'joining') {
    conn.joinSessionId = state.sessionId
    saveSession()
  }
  if (isNewSession) {
    for (const id of Object.keys(participants)) {
      const p = participants[id]
      if (p) p.isDone = false
    }
  }
  // 発注数のスナップショットを反映（新規・再開いずれも）。
  const orders = msg.orders
  if (orders && typeof orders === 'object') {
    hooks.onOrdersSnapshot?.(orders)
  }
  // セッションIDが変わった（新規セッション）かつゲスト接続中: 完全な状態同期を行う
  // 在庫・フラグ・品目リストをすべて session_started スナップショットで上書き
  if (isNewSession && state.mode === 'joining') {
    hooks.onNewSessionStarted?.()
    return
  }
  addSysMsg(isNewSession
    ? 'セッションが開始されました。参加者を招待してください。'
    : 'まとめ役が再接続しました。')
}

export function onSessionEnded(msg: Msg<'session_ended'>): void {
  state.isSessionActive = false
  addSysMsg(msg.status === 'completed' ? '棚卸セッションが完了しました' : 'セッションが中断されました')
  hooks.onSessionEnded?.(msg.status, msg.sessionId, msg.itemCount)
}

export function onGuestsState(msg: Msg<'guests_state'>): void {
  state.guestsClosed = !!msg.closed
}

// ゲスト: まとめ役が受付を止めた。ルームから外れる（再接続しない）
export function onGuestsClosed(): void {
  if (state.mode !== 'joining') return
  state.mode     = 'idle'
  state.roomCode = null
  if (conn.ws) { try { conn.ws.close(1000, 'Guests closed') } catch { /* 閉じた接続には送れない。続ける */ } ; conn.ws = null }
  resetClientState()
  hooks.onGuestLeave?.('guests_closed')
}

export function onDissolved(): void {
  addSysMsg('招待が終わりました')
  conn.ws = null
  resetClientState()
  hooks.onDissolved?.()
}

export function onError(msg: Msg<'error'>): void {
  if (msg.code === 'name_taken' && msg.context === 'rename') {
    conn.skipRename = true
    hooks.onNameTaken?.(conn.prevDeviceName)
  } else if (msg.code === 'session_not_active') {
    state.error    = WS_ERROR_MESSAGES.session_not_active ?? null
    state.mode     = 'idle'
    state.roomCode = null
  }
}

export function onTyping(msg: Msg<'typing'>): void {
  if (msg.deviceId && msg.deviceId !== deviceId) {
    if (msg.active) setTyping(msg.ingredient, msg.deviceId, msg.deviceName ?? '')
    else            clearTyping(msg.ingredient, msg.deviceId)
  }
}
