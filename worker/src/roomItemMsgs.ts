// ルームのメッセージ: 品目リストの設定・在庫・発注数・備考・再数の印（RoomDO._handleMessage から呼ぶ）
// 品目名をキーにする表は原型の無い物で読み書きする（ownTable・BUG-008）
import { MAX_INGREDIENT_LEN, MAX_DEVICE_NAME_LEN, MAX_UNIT_LEN, MAX_ORDER_QTY } from './constants.js'
import { sendRoomServerMsg } from '../../shared/wsMessage.js'
import type { RoomCore } from './roomCore.js'
import { attachmentOf, attText, actorOf, isHost, noMoney } from './roomPeers.js'
import { MAX_NOTE_LEN, normalizeConfig, keepImagesFromPrevious } from './roomConfig.js'
import { ownTable } from './ownTable.js'
import { getField, spreadOf } from './unknownField.js'

/** 品目リストの設定（ホストだけ）。保存して、ほかの端末へ配る（ゲストには単価を落とす・S-G） */
export async function onConfig(room: RoomCore, ws: WebSocket, msg: unknown): Promise<void> {
  if (!isHost(ws)) return
  if (!Array.isArray(getField(msg, 'order'))) return
  const prevCfg = await room.state.storage.get('config')
  const stored = keepImagesFromPrevious(normalizeConfig(msg), msg, prevCfg)   // 軸・非表示等を含む全フィールドを保存/中継
  // 金額を見られないホストの端末は単価を持っていない。送られた単価は採らず、前の値を残す
  if (noMoney(ws)) stored.prices = spreadOf(getField(prevCfg, 'prices'))
  await room.state.storage.put('config', stored)
  // ゲスト全員に品目リスト更新を通知（ゲストには prices を落とす・S-G）
  room._broadcastPriceAware({ type: 'config_update', ...stored }, ws)
}

/** 在庫の数を入れる（新しく・足す・上書き）。版を1つ進め、操作ログに残し、ほかの端末へ配る */
export async function onUpdate(room: RoomCore, ws: WebSocket, msg: unknown): Promise<void> {
  const ingredient = getField(msg, 'ingredient'), qty = getField(msg, 'qty'), unit = getField(msg, 'unit')
  const enteredBy = getField(msg, 'enteredBy'), isAdd = getField(msg, 'isAdd')
  if (!ingredient || typeof qty !== 'number') return
  if (String(ingredient).length > MAX_INGREDIENT_LEN) return

  const inventory = ownTable(await room.state.storage.get('inventory'))

  const prev = inventory[String(ingredient)]
  // 在庫の数はこのルームが数だけを書く（update・session_start が数を確かめてから書く）
  const prevQty = getField(prev, 'qty') ?? null
  let action
  if (prevQty === null) {
    action = 'new'
  } else if (isAdd) {
    action = 'add'
  } else {
    action = 'overwrite'
  }
  const delta = action === 'add' ? qty - Number(prevQty ?? 0) : qty

  const rev = await room._nextRev()
  inventory[String(ingredient)] = {
    qty,
    unit:      unit      ?? '',
    enteredBy: String(enteredBy ?? '').slice(0, MAX_DEVICE_NAME_LEN),
    updatedAt: Date.now(),
    rev,
  }

  const att = attachmentOf(ws) ?? {}
  const entry = await room._appendAudit({
    ingredient,
    action,
    delta,
    totalQty:    qty,
    unit:        unit ?? '',
    enteredBy:   String(enteredBy ?? '').slice(0, MAX_DEVICE_NAME_LEN),
    enteredById: actorOf(att),
  })

  await room.state.storage.put('inventory', inventory)

  // 参加している接続（ここに来るのはそれだけ）の deviceId は文字
  const deviceId = attText(att, 'deviceId') ?? ''
  room._broadcast({ type: 'audit_entry', entry })
  room._broadcast(
    { type: 'update', ingredient, qty, unit: unit ?? '', enteredBy: enteredBy ?? '', fromDeviceId: deviceId, rev },
    ws,
  )
  // 送った本人には update を返さないので、版だけ知らせる（SYNC-005）
  try { sendRoomServerMsg(ws, { type: 'rev', rev }) } catch (_) { /* 切れた接続には送らない */ }
}

/** 在庫の数を消す。有った品目だけ操作ログに残す */
export async function onRemove(room: RoomCore, ws: WebSocket, msg: unknown): Promise<void> {
  const ingredient = getField(msg, 'ingredient')
  if (!ingredient || String(ingredient).length > MAX_INGREDIENT_LEN) return

  const inventory = ownTable(await room.state.storage.get('inventory'))

  const prev = inventory[String(ingredient)]
  if (prev) {
    const att = attachmentOf(ws) ?? {}
    const entry = await room._appendAudit({
      ingredient,
      action:      'remove',
      delta:       -Number(getField(prev, 'qty') ?? 0),
      totalQty:    0,
      unit:        getField(prev, 'unit') ?? '',
      enteredBy:   getField(att, 'deviceName') ?? '',
      enteredById: actorOf(att),
    })
    room._broadcast({ type: 'audit_entry', entry })
  }

  Reflect.deleteProperty(inventory, String(ingredient))
  const rev = await room._nextRev()
  await room.state.storage.put('inventory', inventory)

  const deviceId = attText(attachmentOf(ws) ?? {}, 'deviceId') ?? ''
  room._broadcast({ type: 'remove', ingredient, fromDeviceId: deviceId, rev }, ws)
  try { sendRoomServerMsg(ws, { type: 'rev', rev }) } catch (_) { /* 切れた接続には送らない */ }
}

// ── 発注数の同期（発注ルーム専用・在庫の update とは別マップ 'orders'）──────
export async function onOrderUpdate(room: RoomCore, ws: WebSocket, msg: unknown): Promise<void> {
  const ingredient = getField(msg, 'ingredient'), orderQty = getField(msg, 'orderQty'), unit = getField(msg, 'unit')
  const lot = getField(msg, 'lot'), enteredBy = getField(msg, 'enteredBy')
  if (!ingredient || typeof orderQty !== 'number') return
  if (String(ingredient).length > MAX_INGREDIENT_LEN) return
  // 有限・上限ガード（R2-05）。0以下は「取り消し」で防御的に無視、Infinity/巨大値も弾く
  // （JSON化で null 化して壊れるのを防ぐ）。取り消しは order_remove を使う想定。
  if (!Number.isFinite(orderQty) || orderQty <= 0 || orderQty > MAX_ORDER_QTY) return

  const orders = ownTable(await room.state.storage.get('orders'))

  const att      = attachmentOf(ws) ?? {}
  const cleanBy  = String(enteredBy ?? getField(att, 'deviceName') ?? '').slice(0, MAX_DEVICE_NAME_LEN)
  const cleanUnit = String(unit ?? '').slice(0, MAX_UNIT_LEN)
  const cleanLot  = Number.isFinite(Number(lot)) && Number(lot) > 0 ? Number(lot) : 1

  orders[String(ingredient)] = {
    orderQty,
    unit:        cleanUnit,
    lot:         cleanLot,
    enteredBy:   cleanBy,
    enteredById: actorOf(att),
    updatedAt:   Date.now(),
  }

  const entry = await room._appendAudit({
    ingredient,
    action:      'order_set',
    delta:       0,
    totalQty:    orderQty,
    unit:        cleanUnit,
    enteredBy:   cleanBy,
    enteredById: actorOf(att),
  })

  await room.state.storage.put('orders', orders)

  room._broadcast({ type: 'audit_entry', entry })
  room._broadcast(
    { type: 'order_update', ingredient, orderQty, unit: cleanUnit, lot: cleanLot, enteredBy: cleanBy, fromDeviceId: attText(att, 'deviceId') ?? '' },
    ws,
  )
}

export async function onOrderRemove(room: RoomCore, ws: WebSocket, msg: unknown): Promise<void> {
  const ingredient = getField(msg, 'ingredient')
  if (!ingredient || String(ingredient).length > MAX_INGREDIENT_LEN) return

  const orders = ownTable(await room.state.storage.get('orders'))

  const att  = attachmentOf(ws) ?? {}
  const prev = orders[String(ingredient)]
  if (prev) {
    const entry = await room._appendAudit({
      ingredient,
      action:      'order_clear',
      delta:       0,
      totalQty:    0,
      unit:        getField(prev, 'unit') ?? '',
      enteredBy:   getField(att, 'deviceName') ?? '',
      enteredById: actorOf(att),
    })
    room._broadcast({ type: 'audit_entry', entry })
    Reflect.deleteProperty(orders, String(ingredient))
    await room.state.storage.put('orders', orders)
  }

  room._broadcast({ type: 'order_remove', ingredient, fromDeviceId: attText(att, 'deviceId') ?? '' }, ws)
}

/** 品目の備考。空文字は消す。ほかの端末へ同じ形で配る */
export async function onNote(room: RoomCore, ws: WebSocket, msg: unknown): Promise<void> {
  const ingredient = String(getField(msg, 'ingredient') ?? '')
  if (!ingredient || ingredient.length > MAX_INGREDIENT_LEN) return
  const att  = attachmentOf(ws) ?? {}
  const text = String(getField(msg, 'text') ?? '').trim().slice(0, MAX_NOTE_LEN)
  const at   = Date.now()
  const by   = String(getField(att, 'deviceName') ?? '').slice(0, MAX_DEVICE_NAME_LEN)
  const notes = ownTable(await room.state.storage.get('notes'))
  if (text) notes[ingredient] = { text, by, at }
  else      Reflect.deleteProperty(notes, ingredient)
  await room.state.storage.put('notes', notes)
  room._broadcast({ type: 'note', ingredient, text, by, at, fromDeviceId: attText(att, 'deviceId') ?? '' }, ws)
}

/** 再数の印を付ける・外す。状態が変わったときだけ操作ログに残す */
export async function onRecountFlag(room: RoomCore, ws: WebSocket, msg: unknown): Promise<void> {
  const ingredient = String(getField(msg, 'ingredient') ?? '')
  if (!ingredient || ingredient.length > MAX_INGREDIENT_LEN) return
  const on  = !!getField(msg, 'on')
  const att = attachmentOf(ws) ?? {}
  const fromDeviceId = attText(att, 'deviceId') ?? ''

  const flags = ownTable(await room.state.storage.get('recountFlags'))
  const was   = !!flags[ingredient]
  // 状態変化なし（ホスト再接続時の再送など）: 監査ログは増やさず同期のみ
  if (on === was) {
    room._broadcast({ type: 'recount_flag', ingredient, on, fromDeviceId }, ws)
    return
  }

  const at = Date.now()
  const enteredBy = String(getField(att, 'deviceName') ?? '').slice(0, MAX_DEVICE_NAME_LEN)
  if (on) flags[ingredient] = { by: enteredBy, at }
  else    Reflect.deleteProperty(flags, ingredient)

  const inventory = ownTable(await room.state.storage.get('inventory'))
  const cur       = inventory[ingredient]
  await room._appendAudit({
    ingredient,
    action:      on ? 'flag_recount' : 'unflag_recount',
    delta:       0,
    totalQty:    getField(cur, 'qty') ?? 0,
    unit:        getField(cur, 'unit') ?? '',
    enteredBy,
    enteredById: actorOf(att),
    timestamp:   at,
  }).then(entry => {
    room._broadcast({ type: 'audit_entry', entry })
    return entry
  }).then(async () => {
    await room.state.storage.put('recountFlags', flags)
  })
  room._broadcast({ type: 'recount_flag', ingredient, on, enteredBy, at, fromDeviceId }, ws)
}
