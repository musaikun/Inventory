// ルームのメッセージ: チャット・入力中・競合の知らせ・品目の追加の依頼（RoomDO._handleMessage から呼ぶ）
import { MAX_CHAT_MESSAGES, MAX_DEVICE_NAME_LEN, MAX_INGREDIENT_LEN, MAX_UNIT_LEN, MAX_CHAT_TEXT_LEN } from './constants.js'
import { sendRoomServerMsg } from '../../shared/wsMessage.js'
import type { RoomCore } from './roomCore.js'
import { attachmentOf, attText, isHost } from './roomPeers.js'
import { getField, listOrThrow } from './unknownField.js'

/** チャットを1件足して全員へ。古いものから MAX_CHAT_MESSAGES 件を超えた分を捨てる */
export async function onChatMessage(room: RoomCore, ws: WebSocket, msg: unknown): Promise<void> {
  const text = String(getField(msg, 'text') ?? '').trim().slice(0, MAX_CHAT_TEXT_LEN)
  if (!text) return
  const att = attachmentOf(ws) ?? {}

  const reply = getField(msg, 'replyTo')
  const replyTo = reply ? {
    id:         String(getField(reply, 'id')         ?? '').slice(0, MAX_UNIT_LEN),
    text:       String(getField(reply, 'text')       ?? '').slice(0, 100),
    senderName: String(getField(reply, 'senderName') ?? '').slice(0, MAX_DEVICE_NAME_LEN),
  } : null

  const msgObj = {
    id:        crypto.randomUUID(),
    text,
    senderName: attText(att, 'deviceName') ?? '名前未設定',
    senderId:   attText(att, 'deviceId')   ?? '',
    timestamp:  Date.now(),
    replyTo,
  }

  // チャットの控えはこのルームが書いた配列
  const messages = (await room.state.storage.get<unknown[]>('messages')) ?? []
  messages.push(msgObj)
  if (messages.length > MAX_CHAT_MESSAGES) messages.splice(0, messages.length - MAX_CHAT_MESSAGES)
  await room.state.storage.put('messages', messages)

  room._broadcast({ type: 'message', ...msgObj })
}

/** 自分が送ったチャットだけ取り消せる */
export async function onChatDelete(room: RoomCore, ws: WebSocket, msg: unknown): Promise<void> {
  const id = String(getField(msg, 'id') ?? '')
  if (!id) return
  const att = attachmentOf(ws) ?? {}
  const messages = (await room.state.storage.get<unknown[]>('messages')) ?? []
  const idx = messages.findIndex(m => getField(m, 'id') === id)
  if (idx < 0) return
  // 自分が送ったメッセージのみ取り消し可
  if (getField(messages[idx], 'senderId') !== (getField(att, 'deviceId') ?? '')) return
  messages.splice(idx, 1)
  await room.state.storage.put('messages', messages)
  room._broadcast({ type: 'message_deleted', id })
}

/** 入力中インジケータ: 送信者以外の全員へ転送（deviceId/deviceName を付与） */
export async function onTyping(room: RoomCore, ws: WebSocket, msg: unknown): Promise<void> {
  const att = attachmentOf(ws) ?? {}
  room._broadcast({
    type:       'typing',
    ingredient: String(getField(msg, 'ingredient') ?? '').slice(0, MAX_INGREDIENT_LEN),
    active:     !!getField(msg, 'active'),
    deviceId:   attText(att, 'deviceId')   ?? '',
    deviceName: attText(att, 'deviceName') ?? '',
  }, ws)
}

/** 同時入力競合の発生をルーム全員（主にホスト）へ通知 */
export async function onConflictNotify(room: RoomCore, ws: WebSocket, msg: unknown): Promise<void> {
  const att = attachmentOf(ws) ?? {}
  const guestUnit = getField(msg, 'guestUnit'), hostUnit = getField(msg, 'hostUnit')
  room._broadcast({
    type:        'conflict_notify',
    ingredient:  String(getField(msg, 'ingredient') ?? '').slice(0, MAX_INGREDIENT_LEN),
    fromName:    String(getField(msg, 'fromName') ?? getField(att, 'deviceName') ?? '').slice(0, MAX_DEVICE_NAME_LEN),
    guestQty:    getField(msg, 'guestQty'),
    guestUnit:   guestUnit != null ? String(guestUnit).slice(0, 20) : undefined,
    hostQty:     getField(msg, 'hostQty'),
    hostUnit:    hostUnit != null ? String(hostUnit).slice(0, 20) : undefined,
  }, ws)
}

/** 競合中品目リストをゲストへ転送（ホスト→全員） */
export async function onConflictLock(room: RoomCore, ws: WebSocket, msg: unknown): Promise<void> {
  if (!isHost(ws)) return
  room._broadcast({
    type:        'conflict_lock',
    ingredients: listOrThrow(getField(msg, 'ingredients')).map(s => String(s).slice(0, MAX_INGREDIENT_LEN)),
  }, ws)
}

/** ゲストが品目の追加をホストへ頼む。ホストがいなければ断りを返す */
export async function onItemAddRequest(room: RoomCore, ws: WebSocket, msg: unknown): Promise<void> {
  const att  = attachmentOf(ws) ?? {}
  const name = String(getField(msg, 'name') ?? '').trim().slice(0, MAX_INGREDIENT_LEN)
  const requestId = String(getField(msg, 'requestId') ?? '').slice(0, 64)
  if (!name || !requestId) return

  room._itemAddRequests.set(requestId, ws)

  const hostWs = room.state.getWebSockets().find(w => getField(attachmentOf(w), 'isHost'))
  if (!hostWs) {
    sendRoomServerMsg(ws, { type: 'item_add_response', requestId, approved: false, reason: 'host_offline', name })
    room._itemAddRequests.delete(requestId)
    return
  }
  sendRoomServerMsg(hostWs, {
    type:           'item_add_request',
    requestId,
    name,
    unit:           String(getField(msg, 'unit') ?? '').slice(0, MAX_UNIT_LEN),
    code:           String(getField(msg, 'code') ?? '').slice(0, 64),
    fromDeviceId:   attText(att, 'deviceId')   ?? '',
    fromDeviceName: attText(att, 'deviceName') ?? '',
  })
}

/** ホストの答えを、頼んだ接続へ返す */
export async function onItemAddResponse(room: RoomCore, ws: WebSocket, msg: unknown): Promise<void> {
  if (!isHost(ws)) return
  const requestId   = String(getField(msg, 'requestId') ?? '').slice(0, 64)
  const requesterWs = room._itemAddRequests.get(requestId)
  room._itemAddRequests.delete(requestId)
  if (requesterWs) {
    try {
      sendRoomServerMsg(requesterWs, {
        type:     'item_add_response',
        requestId,
        approved: !!getField(msg, 'approved'),
        name:     String(getField(msg, 'name') ?? '').slice(0, MAX_INGREDIENT_LEN),
      })
    } catch (_) { /* 切れた接続には送らない */ }
  }
}
