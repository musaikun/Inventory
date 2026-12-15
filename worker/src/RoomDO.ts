// ルーム（店に1つの Durable Object）: WebSocket の受け口・HTTP（解散・状態・アカウント削除）・寿命。
// メッセージの処理は room*Msgs.ts・roomJoin.ts、配信と接続の状態は roomPeers.ts、操作ログは roomAudit.ts（REF-001）
import { notifyFeed } from './StoreFeedDO.js'
const FEED_THROTTLE_MS = 3000
import { ROOM_TTL_MS, WS_RATE_WINDOW_MS, WS_RATE_MAX_MSG, MAX_TOKEN_LEN, ACCOUNT_DELETION_INTERNAL_HEADER } from './constants.js'
import { replyClose } from './wsClose.js'
import { attachmentOf, isJoined, participantsOf, sendToJoined, sendPriceAware, stripPricesForGuest } from './roomPeers.js'
import type { Participant } from './roomPeers.js'
import type { RoomCore } from './roomCore.js'
import { isStoreProtected, hostSeesMoney, hostAuthOk } from './roomAuth.js'
import { onJoin } from './roomJoin.js'
import { onConfig, onUpdate, onRemove, onOrderUpdate, onOrderRemove, onNote, onRecountFlag } from './roomItemMsgs.js'
import { onLeave, onDone, onUndone, onGuestsClosed, onDissolve, onRename, onSessionStart, onSessionEnd } from './roomSessionMsgs.js'
import { onChatMessage, onChatDelete, onTyping, onConflictNotify, onConflictLock, onItemAddRequest, onItemAddResponse } from './roomChatMsgs.js'
import { RoomAuditLog, AUDIT_PREFIX } from './roomAudit.js'
import type { RoomAuditEntry } from './roomAudit.js'
import { canGrantHost, normalizeConfig, keepImagesFromPrevious } from './roomConfig.js'
export { canGrantHost, normalizeConfig, keepImagesFromPrevious }
import { encodeRoomServerMsg, sendRoomServerMsg, encodeRoomClientMsg, parseMsg } from '../../shared/wsMessage.js'
import type { RoomServerMsg } from '../../shared/wsMessage.js'
import { getField, dotField, spreadOf } from './unknownField.js'

// 操作ログを D1 へ書き切れないとき、ルームを消す前に試し直す間隔と回数（REC-002）
const D1_ALARM_RETRY_MS = 10 * 60 * 1000
const D1_ALARM_RETRY_MAX = 6

const PING_FRAME = encodeRoomClientMsg({ type: 'ping' })
const PONG_FRAME = encodeRoomServerMsg({ type: 'pong' })

export class RoomDO implements RoomCore {
  readonly state: DurableObjectState
  readonly env: Env | undefined
  readonly _itemAddRequests: Map<string, WebSocket>
  private readonly _audit: RoomAuditLog
  private _feedTimer: ReturnType<typeof setTimeout> | null | undefined
  private _feedCode: string | undefined

  constructor(state: DurableObjectState, env: Env | undefined) {
    this.state = state
    this.env   = env
    this._itemAddRequests = new Map()  // requestId → requesting WS (in-memory only)
    this._audit = new RoomAuditLog(state, env)
    // 生存確認（25秒ごと）は DO を起こさずに返す（hibernation のまま・2026-12-08）。
    // 端末は JSON.stringify({ type: 'ping' }) を送るので、その文字列そのままで照合する。
    // ルームの寿命は alarm() が応答の時刻（getWebSocketAutoResponseTimestamp）を見て延ばす
    try { state.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING_FRAME, PONG_FRAME)) } catch (_) { /* 自動応答を持たない実行環境 */ }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    if (url.pathname === '/internal/account-delete') {
      return this._handleAccountDelete(request)
    }
    // このDOが担当する店舗コードをパスから記録する（Worker 層で存在検証済み・
    // ルームID = 店舗コードの統一設計により、パスのコード＝このDOの正体）。
    // ホスト認証（PIN設定店舗のD1トークン照合）で自分の店舗コードとして使う。
    const codeMatch = url.pathname.match(/\/room\/([A-Za-z0-9]{4,8})\//)
    if (codeMatch) {
      const code = (codeMatch[1] ?? '').toUpperCase()
      const existing = await this.state.storage.get('shopCode')
      if (existing !== code) await this.state.storage.put('shopCode', code)
    }
    // HTTP 経由のルーム解散（ホストが退室済みで WS 未接続の残存ルームを掃除する）
    if (url.pathname.endsWith('/dissolve')) {
      return this._handleHttpDissolve(request)
    }
    // HTTP 経由のルーム状態取得（ホストが退室中もゲストのライブ品目数を一覧に表示する）
    if (url.pathname.endsWith('/status')) {
      return this._handleHttpStatus()
    }
    if (request.headers.get('Upgrade') !== 'websocket') {
      return new Response('WebSocket upgrade required', { status: 426 })
    }
    const { 0: client, 1: server } = new WebSocketPair()
    this.state.acceptWebSocket(server)
    const alarm = await this.state.storage.getAlarm()
    if (!alarm) await this.state.storage.setAlarm(Date.now() + ROOM_TTL_MS)
    return new Response(null, { status: 101, webSocket: client })
  }

  async _handleAccountDelete(request: Request): Promise<Response> {
    if (request.method !== 'DELETE') return new Response('Method Not Allowed', { status: 405 })
    if (request.headers.get('X-Inventory-Internal-Action') !== ACCOUNT_DELETION_INTERNAL_HEADER) {
      return new Response('Forbidden', { status: 403 })
    }

    this._broadcast({ type: 'account_deleted' })
    for (const ws of this.state.getWebSockets()) {
      try {
        ws.serializeAttachment({ leftCleanly: true })
        ws.close(1000, 'Account deleted')
      } catch (_) { /* 閉じた接続 */ }
    }
    this._itemAddRequests.clear()
    await this.state.storage.deleteAlarm()
    await this.state.storage.deleteAll()
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  async _handleHttpDissolve(request: Request): Promise<Response> {
    const json = (body: unknown, status: number): Response =>
      new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

    let body: unknown = {}
    try { body = await request.json() } catch (_) { /* 本文の無い・壊れた依頼は空として扱う */ }

    const storedToken = await this.state.storage.get('hostToken')
    // ルームが存在しない（既に解散済み）: 成功扱い
    if (!storedToken) return json({ ok: true, alreadyGone: true }, 200)

    const providedToken = String(dotField(body, 'hostToken') ?? '').slice(0, MAX_TOKEN_LEN)
    if (providedToken !== storedToken) return json({ error: 'auth_failed' }, 403)

    // 全クライアントへ解散通知して切断、ストレージを破棄（操作ログは先に D1 へ・REC-002）
    await this._flushD1()
    this._broadcast({ type: 'dissolved' })
    for (const w of this.state.getWebSockets()) {
      try { w.close(1000, 'Room dissolved') } catch (_) { /* 閉じた接続 */ }
    }
    await this.state.storage.deleteAll()
    return json({ ok: true }, 200)
  }

  async _handleHttpStatus(): Promise<Response> {
    // ここで読む値はこのルームが書いたもの（在庫・発注は物・進行中は真偽・セッションは文字）
    const [inventory, orders, isActive, sessionId, config, hostToken] = await Promise.all([
      this.state.storage.get<Record<string, unknown>>('inventory').then(v => v ?? {}),
      this.state.storage.get<Record<string, unknown>>('orders').then(v => v ?? {}),
      this.state.storage.get<boolean>('isActive').then(v => v ?? false),
      this.state.storage.get<string>('sessionId').then(v => v ?? ''),
      this.state.storage.get('config').then(v => v ?? null),
      this.state.storage.get('hostToken').then(v => v ?? null),
    ])
    const order = getField(config, 'order')
    const participants = this._getParticipants().map(p => ({
      name:   p.deviceName ?? '名前未設定',
      isHost: !!p.isHost,
      isDone: !!p.isDone,
    }))
    // 最近の変更（ホームの進行中のカードに流す・User 2026-10-07）。末尾のチャンクだけ読む。
    // 品目名・数量が入るので、Worker 側でログインしている店の端末にだけ渡す（index.js）
    const tail = await this.state.storage.list({ prefix: AUDIT_PREFIX, reverse: true, limit: 1 })
    let last: unknown[] = []
    for (const chunk of tail.values()) if (Array.isArray(chunk)) last = chunk.slice(-6)
    const recent = last.reverse().map(e => ({
      id: dotField(e, 'id'), at: dotField(e, 'timestamp'), item: dotField(e, 'ingredient'), qty: dotField(e, 'totalQty'), unit: dotField(e, 'unit') ?? '',
      delta: dotField(e, 'delta') ?? null, action: dotField(e, 'action') ?? '', by: dotField(e, 'enteredBy') ?? '',
    }))
    return new Response(JSON.stringify({
      recent,
      sessionId,
      isActive,
      itemCount:      Object.keys(inventory).length,
      orderItemCount: Object.keys(orders).length,
      totalItems:  Array.isArray(order) ? order.length : null,
      participants,
      clientCount: participants.length,
      roomExists:  !!hostToken || isActive || participants.length > 0,
    }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }

  async webSocketMessage(ws: WebSocket, message: string | ArrayBuffer): Promise<void> {
    // 端末は文字で送る（二進のフレームは JSON として読めないので捨てる）
    const msg = typeof message === 'string' ? parseMsg(message) : undefined
    if (msg === undefined) return
    try {
      await this._handleMessage(ws, msg)
    } catch (err) {
      console.error('[RoomDO] error:', getField(msg, 'type'), err)
    }
    // 返事と配信が済んでから、溜まった操作ログを D1 へ（REC-002）。失敗しても棚卸は止めない
    await this._flushD1()
  }

  async _handleMessage(ws: WebSocket, msg: unknown): Promise<void> {
    const rawType = getField(msg, 'type')
    const type = typeof rawType === 'string' ? rawType : ''
    const isJoined = this._isJoined(ws)

    // WebSocket upgrade 自体は公開経路のため、join が成功するまでは room data への
    // 読み書きを一切許可しない。認可状態は attachment に置き、hibernation 後も維持する。
    if (type === 'join' && isJoined) {
      sendRoomServerMsg(ws, { type: 'error', code: 'already_joined' })
      return
    }
    if (type !== 'join' && type !== 'ping' && !isJoined) {
      sendRoomServerMsg(ws, { type: 'error', code: 'join_required' })
      ws.close(1008, 'Join required')
      return
    }

    // 未参加 ping は疎通確認だけ許可し、ルーム寿命は延長させない。
    if (type !== 'ping' || isJoined) {
      await this.state.storage.setAlarm(Date.now() + ROOM_TTL_MS)
    }

    if (type !== 'ping' && type !== 'join') {
      const att   = attachmentOf(ws) ?? {}
      const now   = Date.now()
      // 数えた時刻と数はこのルームが数で書く
      const start = Number(getField(att, '_rlTime') ?? 0)
      const count = Number(getField(att, '_rlCount') ?? 0)
      if (now - start <= WS_RATE_WINDOW_MS) {
        if (count >= WS_RATE_MAX_MSG) return
        ws.serializeAttachment({ ...spreadOf(att), _rlCount: count + 1 })
      } else {
        ws.serializeAttachment({ ...spreadOf(att), _rlTime: now, _rlCount: 1 })
      }
    }

    // 種類が文字でなければ type は '' で、どの case にも当たらない（msg.type で分けていたのと同じ）
    switch (type) {
      case 'join': return onJoin(this, ws, msg)

      case 'config': return onConfig(this, ws, msg)

      case 'update': return onUpdate(this, ws, msg)

      case 'remove': return onRemove(this, ws, msg)

      case 'order_update': return onOrderUpdate(this, ws, msg)

      case 'order_remove': return onOrderRemove(this, ws, msg)

      case 'note': return onNote(this, ws, msg)

      case 'recount_flag': return onRecountFlag(this, ws, msg)

      case 'leave': return onLeave(this, ws, msg)

      case 'done': return onDone(this, ws, msg)

      case 'undone': return onUndone(this, ws, msg)

      case 'message': return onChatMessage(this, ws, msg)

      case 'message_delete': return onChatDelete(this, ws, msg)

      case 'guests_closed': return onGuestsClosed(this, ws, msg)

      case 'dissolve': return onDissolve(this, ws, msg)

      case 'rename': return onRename(this, ws, msg)

      case 'session_start': return onSessionStart(this, ws, msg)

      case 'session_end': return onSessionEnd(this, ws, msg)

      case 'typing': return onTyping(this, ws, msg)

      case 'conflict_notify': return onConflictNotify(this, ws, msg)

      case 'conflict_lock': return onConflictLock(this, ws, msg)

      case 'item_add_request': return onItemAddRequest(this, ws, msg)

      case 'item_add_response': return onItemAddResponse(this, ws, msg)

      case 'ping':
        sendRoomServerMsg(ws, { type: 'pong' })
        break
    }
  }

  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    // 'leave' メッセージで既にブロードキャスト済みの場合は二重送信しない
    const attachment = attachmentOf(ws)
    if (getField(attachment, 'joined') === true && !getField(attachment, 'leftCleanly')) {
      this._broadcast({ type: 'participants', list: this._getParticipants() })
    }
    replyClose(ws, code, reason)
  }

  async alarm(): Promise<void> {
    // 参加中の端末が生存確認を続けている（自動応答した時刻が寿命の内）なら、ルームは使われている。延ばして残す
    const now = Date.now()
    const alive = this.state.getWebSockets().some(ws => {
      if (!this._isJoined(ws)) return false
      try { const t = this.state.getWebSocketAutoResponseTimestamp?.(ws); return !!t && now - t.getTime() < ROOM_TTL_MS } catch (_) { return false }
    })
    if (alive) { await this.state.storage.setAlarm(now + ROOM_TTL_MS); return }
    // 操作ログを D1 へ書き切るまで消さない（REC-002）。書けなければ10分後にもう一度（6回まで）
    if (!(await this._flushD1())) {
      const tries = ((await this.state.storage.get<number>('d1Retry')) ?? 0) + 1
      if (tries <= D1_ALARM_RETRY_MAX) {
        await this.state.storage.put('d1Retry', tries)
        await this.state.storage.setAlarm(Date.now() + D1_ALARM_RETRY_MS)
        return
      }
      console.error('[RoomDO] audit outbox dropped after retries:', await this.state.storage.get('shopCode'))
    }
    for (const ws of this.state.getWebSockets()) {
      try { ws.close(1001, 'Room expired') } catch (_) { /* 閉じた接続 */ }
    }
    await this.state.storage.deleteAll()
  }

  // 店に1本の常時接続（SYNC-2 段2）: ルームが変わったら、一覧を見ている端末へ「ルームが変わった」。
  // 数えている間は何度も変わるので、3秒に1回までにまとめる（最後の変化は必ず届く）
  _feedRooms(): void {
    const env = this.env
    if (!env?.FEED || this._feedTimer) return
    this._feedTimer = setTimeout(async () => {
      this._feedTimer = null
      try {
        // 店舗コードは fetch がこのルームに文字で書く
        const code = this._feedCode ?? (this._feedCode = await this.state.storage.get<string>('shopCode'))
        if (code) await notifyFeed(env, code, ['rooms'])
      } catch (_) { /* 知らせが届かなくても、一覧は次の読み直しで揃う */ }
    }, FEED_THROTTLE_MS)
  }

  // 参加者への配信と接続の状態は roomPeers.ts、ホストの確かめは roomAuth.ts（ここは呼び口だけ）
  _broadcast(msg: RoomServerMsg, exclude: WebSocket | null = null): void {
    this._feedRooms()
    sendToJoined(this.state.getWebSockets(), msg, exclude)
  }
  _stripPricesForGuest(msg: RoomServerMsg): RoomServerMsg { return stripPricesForGuest(msg) }
  _broadcastPriceAware(msg: RoomServerMsg, exclude: WebSocket | null = null): void {
    this._feedRooms()
    sendPriceAware(this.state.getWebSockets(), msg, exclude)
  }
  _isJoined(ws: WebSocket): boolean { return isJoined(ws) }
  _isStoreProtected(shopCode: unknown): Promise<boolean> { return isStoreProtected(this.env, shopCode) }
  _hostSeesMoney(shopCode: unknown, rawToken: unknown): Promise<boolean> { return hostSeesMoney(this.env, shopCode, rawToken) }
  _hostAuthOk(shopCode: unknown, rawToken: unknown): Promise<boolean> { return hostAuthOk(this.env, shopCode, rawToken) }
  _getParticipants(): Participant[] { return participantsOf(this.state.getWebSockets()) }

  // 操作ログ・在庫の版・D1 への控えは roomAudit.ts（ここは呼び口だけ）
  _readAudit(): Promise<unknown[]> { return this._audit.read() }
  _appendAudit(fields: Record<string, unknown>): Promise<RoomAuditEntry> { return this._audit.append(fields) }
  _nextRev(): Promise<number> { return this._audit.nextRev() }
  _flushD1(): Promise<boolean> { return this._audit.flush() }
  _clearAudit(): Promise<void> { return this._audit.clear() }
  _recordIdFor(who: { deviceId: string, deviceName: string, actorId?: string }): Promise<string> { return this._audit.recordIdFor(who) }
}
