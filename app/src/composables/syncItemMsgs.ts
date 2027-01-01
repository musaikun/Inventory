// ルームから届いた、品目ごとのメッセージの処理（REF-001 で useSync.js の _handleMessage から移した）。
// 在庫・発注・備考・再数の印・競合・品目の追加申請。数・単位・入れた人はルームから届いた値なので unknown のまま画面へ渡す。
// 品目名が文字でないメッセージは useSync が先に捨てている（ここでも文字に絞る）。
import type { ReceivedRoomServerMsg } from '../../../shared/wsMessage.js'
import { TAB_ID } from '../utils/tabId.js'
import { deviceId, deviceName } from './useDeviceId.js'
import { state } from './syncState.js'
import { noteRev, ackChange, isUnsent, forgetChange } from './syncOutbox.js'
import { hooks } from './syncHooks.js'
import { isRecord } from './configShape.js'
import { classifyIncomingUpdate } from './syncMerge.js'
import type { MergeEntry } from './syncMerge.js'
import { lockedIngredients, putConflict, addConflictIfAbsent, publishConflicts, setLocks, endWaiting, isAnswered, isNewNotice } from './syncConflicts.js'
import { syncConflictLock, withdrawConflict, askHost, pendingItemRequests } from './syncSend.js'
import type { ItemAddRequest } from './syncHooks.js'

type Msg<T extends ReceivedRoomServerMsg['type']> = Extract<ReceivedRoomServerMsg, { type: T }>

/** ルームへ送り返す名前・単位は文字だけ（RoomClientMsg の conflict_notify。文字でなければ空） */
export const textOf = (v: unknown): string => (typeof v === 'string' ? v : '')

/** このタブが送ったものか。タブの印が無ければ（古い Worker）端末で見る。同じ端末の別のタブの分は受ける */
const _isMine = (msg: { fromDeviceId?: unknown, fromTabId?: unknown }): boolean =>
  (msg.fromTabId ? msg.fromTabId === TAB_ID : msg.fromDeviceId === deviceId)
/** ルームが受けた時刻（古い Worker は付けない。無ければ受けた側が今の時刻を付ける） */
const _at = (v: unknown): number | undefined => (typeof v === 'number' && Number.isFinite(v) ? v : undefined)

/** 端末の在庫の1品目（画面が持つ値。比べるのと競合の知らせに使う項目） */
type LocalEntry = MergeEntry & { enteredBy?: unknown }
const _entry = (v: unknown): LocalEntry => (isRecord(v) ? v : {})

/** 届いた値を当てる。local を渡すと「自分の値を上書きされた」として、渡さなければ他の人の値として知らせる */
function _apply(ingredient: string, msg: Msg<'update'>, local?: unknown): void {
  const unit = msg.unit ?? '', by = msg.enteredBy ?? ''
  if (local === undefined) hooks.onRemoteUpdate?.(ingredient, msg.qty, unit, by)
  else hooks.onConflict?.(ingredient, msg.qty, unit, by, local)
  hooks.onItemUpdate?.(ingredient, msg.qty, unit, by, _at(msg.at))
  withdrawConflict(ingredient)
}

/** 同時に入れた（競合）。ホストは自分のキューへ、ゲストはホストへ知らせて品目を止める */
function _onConflict(ingredient: string, msg: Msg<'update'>, local: unknown, entry: LocalEntry): void {
  if (state.mode === 'hosting') {
    // ホスト: 自分が競合を検知 → キューに積む（既存エントリは上書き）
    putConflict({ ingredient, remoteQty: msg.qty, remoteUnit: msg.unit ?? '', remoteBy: msg.enteredBy ?? '', local })
    publishConflicts()
    syncConflictLock()
    hooks.onConflictNotify?.(ingredient, msg.enteredBy ?? '')
    return
  }
  // ゲスト: ローカルキューには積まずホストへ通知（qty付き）
  // ホストからの conflict_lock を待たず即座にロックして変更を阻止
  askHost(ingredient, {
    fromName: textOf(entry.enteredBy) || deviceName.value || '',
    guest: { qty: entry.qty, unit: textOf(entry.unit) }, host: { qty: msg.qty, unit: textOf(msg.unit) },
  }, msg.rev)
}

export function onUpdate(msg: Msg<'update'>): void {
  noteRev(msg.rev)
  const ingredient = msg.ingredient
  if (typeof ingredient !== 'string') return
  if (_isMine(msg)) return
  if (msg.fromDeviceId === deviceId) {
    ackChange(msg.id)
    if (isUnsent(ingredient)) return   // その後にこの端末で変えた分がまだ届いていない。そちらが後から当たる
    // 同じ端末の別のタブ（同じ人）。競合にも知らせにもせず、ルームの順のまま当てる
    hooks.onItemUpdate?.(ingredient, msg.qty, msg.unit ?? '', msg.enteredBy ?? '', _at(msg.at))
    return
  }
  const local = hooks.getInventory?.()?.[ingredient]
  if (!local && isUnsent(ingredient)) return   // 「未入力に戻した」がまだ届いていない
  if (!local) {
    // 自分が未入力の品目: 通常更新
    _apply(ingredient, msg)
    return
  }
  if (state.mode !== 'hosting' && lockedIngredients.has(ingredient)) {
    if (isUnsent(ingredient)) return   // 答えではない。自分の変更がまだ届いていないので、ルームではそちらが後に当たる
    // ゲスト: 競合中（ホストの解決待ち）の品目に届いた値は、ホストが選んだ解決。新しい競合にせず当てる。
    // 競合中の品目は他の端末からは変えられない（App で止めている）ので、届くのはホストの解決だけ。
    // 以前は自分の入力から3秒以内（CONFLICT_WINDOW_MS）に解決が届くと、もう一度競合として通知し、
    // ゲストは古い値のまま・ホストには同じカードが出直していた（2026-11-27 E2E で発見）。
    forgetChange(ingredient)
    endWaiting(ingredient)
    _apply(ingredient, msg)
    return
  }
  const entry = _entry(local)
  // localEntry フラグが無い値（リモート同期で入った値）は競合対象にしない
  if (classifyIncomingUpdate(entry) === 'conflict') _onConflict(ingredient, msg, local, entry)
  // 自分の変更がまだ届いていない。ルームでは自分の方が後に当たるので、手元はそのまま
  else if (isUnsent(ingredient)) return
  // 時間差あり: 自分が入れた値を相手が後から上書き → 「あなた: …」のトースト、リモート値を適用
  else if (entry.localEntry) _apply(ingredient, msg, local)
  // 他の人が入れた値（同期で届いた値）が直っただけ。自分は入れていないので「あなた: …」とは出さない
  //（2026-11-30 実機: 見ていただけのホストに「（あなた: 4ﾎﾝ）」と出た）
  else _apply(ingredient, msg)
}

/** ルームの版と、自分の変更を受けた返事 */
export function onRev(msg: Msg<'rev'>): void {
  noteRev(msg.rev)
  const ingredient = ackChange(msg.id)
  // ぶつかった相手の値より後に、自分の変更が当たった。全員に自分の値が届くので、答えは待たない（選ぶなら相手の側が知らせる）
  if (ingredient && isAnswered(ingredient, { rev: msg.rev })) endWaiting(ingredient)
}

export function onRemove(msg: Msg<'remove'>): void {
  noteRev(msg.rev)
  if (!_isMine(msg)) {
    if (msg.fromDeviceId === deviceId) ackChange(msg.id)
    if (isUnsent(String(msg.ingredient))) return
    endWaiting(String(msg.ingredient))
    withdrawConflict(String(msg.ingredient))
    // ルームの remove は入れた人を付けない（型にも無い）。付いていればそれを渡す（今までどおり）
    const by = 'enteredBy' in msg ? msg.enteredBy : undefined
    if (msg.fromDeviceId !== deviceId) hooks.onRemoteUpdate?.(msg.ingredient, null, '', by ?? '')
    hooks.onItemRemove?.(msg.ingredient, _at(msg.at))
  }
}

export function onOrderUpdate(msg: Msg<'order_update'>): void {
  if (!_isMine(msg)) {
    hooks.onOrderUpdate?.(msg.ingredient, msg.orderQty, msg.unit ?? '', msg.lot ?? 1, msg.enteredBy ?? '')
  }
}

export function onOrderRemove(msg: Msg<'order_remove'>): void {
  if (!_isMine(msg)) {
    hooks.onOrderRemove?.(msg.ingredient)
  }
}

export function onNote(msg: Msg<'note'>): void {
  if (!_isMine(msg)) hooks.onNote?.(msg.ingredient, msg.text ?? '', msg.by ?? '', msg.at)
}

export function onRecountFlag(msg: Msg<'recount_flag'>): void {
  if (!_isMine(msg)) {
    hooks.onRecountFlag?.(msg.ingredient, msg.on, msg.enteredBy ?? '', msg.at)
  }
}

export function onConflictNotify(msg: Msg<'conflict_notify'>): void {
  const ingredient = msg.ingredient
  if (typeof ingredient !== 'string') return
  if (state.mode === 'hosting') {
    // ゲストから届いた競合通知 — ホストのキューにまだ無ければ追加
    const added = addConflictIfAbsent({
      ingredient,
      remoteQty:  msg.guestQty ?? 0,
      remoteUnit: msg.guestUnit ?? '',
      remoteBy:   msg.fromName ?? '',
      local: { qty: msg.hostQty ?? 0, unit: msg.hostUnit ?? '' },
    })
    if (added) {
      publishConflicts()
      syncConflictLock()
    }
  }
  if (isNewNotice(ingredient, textOf(msg.fromName))) hooks.onConflictNotify?.(ingredient, msg.fromName ?? '')
}

export function onConflictLock(msg: Msg<'conflict_lock'>): void {
  setLocks(Array.isArray(msg.ingredients) ? msg.ingredients : [])
}

export function onItemAddRequest(msg: Msg<'item_add_request'>): void {
  // Host receives approval request from a guest (routed by DO)
  const req: ItemAddRequest = {
    requestId:      msg.requestId ?? '',
    name:           msg.name ?? '',
    unit:           msg.unit ?? '',
    code:           msg.code ?? '',
    fromDeviceName: msg.fromDeviceName ?? '',
    fromDeviceId:   msg.fromDeviceId ?? '',
  }
  pendingItemRequests.push(req)
  hooks.onItemAddRequest?.(req)
}

export function onItemAddResponse(msg: Msg<'item_add_response'>): void {
  // Guest receives approval/rejection from host
  hooks.onItemAddResponse?.(msg.requestId ?? '', !!msg.approved, msg.name ?? '', msg.reason ?? '')
}
