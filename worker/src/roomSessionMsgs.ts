// ルームのメッセージ: 参加者の出入り・完了・名前、ゲストの受付、解散、棚卸の始まりと終わり（RoomDO._handleMessage から呼ぶ）
import { MAX_TOKEN_LEN, MAX_DEVICE_ID_LEN, MAX_DEVICE_NAME_LEN, MAX_UNIT_LEN, MAX_ORDER_QTY } from './constants.js'
import { sendRoomServerMsg } from '../../shared/wsMessage.js'
import type { RoomCore } from './roomCore.js'
import { attachmentOf, attText, isHost, noMoney, sameDevice } from './roomPeers.js'
import { GUEST_ACTORS_KEY, REV_KEY } from './roomAudit.js'
import { normNotes, normalizeConfig, keepImagesFromPrevious } from './roomConfig.js'
import { closeStaleTabs } from './roomTabs.js'
import { clampClientMs } from './workerUtils.js'
import { ownTable } from './ownTable.js'
import { getField, setField, spreadOf, entriesOf } from './unknownField.js'

/** 済み・名前は端末のもの。同じ端末の別のタブの接続にも付ける */
function _markDevice(room: RoomCore, ws: WebSocket, mark: { isDone: boolean } | { deviceName: string }): void {
  for (const w of sameDevice(room.state.getWebSockets(), ws)) {
    try { w.serializeAttachment({ ...spreadOf(attachmentOf(w)), ...mark }) } catch { /* 閉じた接続 */ }
  }
}

export async function onLeave(room: RoomCore, ws: WebSocket, _msg: unknown): Promise<void> {
  // クリーン退出フラグを立て、webSocketClose での二重ブロードキャストを防ぐ
  // joined/deviceId も除去し、このメッセージ以降の操作・受信を即時停止する。
  closeStaleTabs(room, ws)   // 切れたまま残った同じ端末の接続で、退いた人が残って見えないように
  ws.serializeAttachment({ leftCleanly: true })
  // 退出を即時通知: TCP クローズ検出を待たず参加者リストを更新してブロードキャスト
  room._broadcast({ type: 'participants', list: room._getParticipants() }, ws)
}

export async function onDone(room: RoomCore, ws: WebSocket, msg: unknown): Promise<void> {
  const att = attachmentOf(ws) ?? {}
  const isFinal = !!(getField(msg, 'isFinal') ?? false)
  if (!isFinal) {
    _markDevice(room, ws, { isDone: true })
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
  _markDevice(room, ws, { isDone: false })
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
      try { sendRoomServerMsg(w, { type: 'guests_closed' }) } catch { /* 切れた接続には送らない */ }
      try { w.serializeAttachment({ ...spreadOf(a), joined: false, leftCleanly: true }) } catch { /* 閉じた接続 */ }
      try { w.close(1000, 'Guests closed') } catch { /* 閉じた接続 */ }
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
    try { w.close(1000, 'Room dissolved') } catch { /* 閉じた接続 */ }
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
  _markDevice(room, ws, { deviceName: newName })
  room._broadcast({ type: 'participants', list: room._getParticipants() })
}

// ── セッション管理 ────────────────────────────────────────────────────
type Table = Record<string, unknown>
interface SessionState { inventory: Table, orders: Table, recountFlags: Table, notes: Table, config: Table | null }

/** ホストが送った在庫（数のある品目だけ。品目名の長さ・時刻を守る） */
function _cleanInv(inv: unknown, now: number): Table {
  const out: Table = ownTable()
  if (!inv || typeof inv !== 'object') return out
  for (const [k, v] of entriesOf(inv)) {
    const qty = getField(v, 'qty')
    if (typeof qty !== 'number' || String(k).length > 200) continue
    out[k] = {
      qty,
      unit:      String(getField(v, 'unit')      ?? '').slice(0, MAX_UNIT_LEN),
      enteredBy: String(getField(v, 'enteredBy') ?? '').slice(0, MAX_DEVICE_NAME_LEN),
      updatedAt: clampClientMs(getField(v, 'updatedAt'), now),
    }
  }
  return out
}

const _validOrderQty = (q: unknown): q is number => typeof q === 'number' && Number.isFinite(q) && q > 0 && q <= MAX_ORDER_QTY

/** 発注数（発注ルームのみ送られてくる。棚卸は undefined → 空のまま） */
function _cleanOrders(orders: unknown, now: number): Table {
  const out: Table = ownTable()
  if (!orders || typeof orders !== 'object') return out
  for (const [k, v] of entriesOf(orders)) {
    const orderQty = getField(v, 'orderQty')
    if (!_validOrderQty(orderQty) || String(k).length > 200) continue
    const lot = Number(getField(v, 'lot'))
    out[k] = {
      orderQty,
      unit:        String(getField(v, 'unit') ?? '').slice(0, MAX_UNIT_LEN),
      lot:         Number.isFinite(lot) && lot > 0 ? lot : 1,
      enteredBy:   String(getField(v, 'enteredBy') ?? '').slice(0, MAX_DEVICE_NAME_LEN),
      enteredById: String(getField(v, 'enteredById') ?? '').slice(0, MAX_DEVICE_ID_LEN),
      updatedAt:   clampClientMs(getField(v, 'updatedAt'), now),
    }
  }
  return out
}

/** 数え直しの印 */
function _cleanFlags(flags: unknown, now: number): Table {
  const out: Table = ownTable()
  if (!flags || typeof flags !== 'object') return out
  for (const [k, v] of entriesOf(flags)) {
    if (String(k).length > 200) continue
    out[k] = { by: String(getField(v, 'by') ?? '').slice(0, MAX_DEVICE_NAME_LEN), at: clampClientMs(getField(v, 'at'), now) }
  }
  return out
}

/** 新規セッション: 全員の完了フラグを戻し、ホストが送った在庫・フラグ・品目リストを保存する（puts に足す） */
async function _startNew(room: RoomCore, ws: WebSocket, msg: unknown, puts: Promise<unknown>[]): Promise<SessionState> {
  const storage = room.state.storage
  for (const existingWs of room.state.getWebSockets()) {
    const a = attachmentOf(existingWs)
    if (getField(a, 'isDone')) existingWs.serializeAttachment({ ...spreadOf(a), isDone: false })
  }
  const now = Date.now()
  const inventory = _cleanInv(getField(msg, 'inventory'), now)
  const rev = await room._nextRev()
  for (const v of Object.values(inventory)) setField(v, 'rev', rev)
  puts.push(storage.put('inventory', inventory))
  puts.push(room._clearAudit())
  puts.push(storage.delete(GUEST_ACTORS_KEY))
  const notes = normNotes(getField(msg, 'notes'))
  puts.push(storage.put('notes', notes))
  const orders = _cleanOrders(getField(msg, 'orders'), now)
  puts.push(storage.put('orders', orders))
  const recountFlags = _cleanFlags(getField(msg, 'recountFlags'), now)
  puts.push(storage.put('recountFlags', recountFlags))
  let config: Table | null = null
  const c = getField(msg, 'config')
  const order = getField(c, 'order')
  if (c && Array.isArray(order) && order.length > 0) {
    const prevCfg = await storage.get('config')
    config = keepImagesFromPrevious(normalizeConfig(c), c, prevCfg)   // 軸・非表示等を含む全フィールド
    if (noMoney(ws)) config.prices = spreadOf(getField(prevCfg, 'prices'))   // 単価は前の値（上の config と同じ）
    puts.push(storage.put('config', config))
  }
  return { inventory, orders, recountFlags, notes, config }
}

/** 再開セッション: 既存の在庫・発注数・フラグ・品目リストを配る用に読む（このルームが物で書いた値） */
async function _resumeState(storage: DurableObjectStorage): Promise<SessionState> {
  const [inventory, orders, recountFlags, config, notes] = await Promise.all([
    storage.get<Table>('inventory').then(v => v ?? {}),
    storage.get<Table>('orders').then(v => v ?? {}),
    storage.get<Table>('recountFlags').then(v => v ?? {}),
    storage.get<Table>('config').then(v => v ?? null),
    storage.get<Table>('notes').then(v => v ?? {}),
  ])
  return { inventory, orders, recountFlags, notes, config }
}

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
  const state = isResume ? await _resumeState(storage) : await _startNew(room, ws, msg, puts)

  await Promise.all(puts)
  // session_started に在庫・発注数・フラグ・品目リストを同梱する
  // → 既接続ゲストが新セッション開始時に完全な状態へ同期できる（ゲストには prices を落とす・S-G）
  room._broadcastPriceAware({
    type:         'session_started',
    sessionId:    newId,
    rev:          (await storage.get<number>(REV_KEY)) ?? 0,
    inventory:    state.inventory,
    orders:       state.orders,
    recountFlags: state.recountFlags,
    notes:        state.notes,
    ...(state.config ? { config: state.config } : {}),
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
