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

export async function onJoin(room: RoomCore, ws: WebSocket, msg: unknown): Promise<void> {
  const storage    = room.state.storage
  const deviceId   = String(getField(msg, 'deviceId')   ?? '').trim().slice(0, MAX_DEVICE_ID_LEN)
  const deviceName = String(getField(msg, 'deviceName') ?? '').slice(0, MAX_DEVICE_NAME_LEN)
  // 誰か（スタッフ ID・オーナーは 'owner'）。同じ人の別の端末を「名前が重なった」と断らないために使う
  const actorId    = String(getField(msg, 'actorId')    ?? '').trim().slice(0, MAX_DEVICE_ID_LEN)
  const role       = getField(msg, 'role') === 'host' ? 'host' : 'guest'

  if (!deviceId) {
    sendRoomServerMsg(ws, { type: 'error', code: 'invalid_device_id' })
    ws.close(1008, 'Invalid device ID')
    return
  }

  let isVerifiedHost = false
  let newHostToken: string | null = null   // 初回発行時のみ送り返す

  if (role === 'host') {
    const storedToken   = await storage.get('hostToken')
    const providedToken = String(getField(msg, 'hostToken') ?? '').slice(0, MAX_TOKEN_LEN)

    if (storedToken && await safeEqualText(providedToken, storedToken)) {
      // 再接続: hostToken 一致（発行済みの能力トークン）→ 承認（D1照合は不要）
      isVerifiedHost = true
    } else {
      // hostToken 不一致 or 未発行（初回・復旧）: ホスト権限の（再）発行判定。
      // PIN設定店舗は D1 認証トークンの検証を必須にし、店舗コードを知るだけの
      // 第三者がホスト不在時に乗っ取れる穴（監査 S-A）を塞ぐ。
      const shopCode       = await storage.get('shopCode')
      const protectedStore = await room._isStoreProtected(shopCode)
      const authOk         = protectedStore
        ? await room._hostAuthOk(shopCode, getField(msg, 'authToken'))
        : false

      const others = room.state.getWebSockets().filter(w => w !== ws && isJoined(w))
      const sameDeviceHost  = others.some(w => {
        const a = attachmentOf(w)
        return getField(a, 'deviceId') === deviceId && !!getField(a, 'isHost')
      })
      const anyVerifiedHost = others.some(w => !!getField(attachmentOf(w), 'isHost'))

      if (canGrantHost({ protectedStore, authOk, isEmpty: others.length === 0, sameDeviceHost, anyVerifiedHost })) {
        const token = crypto.randomUUID()
        await storage.put('hostToken', token)
        isVerifiedHost = true
        newHostToken   = token
      } else {
        securityEvent('room_host_auth_failed', { shop: shopCode, reason: protectedStore ? (authOk ? 'host_present' : 'no_valid_token') : 'host_present' })
        sendRoomServerMsg(ws, { type: 'error', code: 'auth_failed' })
        ws.close(1008, 'Host authentication failed')
        return
      }
    }
    await storage.put('initialized', true)
  } else {
    // ゲストのみ: セッションアクティブチェック
    const isActive = await storage.get('isActive')
    if (!isActive) {
      sendRoomServerMsg(ws, { type: 'error', code: 'session_not_active' })
      ws.close(1008, 'Session not active')
      return
    }
    // まとめ役がゲストの受付を止めている（店のスタッフ＝ホストは入れる・2026-12-08）
    if (await storage.get('guestsClosed')) {
      sendRoomServerMsg(ws, { type: 'error', code: 'guests_closed' })
      ws.close(1008, 'Guests closed')
      return
    }
    // 招待リンク検証: 現在のセッションIDと一致する鍵を持つゲストのみ許可。
    // 古いURL（別セッションID）や鍵なし参加（店舗コード手入力）は拒否する。
    const sid = await storage.get('sessionId')
    if (sid) {
      const provided = String(getField(msg, 'joinSessionId') ?? '')
      if (provided !== sid) {
        sendRoomServerMsg(ws, { type: 'error', code: 'invalid_link' })
        ws.close(1008, 'Invalid invite link')
        return
      }
    }
  }

  const existingIds = new Set(
    room.state.getWebSockets()
      .filter(w => w !== ws && isJoined(w))
      .map(w => getField(attachmentOf(w), 'deviceId'))
      .filter(Boolean)
  )
  if (!existingIds.has(deviceId) && existingIds.size >= MAX_PARTICIPANTS) {
    sendRoomServerMsg(ws, { type: 'error', code: 'room_full' })
    ws.close(1008, 'Room full')
    return
  }

  // 端末名重複チェック（同じ deviceId のセッション復帰は除外）。
  // 同じ人（actorId が同じ＝オーナーのスマホと PC など）は同じ名前でよい（2026-10-14）
  if (deviceName) {
    const existingNames = new Set(
      room.state.getWebSockets()
        .filter(w => w !== ws && isJoined(w))
        .filter(w => getField(attachmentOf(w), 'deviceId') !== deviceId)
        .filter(w => !actorId || getField(attachmentOf(w), 'actorId') !== actorId)
        .map(w => getField(attachmentOf(w), 'deviceName'))
        .filter(Boolean)
    )
    if (existingNames.has(deviceName)) {
      sendRoomServerMsg(ws, { type: 'error', code: 'name_taken' })
      ws.close(1008, 'Name already taken')
      return
    }
  }

  // セッション復帰: 同じ deviceId の既存 WS を閉じる
  // close() の後 webSocketClose コールバックは非同期で発火するため、
  // その前に attachment を無効化して _getParticipants() からゾンビを即時除外する。
  for (const existingWs of room.state.getWebSockets()) {
    if (existingWs === ws) continue
    if (isJoined(existingWs) && getField(attachmentOf(existingWs), 'deviceId') === deviceId) {
      try {
        existingWs.serializeAttachment({ leftCleanly: true })  // deviceId を除去してゾンビを即時非表示
        existingWs.close(1000, 'Session recovered')
      } catch (_) { /* 閉じた接続 */ }
    }
  }

  // 金額を見られないスタッフがホストのときは、ホストにも単価を渡さない（段 2-3 の money）。
  // 判定はホストの join に毎回付く D1 トークン。ゲストはもとから単価を落としている。
  const noMoney = isVerifiedHost && !(await room._hostSeesMoney(await storage.get('shopCode'), getField(msg, 'authToken')))
  // 履歴に残す「誰が」。ログインしている人はその人の ID（端末やブラウザが変わっても1人）。
  // ログインしていないゲストは、同じセッションで同じ名前なら前と同じ ID を使い回す。
  // QR を読み直すたびに別のブラウザ（アプリ内ブラウザ等）で開かれ、端末 ID が変わるため（2026-10-30）
  const recordId = await room._recordIdFor({ deviceId, deviceName, actorId })
  ws.serializeAttachment({ joined: true, deviceId, deviceName, actorId: recordId, isHost: isVerifiedHost, ...(noMoney ? { noMoney: true } : {}) })

  // ここで読む値はこのルームが書いたもの（在庫などは物・メッセージは配列・版は数・セッションは文字）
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
  const participants = room._getParticipants()

  const joinedMsg: RoomJoinedMsg = {
    type: 'joined', inventory, orders, recountFlags, notes, config, participants, messages, auditLog,
    isSessionActive: isActive, sessionId, actorId: recordId, rev, guestsClosed,
    ...(newHostToken ? { hostToken: newHostToken } : {}),
  }
  // ゲストには単価を渡さない（S-G）。ホスト検証済みで金額を見られる人だけ全量。
  sendRoomServerMsg(ws, isVerifiedHost && !noMoney ? joinedMsg : stripPricesForGuest(joinedMsg))
  room._broadcast({ type: 'participants', list: room._getParticipants() }, ws)
}
