// ルームのメッセージ: 品目リストの設定・在庫・発注数・備考・再数の印（RoomDO._handleMessage から呼ぶ）
// 品目名をキーにする表は原型の無い物で読み書きする（ownTable・BUG-008）
import { MAX_INGREDIENT_LEN, MAX_DEVICE_NAME_LEN, MAX_UNIT_LEN, MAX_ORDER_QTY, MAX_TOKEN_LEN, MAX_APPLIED_CHANGES } from './constants.js'
import { sendRoomServerMsg } from '../../shared/wsMessage.js'
import type { RoomCore } from './roomCore.js'
import { attachmentOf, actorOf, isHost, noMoney, senderOf } from './roomPeers.js'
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

// ── 受けた変更の id（SYNC-006）。端末は返事が来るまで送り直すので、同じ id は2回当てない ──
const APPLIED_KEY = 'applied'
/** 受けた変更の [id, 版]。このルームだけが書く */
export async function readApplied(storage: DurableObjectStorage): Promise<[string, number][]> {
  return (await storage.get<[string, number][]>(APPLIED_KEY)) ?? []
}
const _changeId = (msg: unknown): string => {
  const id = getField(msg, 'id')
  return typeof id === 'string' && id.length <= MAX_TOKEN_LEN ? id : ''
}
export const isChangeWithId = (type: string, msg: unknown): boolean => (type === 'update' || type === 'remove') && !!_changeId(msg)

/** 送った本人へ返事をする。版（SYNC-005）と、受けた変更の id */
function _ack(ws: WebSocket, rev: number, id: string): void {
  try { sendRoomServerMsg(ws, { type: 'rev', rev, ...(id ? { id } : {}) }) } catch { /* 切れた接続には送らない */ }
}
/** もう受けた変更・受けられない変更なら、返事だけして true（返事をしないと端末は送り続ける） */
async function _skipChange(room: RoomCore, ws: WebSocket, id: string, valid: boolean): Promise<boolean> {
  if (!id) return !valid
  const done = (await readApplied(room.state.storage)).find(([x]) => x === id)
  if (valid && !done) return false
  _ack(ws, done?.[1] ?? 0, id)
  return true
}
/** 在庫と、受けた変更の id を一緒に書く */
async function _saveInventory(room: RoomCore, inventory: Record<string, unknown>, id: string, rev: number): Promise<void> {
  const storage = room.state.storage
  if (!id) { await storage.put('inventory', inventory); return }
  const applied = [...await readApplied(storage), [id, rev]].slice(-MAX_APPLIED_CHANGES)
  await Promise.all([storage.put('inventory', inventory), storage.put(APPLIED_KEY, applied)])
}

/** 在庫の数を入れる（新しく・足す・上書き）。版を1つ進め、操作ログに残し、ほかの端末へ配る */
export async function onUpdate(room: RoomCore, ws: WebSocket, msg: unknown): Promise<void> {
  const ingredient = getField(msg, 'ingredient'), qty = getField(msg, 'qty'), unit = getField(msg, 'unit')
  const enteredBy = getField(msg, 'enteredBy'), isAdd = getField(msg, 'isAdd'), id = _changeId(msg)
  const valid = !!ingredient && typeof qty === 'number' && String(ingredient).length <= MAX_INGREDIENT_LEN
  if (await _skipChange(room, ws, id, valid) || typeof qty !== 'number') return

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

  const rev = await room._nextRev(), at = Date.now()
  inventory[String(ingredient)] = {
    qty,
    unit:      unit      ?? '',
    enteredBy: String(enteredBy ?? '').slice(0, MAX_DEVICE_NAME_LEN),
    updatedAt: at,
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

  await _saveInventory(room, inventory, id, rev)

  room._broadcast({ type: 'audit_entry', entry })
  room._broadcast(
    { type: 'update', ingredient, qty, unit: unit ?? '', enteredBy: enteredBy ?? '', ...senderOf(att), rev, at, ...(id ? { id } : {}) },
    ws,
  )
  _ack(ws, rev, id)   // 送った本人には update を返さない
}

/** 在庫の数を消す。有った品目だけ操作ログに残す */
export async function onRemove(room: RoomCore, ws: WebSocket, msg: unknown): Promise<void> {
  const ingredient = getField(msg, 'ingredient'), id = _changeId(msg)
  if (await _skipChange(room, ws, id, !!ingredient && String(ingredient).length <= MAX_INGREDIENT_LEN)) return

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
  await _saveInventory(room, inventory, id, rev)

  room._broadcast({ type: 'remove', ingredient, ...senderOf(attachmentOf(ws)), rev, at: Date.now(), ...(id ? { id } : {}) }, ws)
  _ack(ws, rev, id)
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
    { type: 'order_update', ingredient, orderQty, unit: cleanUnit, lot: cleanLot, enteredBy: cleanBy, ...senderOf(att) },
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

  room._broadcast({ type: 'order_remove', ingredient, ...senderOf(att) }, ws)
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
  room._broadcast({ type: 'note', ingredient, text, by, at, ...senderOf(att) }, ws)
}

/** 再数の印を付ける・外す。状態が変わったときだけ操作ログに残す */
export async function onRecountFlag(room: RoomCore, ws: WebSocket, msg: unknown): Promise<void> {
  const ingredient = String(getField(msg, 'ingredient') ?? '')
  if (!ingredient || ingredient.length > MAX_INGREDIENT_LEN) return
  const on  = !!getField(msg, 'on')
  const att = attachmentOf(ws) ?? {}
  const from = senderOf(att)

  const flags = ownTable(await room.state.storage.get('recountFlags'))
  const was   = !!flags[ingredient]
  // 状態変化なし（ホスト再接続時の再送など）: 監査ログは増やさず同期のみ
  if (on === was) {
    room._broadcast({ type: 'recount_flag', ingredient, on, ...from }, ws)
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
  room._broadcast({ type: 'recount_flag', ingredient, on, enteredBy, at, ...from }, ws)
}
