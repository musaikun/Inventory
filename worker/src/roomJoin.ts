// ルームのメッセージ: 参加（join）。ホストの確かめ・ゲストの受付・人数と名前の重なり・今の状態を丸ごと渡す
import { MAX_PARTICIPANTS, MAX_TOKEN_LEN, MAX_DEVICE_ID_LEN, MAX_DEVICE_NAME_LEN } from './constants.js'
import { sendRoomServerMsg } from '../../shared/wsMessage.js'
import type { RoomJoinedMsg } from '../../shared/wsMessage.js'
import type { RoomCore } from './roomCore.js'
import { attachmentOf, isJoined, stripPricesForGuest } from './roomPeers.js'
import { REV_KEY } from './roomAudit.js'
import { canGrantHost } from './roomConfig.js'
import { securityEvent } from './securityLog.js'
import { safeEqualText } from './safeCompare.js'
import { getField } from './unknownField.js'

/** 断る（理由を送って閉じる）。いつも false */
function _reject(ws: WebSocket, code: string, reason: string): false {
  sendRoomServerMsg(ws, { type: 'error', code })
  ws.close(1008, reason)
  return false
}

const _others = (room: RoomCore, ws: WebSocket): WebSocket[] => room.state.getWebSockets().filter(w => w !== ws && isJoined(w))

/**
 * ホストの確かめ。hostToken が合えば通す。合わない・未発行（初回・復旧）なら（再）発行してよいかを見る。
 * PIN設定店舗は D1 認証トークンの検証を必須にし、店舗コードを知るだけの第三者がホスト不在時に乗っ取れる穴（監査 S-A）を塞ぐ。
 * 断ったら false、通せば初回発行のときだけ新しいトークン（送り返す）
 */
async function _hostJoin(room: RoomCore, ws: WebSocket, msg: unknown, deviceId: string): Promise<false | { newHostToken: string | null }> {
  const storage = room.state.storage
  const storedToken   = await storage.get('hostToken')
  const providedToken = String(getField(msg, 'hostToken') ?? '').slice(0, MAX_TOKEN_LEN)
  // 再接続: hostToken 一致（発行済みの能力トークン）→ 承認（D1照合は不要）
  if (storedToken && await safeEqualText(providedToken, storedToken)) return { newHostToken: null }
  const shopCode       = await storage.get('shopCode')
  const protectedStore = await room._isStoreProtected(shopCode)
  const authOk         = protectedStore ? await room._hostAuthOk(shopCode, getField(msg, 'authToken')) : false
  const others = _others(room, ws)
  const sameDeviceHost  = others.some(w => {
    const a = attachmentOf(w)
    return getField(a, 'deviceId') === deviceId && !!getField(a, 'isHost')
  })
  const anyVerifiedHost = others.some(w => !!getField(attachmentOf(w), 'isHost'))
  if (!canGrantHost({ protectedStore, authOk, isEmpty: others.length === 0, sameDeviceHost, anyVerifiedHost })) {
    securityEvent('room_host_auth_failed', { shop: shopCode, reason: protectedStore && !authOk ? 'no_valid_token' : 'host_present' })
    return _reject(ws, 'auth_failed', 'Host authentication failed')
  }
  const token = crypto.randomUUID()
  await storage.put('hostToken', token)
  return { newHostToken: token }
}

/** ゲストの受付: 棚卸中・受付を止めていない・今のセッションの招待リンク */
async function _guestJoin(room: RoomCore, ws: WebSocket, msg: unknown): Promise<boolean> {
  const storage = room.state.storage
  if (!await storage.get('isActive')) return _reject(ws, 'session_not_active', 'Session not active')
  // まとめ役がゲストの受付を止めている（店のスタッフ＝ホストは入れる・2026-12-08）
  if (await storage.get('guestsClosed')) return _reject(ws, 'guests_closed', 'Guests closed')
  // 招待リンク検証: 現在のセッションIDと一致する鍵を持つゲストのみ許可。
  // 古いURL（別セッションID）や鍵なし参加（店舗コード手入力）は拒否する。
  const sid = await storage.get('sessionId')
  if (sid && String(getField(msg, 'joinSessionId') ?? '') !== sid) return _reject(ws, 'invalid_link', 'Invalid invite link')
  return true
}

/**
 * 人数の上限と端末名の重なり（同じ deviceId のセッション復帰は除外）。
 * 同じ人（actorId が同じ＝オーナーのスマホと PC など）は同じ名前でよい（2026-10-14）
 */
function _roomHasSpace(room: RoomCore, ws: WebSocket, { deviceId, deviceName, actorId }: { deviceId: string, deviceName: string, actorId: string }): boolean {
  const others = _others(room, ws)
  const existingIds = new Set(others.map(w => getField(attachmentOf(w), 'deviceId')).filter(Boolean))
  if (!existingIds.has(deviceId) && existingIds.size >= MAX_PARTICIPANTS) return _reject(ws, 'room_full', 'Room full')
  if (!deviceName) return true
  const existingNames = new Set(others
    .filter(w => getField(attachmentOf(w), 'deviceId') !== deviceId)
    .filter(w => !actorId || getField(attachmentOf(w), 'actorId') !== actorId)
    .map(w => getField(attachmentOf(w), 'deviceName'))
    .filter(Boolean))
  if (existingNames.has(deviceName)) return _reject(ws, 'name_taken', 'Name already taken')
  return true
}

/**
 * セッション復帰: 同じ deviceId の既存 WS を閉じる。
 * close() の後 webSocketClose コールバックは非同期で発火するため、
 * その前に attachment を無効化して _getParticipants() からゾンビを即時除外する。
 */
function _closeSameDevice(room: RoomCore, ws: WebSocket, deviceId: string): void {
  for (const existingWs of room.state.getWebSockets()) {
    if (existingWs === ws) continue
    if (isJoined(existingWs) && getField(attachmentOf(existingWs), 'deviceId') === deviceId) {
      try {
        existingWs.serializeAttachment({ leftCleanly: true })  // deviceId を除去してゾンビを即時非表示
        existingWs.close(1000, 'Session recovered')
      } catch { /* 閉じた接続 */ }
    }
  }
}

/** 今の状態を丸ごと読む。ここで読む値はこのルームが書いたもの（在庫などは物・メッセージは配列・版は数・セッションは文字） */
async function _roomState(room: RoomCore) {
  const storage = room.state.storage
  const [inventory, orders, recountFlags, config, messages, auditLog, isActive, sessionId, notes, rev, guestsClosed] = await Promise.all([
    storage.get<Record<string, unknown>>('inventory').then(v => v ?? {}),
    storage.get<Record<string, unknown>>('orders').then(v => v ?? {}),
    storage.get<Record<string, unknown>>('recountFlags').then(v => v ?? {}),
    storage.get('config').then(v => v ?? null),
    storage.get<unknown[]>('messages').then(v => v ?? []),
    room._readAudit(),
    storage.get<boolean>('isActive').then(v => v ?? false),
    storage.get<string>('sessionId').then(v => v ?? ''),
    storage.get<Record<string, unknown>>('notes').then(v => v ?? {}),
    storage.get<number>(REV_KEY).then(v => v ?? 0),
    storage.get('guestsClosed').then(v => !!v),
  ])
  return { inventory, orders, recountFlags, notes, config, messages, auditLog, isSessionActive: isActive, sessionId, rev, guestsClosed }
}

export async function onJoin(room: RoomCore, ws: WebSocket, msg: unknown): Promise<void> {
  const storage    = room.state.storage
  const deviceId   = String(getField(msg, 'deviceId')   ?? '').trim().slice(0, MAX_DEVICE_ID_LEN)
  const deviceName = String(getField(msg, 'deviceName') ?? '').slice(0, MAX_DEVICE_NAME_LEN)
  // 誰か（スタッフ ID・オーナーは 'owner'）。同じ人の別の端末を「名前が重なった」と断らないために使う
  const actorId    = String(getField(msg, 'actorId')    ?? '').trim().slice(0, MAX_DEVICE_ID_LEN)
  const isHostRole = getField(msg, 'role') === 'host'

  if (!deviceId) { _reject(ws, 'invalid_device_id', 'Invalid device ID'); return }

  let newHostToken: string | null = null   // 初回発行時のみ送り返す
  if (isHostRole) {
    const host = await _hostJoin(room, ws, msg, deviceId)
    if (!host) return
    newHostToken = host.newHostToken
    await storage.put('initialized', true)
  } else if (!await _guestJoin(room, ws, msg)) {
    return
  }
  const isVerifiedHost = isHostRole
  if (!_roomHasSpace(room, ws, { deviceId, deviceName, actorId })) return
  _closeSameDevice(room, ws, deviceId)

  // 金額を見られないスタッフがホストのときは、ホストにも単価を渡さない（段 2-3 の money）。
  // 判定はホストの join に毎回付く D1 トークン。ゲストはもとから単価を落としている。
  const noMoney = isVerifiedHost && !(await room._hostSeesMoney(await storage.get('shopCode'), getField(msg, 'authToken')))
  // 履歴に残す「誰が」。ログインしている人はその人の ID（端末やブラウザが変わっても1人）。
  // ログインしていないゲストは、同じセッションで同じ名前なら前と同じ ID を使い回す。
  // QR を読み直すたびに別のブラウザ（アプリ内ブラウザ等）で開かれ、端末 ID が変わるため（2026-10-30）
  const recordId = await room._recordIdFor({ deviceId, deviceName, actorId })
  ws.serializeAttachment({ joined: true, deviceId, deviceName, actorId: recordId, isHost: isVerifiedHost, ...(noMoney ? { noMoney: true } : {}) })

  const joinedMsg: RoomJoinedMsg = {
    type: 'joined', ...(await _roomState(room)), participants: room._getParticipants(), actorId: recordId,
    ...(newHostToken ? { hostToken: newHostToken } : {}),
  }
  // ゲストには単価を渡さない（S-G）。ホスト検証済みで金額を見られる人だけ全量。
  sendRoomServerMsg(ws, isVerifiedHost && !noMoney ? joinedMsg : stripPricesForGuest(joinedMsg))
  room._broadcast({ type: 'participants', list: room._getParticipants() }, ws)
}
