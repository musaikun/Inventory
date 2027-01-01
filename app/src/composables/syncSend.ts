// 同期の送る口（REF-001 で useSync.js から移した）。画面と同期の内側が、ルームへ送るときに呼ぶ。
// 送る形は shared/wsMessage.ts の RoomClientMsg（型の付いた送り口 sendRoomClientMsg を通す）。
// 開いていなければ何もしない（session_start・guests_closed は開いているかを返す・確かめる）。
import { reactive } from 'vue'
import { sendRoomClientMsg } from '../../../shared/wsMessage.js'
import type { RoomClientMsg } from '../../../shared/wsMessage.js'
import { state, conn } from './syncState.js'
import { putChange, resetOutbox } from './syncOutbox.js'
import { hooks } from './syncHooks.js'
import type { ItemAddRequest } from './syncHooks.js'
import { isRecord } from './configShape.js'
import { lockConflicts, dropConflict, publishConflicts, waitForHost, takeDueNotices, conflictCount, hasConflict, dropOldLocks } from './syncConflicts.js'
import type { ConflictSides } from './syncConflicts.js'

/** ホスト側: ゲストからの品目追加申請キュー */
export const pendingItemRequests: ItemAddRequest[] = reactive<ItemAddRequest[]>([])

// 開いていれば送る。閉じていれば何もしない
export function sendIfOpen(msg: RoomClientMsg): void {
  if (conn.ws?.readyState === WebSocket.OPEN) sendRoomClientMsg(conn.ws, msg)
}

// 品目リスト（設定の項目をそのまま広げる）。設定は常にオブジェクト（null・undefined は広げても何も足さない）
export function broadcastConfig(cfg: unknown): void {
  sendIfOpen({ type: 'config', ...(isRecord(cfg) ? cfg : {}) })
}

// 在庫の変更は、ルームが受けたと返事するまで端末に残して送る（syncOutbox.ts）
export function broadcastUpdate(ingredient: string, qty: number, unit: string | null | undefined, enteredBy = '', isAdd = false): void {
  putChange(ingredient, { qty, unit: unit ?? '', enteredBy, isAdd })
}

export function broadcastRemove(ingredient: string): void {
  putChange(ingredient, { qty: null })
}

// 発注数の同期（発注ルーム専用・在庫とは別チャネル）。
export function broadcastOrderUpdate(ingredient: string, orderQty: number, unit: string | null = '', lot: number | null = 1, enteredBy = ''): void {
  sendIfOpen({ type: 'order_update', ingredient, orderQty, unit: unit ?? '', lot: lot ?? 1, enteredBy })
}

export function broadcastOrderRemove(ingredient: string): void {
  sendIfOpen({ type: 'order_remove', ingredient })
}

export function broadcastRecountFlag(ingredient: string, on: unknown): void {
  sendIfOpen({ type: 'recount_flag', ingredient, on: !!on })
}

export function broadcastNote(ingredient: string, text: string | null | undefined): void {
  sendIfOpen({ type: 'note', ingredient, text: text ?? '' })
}

export function broadcastDone(isFinal = false): void {
  sendIfOpen({ type: 'done', isFinal })
}

export function broadcastUndone(): void {
  sendIfOpen({ type: 'undone' })
}

export function broadcastSessionStart(sessionId: string): void {
  if (conn.ws?.readyState !== WebSocket.OPEN) return
  if (state.sessionId !== sessionId) resetOutbox(sessionId)   // 今の在庫は下でまとめて送る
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
export function setGuestsClosed(closed: unknown): boolean {
  if (conn.ws?.readyState !== WebSocket.OPEN) return false
  sendRoomClientMsg(conn.ws, { type: 'guests_closed', closed: !!closed })
  return true
}

export function broadcastSessionEnd(status = 'completed'): void {
  sendIfOpen({ type: 'session_end', status })
}

export function broadcastMessage(text: string, replyTo: unknown = null): void {
  sendIfOpen({ type: 'message', text, replyTo })
}

// メッセージの送信取り消し（自分のメッセージのみ・サーバー側で所有者検証）
export function broadcastMessageDelete(id: string): void {
  sendIfOpen({ type: 'message_delete', id })
}

export function broadcastTyping(ingredient: string, active: boolean): void {
  sendIfOpen({ type: 'typing', ingredient, active })
}

export function broadcastConflictNotify(ingredient: string, { fromName, guest, host }: ConflictSides): void {
  sendIfOpen({ type: 'conflict_notify', ingredient, fromName, guestQty: guest.qty, guestUnit: guest.unit, hostQty: host.qty, hostUnit: host.unit })
}

/** ゲスト: 品目を止めてホストに選んでもらう。答えが届くまで知らせ直す */
export function askHost(ingredient: string, sides: ConflictSides, rev: unknown): void {
  waitForHost(ingredient, sides, rev)
  sendConflictNotices()
}
/** 競合の定期の見回り。ホストは止める品目を、ゲストは答えの無い競合を送り直す */
export function conflictTick(): void {
  if (conflictCount() > 0) syncConflictLock()
  else { dropOldLocks(); sendConflictNotices() }
}
/** 知らせる時が来た競合を送る */
export function sendConflictNotices(): void {
  if (conn.ws?.readyState !== WebSocket.OPEN) return
  for (const [ingredient, sides] of takeDueNotices()) broadcastConflictNotify(ingredient, sides)
}

export function broadcastItemAddRequest(name: string, unit: string | null | undefined, code: string | null | undefined, requestId: string): void {
  sendIfOpen({ type: 'item_add_request', name, unit: unit ?? '', code: code ?? '', requestId })
}

export function broadcastItemAddResponse(requestId: string, approved: boolean, name: string): void {
  sendIfOpen({ type: 'item_add_response', requestId, approved, name })
}

export function dismissItemAddRequest(requestId: unknown): void {
  const idx = pendingItemRequests.findIndex(r => r.requestId === requestId)
  if (idx !== -1) pendingItemRequests.splice(idx, 1)
}

// 競合の待ち行列は composables/syncConflicts.ts。止めた品目をルームの全員へ送る
export function syncConflictLock(): void {
  lockConflicts(ingredients => sendIfOpen({ type: 'conflict_lock', ingredients }))
}

// ほかの端末の値で決まった。古い数のカードを残すと、押したときに新しい値を巻き戻す
export function withdrawConflict(ingredient: string): void {
  if (!hasConflict(ingredient)) return
  dismissConflict(ingredient)
}

// 解決済み競合をキューから除去
export function dismissConflict(ingredient: unknown): void {
  dropConflict(ingredient)
  publishConflicts()
  syncConflictLock()
}
