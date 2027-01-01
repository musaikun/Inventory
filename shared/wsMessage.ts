// WebSocket のメッセージの出入口（TS-001 段階3 の下準備・CDX-11）。
// DO と端末（useSync）が交わすメッセージは、送るときも受けるときもここを通す。
// 後でここに型を付ければ、送る形・受ける形の誤りを1か所で止められる。
// 動きは直接 JSON.stringify / JSON.parse を呼んでいた頃と同じ（送信の失敗はそのまま投げる）。
// 段階1 では今の形のまま型を付けた。段階3 で種類ごとの型（ルーム→端末 RoomServerMsg・端末→ルーム RoomClientMsg）と
// 型の付いた送り口（sendRoomServerMsg・sendRoomClientMsg）、店の常時接続（StoreFeedDO）から端末への型（FeedServerMsg）を足した（下）

/** 送り先。画面の WebSocket と Worker の WebSocket の両方に当てはまる形だけ */
export interface MsgSocket {
  send(data: string): void
}

/** メッセージを送る文字列にする（同じものを何台にも送るときに1回だけ作る） */
export function encodeMsg(msg: unknown): string {
  return JSON.stringify(msg)
}

/** 1台へ送る。送れないときは投げる（握りつぶすかは呼ぶ側が決める） */
export function sendMsg(ws: MsgSocket, msg: unknown): void {
  ws.send(encodeMsg(msg))
}

/** 届いた文字列を読む。JSON でなければ undefined（"null" という JSON は null として返す）。中身は確かめていないので unknown */
export function parseMsg(raw: string): unknown {
  try { return JSON.parse(raw) } catch { return undefined }
}

// ── ルーム（RoomDO）から端末へ送るメッセージ（TS-001 段階3）─────────────────────────────
// 送る形（RoomDO が作る値）を種類ごとに書く。受ける側（useSync）は Received で、種類と項目の名前だけを使い、
// 値は unknown のまま受けて、今ある確かめ方で絞る（外からの入力は unknown で受ける決まり）。
// 中身の形を RoomDO 以外が決めるもの（在庫・設定・記録・参加者）は、ここでは unknown のまま。

/** エラー（code は理由。context は名前を変えたときの重なり） */
export interface RoomErrorMsg { type: 'error', code: string, context?: string }
/** 参加した: ルームの今の状態を丸ごと渡す */
export interface RoomJoinedMsg {
  type: 'joined'
  inventory: Record<string, unknown>
  orders: Record<string, unknown>
  recountFlags: Record<string, unknown>
  notes: Record<string, unknown>
  config: unknown
  participants: unknown[]
  messages: unknown[]
  auditLog: unknown[]
  isSessionActive: boolean
  sessionId: string | null
  actorId: string | null
  rev: number
  /** ルームが受けた変更の [id, 版]（新しい方から上限まで）。端末は、返事を受けそこねた変更を送り直さずに済む */
  applied: [string, number][]
  guestsClosed: boolean
  hostToken?: string
}
/** 送った端末と、その端末のどのタブか（タブの印を送らない古い端末では fromTabId が無い） */
export interface RoomSender { fromDeviceId: string, fromTabId?: string }
// 品目名・単位・入れた人は、端末から来た値をそのまま中継する（文字とは限らない）
// at = ルームが受けた時刻。どの端末・どのタブで当てても同じ時刻になる
export interface RoomUpdateMsg extends RoomSender { type: 'update', ingredient: unknown, qty: unknown, unit: unknown, enteredBy: unknown, rev: number, at: number, id?: string }
/** 送った本人への返事。id = 受けた変更 */
export interface RoomRevMsg { type: 'rev', rev: number, id?: string }
export interface RoomRemoveMsg extends RoomSender { type: 'remove', ingredient: unknown, rev: number, at: number, id?: string }
export interface RoomOrderUpdateMsg extends RoomSender { type: 'order_update', ingredient: unknown, orderQty: unknown, unit: string, lot: unknown, enteredBy: string }
export interface RoomOrderRemoveMsg extends RoomSender { type: 'order_remove', ingredient: unknown }
export interface RoomParticipantsMsg { type: 'participants', list: unknown[] }
export interface RoomDoneMsg { type: 'done', deviceName: string, fromDeviceId: string, isFinal: boolean }
export interface RoomChatMsg { type: 'message', id: string, text: string, senderName: string, senderId: string, timestamp: number, replyTo: unknown }
export interface RoomChatDeletedMsg { type: 'message_deleted', id: string }
export interface RoomAuditEntryMsg { type: 'audit_entry', entry: unknown }
/** 品目リストの更新（設定の項目がそのまま並ぶ） */
export interface RoomConfigUpdateMsg { type: 'config_update', [field: string]: unknown }
export interface RoomNoteMsg extends RoomSender { type: 'note', ingredient: string, text: string, by: string, at: unknown }
export interface RoomRecountFlagMsg extends RoomSender { type: 'recount_flag', ingredient: string, on: boolean, enteredBy?: string, at?: unknown }
export interface RoomSessionStartedMsg {
  type: 'session_started'
  sessionId: string
  rev: number
  inventory: Record<string, unknown>
  orders: Record<string, unknown>
  recountFlags: Record<string, unknown>
  notes: Record<string, unknown>
  config?: unknown
}
export interface RoomSessionEndedMsg { type: 'session_ended', status: string, sessionId: unknown, itemCount: unknown }
export interface RoomGuestsStateMsg { type: 'guests_state', closed: boolean }
export interface RoomGuestsClosedMsg { type: 'guests_closed' }
export interface RoomDissolvedMsg { type: 'dissolved' }
export interface RoomAccountDeletedMsg { type: 'account_deleted' }
export interface RoomTypingMsg { type: 'typing', ingredient: string, active: boolean, deviceId: string, deviceName: string }
export interface RoomConflictNotifyMsg {
  type: 'conflict_notify'
  ingredient: string
  fromName: string
  guestQty: unknown
  guestUnit?: string
  hostQty: unknown
  hostUnit?: string
}
export interface RoomConflictLockMsg { type: 'conflict_lock', ingredients: string[] }
export interface RoomItemAddRequestMsg { type: 'item_add_request', requestId: string, name: string, unit: string, code: string, fromDeviceId: string, fromDeviceName: string }
export interface RoomItemAddResponseMsg { type: 'item_add_response', requestId: string, approved: boolean, name: string, reason?: string }
export interface RoomPongMsg { type: 'pong' }

/** ルームから端末へ送るメッセージ */
export type RoomServerMsg =
  | RoomErrorMsg | RoomJoinedMsg | RoomUpdateMsg | RoomRevMsg | RoomRemoveMsg | RoomOrderUpdateMsg | RoomOrderRemoveMsg
  | RoomParticipantsMsg | RoomDoneMsg | RoomChatMsg | RoomChatDeletedMsg | RoomAuditEntryMsg | RoomConfigUpdateMsg
  | RoomNoteMsg | RoomRecountFlagMsg | RoomSessionStartedMsg | RoomSessionEndedMsg | RoomGuestsStateMsg
  | RoomGuestsClosedMsg | RoomDissolvedMsg | RoomAccountDeletedMsg | RoomTypingMsg | RoomConflictNotifyMsg
  | RoomConflictLockMsg | RoomItemAddRequestMsg | RoomItemAddResponseMsg | RoomPongMsg

// ルームから端末へ送るメッセージの種類。Record にして、型に足した種類をここに書き忘れると型の検査が止める
const _ROOM_SERVER_MSG_TYPES: Record<RoomServerMsg['type'], true> = {
  error: true, joined: true, update: true, rev: true, remove: true, order_update: true, order_remove: true,
  participants: true, done: true, message: true, message_deleted: true, audit_entry: true, config_update: true,
  note: true, recount_flag: true, session_started: true, session_ended: true, guests_state: true,
  guests_closed: true, dissolved: true, account_deleted: true, typing: true, conflict_notify: true,
  conflict_lock: true, item_add_request: true, item_add_response: true, pong: true,
}

/** ルームから端末へ送るメッセージの種類か（受ける側はこの中のものだけを読む） */
export function isRoomServerMsgType(t: unknown): t is RoomServerMsg['type'] {
  return typeof t === 'string' && Object.prototype.hasOwnProperty.call(_ROOM_SERVER_MSG_TYPES, t)
}

/** 受けたメッセージの形: 種類はそのまま、ほかの項目は名前だけ（値は unknown・無いこともある） */
export type Received<M> = M extends { type: infer T } ? { type: T } & { [K in Exclude<keyof M, 'type'>]?: unknown } : never

/** 端末が受ける、ルームからのメッセージ */
export type ReceivedRoomServerMsg = Received<RoomServerMsg>

/** ルームから端末へ送る文字列にする（RoomDO が何台にも同じものを送るとき） */
export function encodeRoomServerMsg(msg: RoomServerMsg): string {
  return encodeMsg(msg)
}
/** ルームから1台へ送る。送れないときは投げる */
export function sendRoomServerMsg(ws: MsgSocket, msg: RoomServerMsg): void {
  sendMsg(ws, msg)
}

// ── 端末からルーム（RoomDO）へ送るメッセージ（TS-001 段階3）─────────────────────────────
// 送る形（useSync が作る値）を種類ごとに書く。受ける側（RoomDO）は Received で、値は unknown のまま受けて今ある確かめ方で絞る。
// 中身の形をここで決めないもの（在庫・設定・記録）は unknown のまま。

/** ルームへ送るメッセージ */
export type RoomClientMsg =
  /** 参加する。ホストは hostToken と authToken、ゲストは joinSessionId を添える */
  | { type: 'join', deviceId: string, tabId?: string, deviceName: string, actorId: string, role: 'host' | 'guest', hostToken?: string, authToken?: string, joinSessionId?: string }
  | { type: 'rename', deviceName: string }
  /** 品目リスト（設定の項目がそのまま並ぶ。order は品目の並び） */
  | { type: 'config', [field: string]: unknown }
  | { type: 'update', ingredient: string, qty: number, unit: string, enteredBy: string, isAdd?: boolean, id?: string }
  | { type: 'remove', ingredient: string, id?: string }
  | { type: 'order_update', ingredient: string, orderQty: number, unit: string, lot: number, enteredBy: string }
  | { type: 'order_remove', ingredient: string }
  | { type: 'recount_flag', ingredient: string, on: boolean }
  | { type: 'note', ingredient: string, text: string }
  | { type: 'done', isFinal: boolean }
  | { type: 'undone' }
  | {
    type: 'session_start'
    sessionId: string
    inventory: Record<string, unknown>
    config: unknown
    recountFlags: Record<string, unknown>
    orders: Record<string, unknown>
    notes: Record<string, unknown>
  }
  | { type: 'guests_closed', closed: boolean }
  | { type: 'session_end', status: string }
  | { type: 'message', text: string, replyTo: unknown }
  | { type: 'message_delete', id: string }
  | { type: 'typing', ingredient: string, active: boolean }
  | { type: 'conflict_notify', ingredient: string, fromName: string, guestQty: unknown, guestUnit?: string, hostQty: unknown, hostUnit?: string }
  | { type: 'conflict_lock', ingredients: string[] }
  | { type: 'item_add_request', name: string, unit: string, code: string, requestId: string }
  | { type: 'item_add_response', requestId: string, approved: boolean, name: string }
  | { type: 'leave' }
  | { type: 'dissolve' }
  /** 生存確認。RoomDO は DO を起こさずに pong を返す（文字列そのままで照合する） */
  | { type: 'ping' }

// 端末からルームへ送るメッセージの種類。Record にして、型に足した種類をここに書き忘れると型の検査が止める
const _ROOM_CLIENT_MSG_TYPES: Record<RoomClientMsg['type'], true> = {
  join: true, rename: true, config: true, update: true, remove: true, order_update: true, order_remove: true,
  recount_flag: true, note: true, done: true, undone: true, session_start: true, guests_closed: true,
  session_end: true, message: true, message_delete: true, typing: true, conflict_notify: true,
  conflict_lock: true, item_add_request: true, item_add_response: true, leave: true, dissolve: true, ping: true,
}

/** 端末からルームへ送るメッセージの種類か（テストが RoomDO の受け口と種類の一覧を照らす） */
export function isRoomClientMsgType(t: unknown): t is RoomClientMsg['type'] {
  return typeof t === 'string' && Object.prototype.hasOwnProperty.call(_ROOM_CLIENT_MSG_TYPES, t)
}

/** ルームが受ける、端末からのメッセージ */
export type ReceivedRoomClientMsg = Received<RoomClientMsg>

/** 端末からルームへ送る文字列にする */
export function encodeRoomClientMsg(msg: RoomClientMsg): string {
  return encodeMsg(msg)
}
/** 端末からルームへ送る。送れないときは投げる */
export function sendRoomClientMsg(ws: MsgSocket, msg: RoomClientMsg): void {
  sendMsg(ws, msg)
}

// ── 店の常時接続（StoreFeedDO・SYNC-2）から端末へ送るメッセージ（TS-001 段階3）─────────────────
// 流すのは「変わった」という知らせだけ。端末からの生存確認は JSON でない 'ping'（DO は 'pong' を自動で返す）

export type FeedServerMsg =
  /** つながった。presence は在席を知らせる接続か（ログインした人の接続） */
  | { type: 'hello', presence: boolean }
  /** 変わったものの種類（tasks・rooms など）。端末はその種類を読み直す */
  | { type: 'changed', kinds: string[] }

/** 端末が受ける、店の常時接続からのメッセージ */
export type ReceivedFeedServerMsg = Received<FeedServerMsg>

/** 店の常時接続から送る文字列にする（同じ知らせを何台にも送るとき） */
export function encodeFeedServerMsg(msg: FeedServerMsg): string {
  return encodeMsg(msg)
}
/** 店の常時接続から1台へ送る。送れないときは投げる */
export function sendFeedServerMsg(ws: MsgSocket, msg: FeedServerMsg): void {
  sendMsg(ws, msg)
}
