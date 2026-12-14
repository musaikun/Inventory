// ルームのメッセージ: 参加者の出入り・完了・名前、ゲストの受付、解散、棚卸の始まりと終わり（RoomDO._handleMessage から呼ぶ）
import { MAX_TOKEN_LEN, MAX_DEVICE_ID_LEN, MAX_DEVICE_NAME_LEN, MAX_UNIT_LEN, MAX_ORDER_QTY } from './constants.js'
import { sendRoomServerMsg } from '../../shared/wsMessage.js'
import type { RoomCore } from './roomCore.js'
import { attachmentOf, attText, isHost, noMoney } from './roomPeers.js'
import { GUEST_ACTORS_KEY, REV_KEY } from './roomAudit.js'
import { normNotes, normalizeConfig, keepImagesFromPrevious } from './roomConfig.js'
import { clampClientMs } from './workerUtils.js'
import { ownTable } from './ownTable.js'
import { getField, setField, spreadOf, entriesOf } from './unknownField.js'

export async function onLeave(room: RoomCore, ws: WebSocket, _msg: unknown): Promise<void> {
  // クリーン退出フラグを立て、webSocketClose での二重ブロードキャストを防ぐ
  // joined/deviceId も除去し、このメッセージ以降の操作・受信を即時停止する。
  ws.serializeAttachment({ leftCleanly: true })
  // 退出を即時通知: TCP クローズ検出を待たず参加者リストを更新してブロードキャスト
  room._broadcast({ type: 'participants', list: room._getParticipants() }, ws)
}

export async function onDone(room: RoomCore, ws: WebSocket, msg: unknown): Promise<void> {
  const att = attachmentOf(ws) ?? {}
  const isFinal = !!(getField(msg, 'isFinal') ?? false)
  if (!isFinal) {
    ws.serializeAttachment({ ...spreadOf(att), isDone: true })
  }
  // 参加している接続の deviceName・deviceId は join・rename が文字で書く
  room._broadcast({
    type:         'done',
    deviceName:   attText(att, 'deviceName') ?? '名前未設定',
    fromDeviceId: attText(att, 'deviceId')   ?? '',
    isFinal,
  })
  if (!isFinal) {
    room._broadcast({ type: 'participants', list: room._getParticipants() })
  }
}

export async function onUndone(room: RoomCore, ws: WebSocket, _msg: unknown): Promise<void> {
  const att = attachmentOf(ws) ?? {}
  ws.serializeAttachment({ ...spreadOf(att), isDone: false })
  room._broadcast({ type: 'participants', list: room._getParticipants() })
  // undone は participants ブロードキャストで全員の状態が反映されるため追加メッセージ不要
}

// ゲストの受付を止める／再開する（ホストだけ）。止めると入っているゲストも外す。
// ルームは残し、店のスタッフ（ホスト）は続けられる（「受付終了」で解散していたのをやめた・2026-12-08）
export async function onGuestsClosed(room: RoomCore, ws: WebSocket, msg: unknown): Promise<void> {
  if (!isHost(ws)) return
  const closed = !!getField(msg, 'closed')
  await room.state.storage.put('guestsClosed', closed)
  if (closed) {
    for (const w of room.state.getWebSockets()) {
      const a = attachmentOf(w)
      if (!getField(a, 'joined') || getField(a, 'isHost')) continue
      try { sendRoomServerMsg(w, { type: 'guests_closed' }) } catch (_) { /* 切れた接続には送らない */ }
      try { w.serializeAttachment({ ...spreadOf(a), joined: false, leftCleanly: true }) } catch (_) { /* 閉じた接続 */ }
      try { w.close(1000, 'Guests closed') } catch (_) { /* 閉じた接続 */ }
    }
  }
  room._broadcast({ type: 'guests_state', closed })
  room._broadcast({ type: 'participants', list: room._getParticipants() })
}

export async function onDissolve(room: RoomCore, ws: WebSocket, _msg: unknown): Promise<void> {
  if (!isHost(ws)) return
  room._broadcast({ type: 'dissolved' }, ws)
  await room._flushD1()   // 消す前に操作ログを D1 へ書き切る（REC-002）
  await room.state.storage.deleteAll()
  for (const w of room.state.getWebSockets()) {
    try { w.close(1000, 'Room dissolved') } catch (_) { /* 閉じた接続 */ }
  }
}

export async function onRename(room: RoomCore, ws: WebSocket, msg: unknown): Promise<void> {
  const newName = String(getField(msg, 'deviceName') ?? '').slice(0, MAX_DEVICE_NAME_LEN)
  if (newName) {
    const myActor = getField(attachmentOf(ws), 'actorId')
    const existingNames = new Set(
      room.state.getWebSockets()
        .filter(w => w !== ws)
        .filter(w => !myActor || getField(attachmentOf(w), 'actorId') !== myActor)
        .map(w => getField(attachmentOf(w), 'deviceName'))
        .filter(Boolean)
    )
    if (existingNames.has(newName)) {
      sendRoomServerMsg(ws, { type: 'error', code: 'name_taken', context: 'rename' })
      return
    }
  }
  const att = attachmentOf(ws) ?? {}
  ws.serializeAttachment({ ...spreadOf(att), deviceName: newName })
  room._broadcast({ type: 'participants', list: room._getParticipants() })
}

// ── セッション管理 ────────────────────────────────────────────────────
export async function onSessionStart(room: RoomCore, ws: WebSocket, msg: unknown): Promise<void> {
  if (!isHost(ws)) return
  const storage = room.state.storage
  const newId  = String(getField(msg, 'sessionId') ?? '').slice(0, MAX_TOKEN_LEN)
  const prevId = (await storage.get('sessionId')) ?? ''
  const isResume = !!(newId && newId === prevId)

  const puts: Promise<unknown>[] = [
    storage.put('isActive',  true),
    storage.put('sessionId', newId),
  ]
  // 新しいセッションでは、ゲストの受付を開け直す（前の棚卸で止めたまま残さない）
  if (!isResume) puts.push(storage.delete('guestsClosed'))

  // 在庫・発注数・印・備考・設定はこのルームが物で書く
  let broadcastInv: Record<string, unknown>    = ownTable()
  let broadcastOrders: Record<string, unknown> = ownTable()
  let broadcastFlags: Record<string, unknown>  = ownTable()
  let broadcastCfg: Record<string, unknown> | null = null
  let broadcastNotes: Record<string, unknown>  = {}

  if (!isResume) {
    // 新規セッション: 全員の完了フラグをリセット
    for (const existingWs of room.state.getWebSockets()) {
      const a = attachmentOf(existingWs)
      if (getField(a, 'isDone')) existingWs.serializeAttachment({ ...spreadOf(a), isDone: false })
    }
    // ホストが送った在庫・フラグ・品目リストを原子的に保存
    const now = Date.now()
    const inv = getField(msg, 'inventory')
    if (inv && typeof inv === 'object') {
      for (const [k, v] of entriesOf(inv)) {
        const qty = getField(v, 'qty')
        if (typeof qty === 'number' && String(k).length <= 200) {
          broadcastInv[k] = {
            qty,
            unit:      String(getField(v, 'unit')      ?? '').slice(0, MAX_UNIT_LEN),
            enteredBy: String(getField(v, 'enteredBy') ?? '').slice(0, MAX_DEVICE_NAME_LEN),
            updatedAt: clampClientMs(getField(v, 'updatedAt'), now),
          }
        }
      }
    }
    const rev = await room._nextRev()
    for (const v of Object.values(broadcastInv)) setField(v, 'rev', rev)
    puts.push(storage.put('inventory', broadcastInv))
    puts.push(room._clearAudit())
    puts.push(storage.delete(GUEST_ACTORS_KEY))
    broadcastNotes = normNotes(getField(msg, 'notes'))
    puts.push(storage.put('notes', broadcastNotes))

    // 発注数（発注ルームのみ送られてくる。棚卸は undefined → 空のまま）
    const orders = getField(msg, 'orders')
    if (orders && typeof orders === 'object') {
      for (const [k, v] of entriesOf(orders)) {
        const orderQty = getField(v, 'orderQty')
        if (typeof orderQty === 'number' && Number.isFinite(orderQty) && orderQty > 0 && orderQty <= MAX_ORDER_QTY && String(k).length <= 200) {
          const lot = getField(v, 'lot')
          broadcastOrders[k] = {
            orderQty,
            unit:        String(getField(v, 'unit') ?? '').slice(0, MAX_UNIT_LEN),
            lot:         Number.isFinite(Number(lot)) && Number(lot) > 0 ? Number(lot) : 1,
            enteredBy:   String(getField(v, 'enteredBy') ?? '').slice(0, MAX_DEVICE_NAME_LEN),
            enteredById: String(getField(v, 'enteredById') ?? '').slice(0, MAX_DEVICE_ID_LEN),
            updatedAt:   clampClientMs(getField(v, 'updatedAt'), now),
          }
        }
      }
    }
    puts.push(storage.put('orders', broadcastOrders))

    const flags = getField(msg, 'recountFlags')
    if (flags && typeof flags === 'object') {
      for (const [k, v] of entriesOf(flags)) {
        if (String(k).length <= 200) {
          broadcastFlags[k] = {
            by: String(getField(v, 'by') ?? '').slice(0, MAX_DEVICE_NAME_LEN),
            at: clampClientMs(getField(v, 'at'), now),
          }
        }
      }
    }
    puts.push(storage.put('recountFlags', broadcastFlags))

    const c = getField(msg, 'config')
    const order = getField(c, 'order')
    if (c && Array.isArray(order) && order.length > 0) {
      const prevCfg = await storage.get('config')
      const cfg = keepImagesFromPrevious(normalizeConfig(c), c, prevCfg)   // 軸・非表示等を含む全フィールド
      if (noMoney(ws)) cfg.prices = spreadOf(getField(prevCfg, 'prices'))   // 単価は前の値（上の config と同じ）
      broadcastCfg = cfg
      puts.push(storage.put('config', broadcastCfg))
    }
  } else {
    // 再開セッション: 既存の在庫・発注数・フラグ・品目リストをブロードキャスト用に読み込む
    ;[broadcastInv, broadcastOrders, broadcastFlags, broadcastCfg, broadcastNotes] = await Promise.all([
      storage.get<Record<string, unknown>>('inventory').then(v => v ?? {}),
      storage.get<Record<string, unknown>>('orders').then(v => v ?? {}),
      storage.get<Record<string, unknown>>('recountFlags').then(v => v ?? {}),
      storage.get<Record<string, unknown>>('config').then(v => v ?? null),
      storage.get<Record<string, unknown>>('notes').then(v => v ?? {}),
    ])
  }

  await Promise.all(puts)
  // session_started に在庫・発注数・フラグ・品目リストを同梱する
  // → 既接続ゲストが新セッション開始時に完全な状態へ同期できる（ゲストには prices を落とす・S-G）
  room._broadcastPriceAware({
    type:         'session_started',
    sessionId:    newId,
    rev:          (await storage.get<number>(REV_KEY)) ?? 0,
    inventory:    broadcastInv,
    orders:       broadcastOrders,
    recountFlags: broadcastFlags,
    notes:        broadcastNotes,
    ...(broadcastCfg ? { config: broadcastCfg } : {}),
  })
}

export async function onSessionEnd(room: RoomCore, ws: WebSocket, msg: unknown): Promise<void> {
  if (!isHost(ws)) return
  const status    = getField(msg, 'status') === 'completed' ? 'completed' : 'incomplete'
  const sessionId = (await room.state.storage.get('sessionId')) ?? ''
  const inventory = ownTable(await room.state.storage.get('inventory'))
  const itemCount = Object.keys(inventory).length
  await room.state.storage.put('isActive', false)
  room._broadcast({ type: 'session_ended', status, sessionId, itemCount })
}
