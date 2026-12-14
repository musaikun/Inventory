import { notifyFeed } from './StoreFeedDO.js'
const FEED_THROTTLE_MS = 3000
import { ROOM_TTL_MS, WS_RATE_WINDOW_MS, WS_RATE_MAX_MSG, MAX_TOKEN_LEN, ACCOUNT_DELETION_INTERNAL_HEADER } from './constants.js'
import { replyClose } from './wsClose.js'
import { isJoined, isHost, noMoney, participantsOf, sendToJoined, sendPriceAware, stripPricesForGuest } from './roomPeers.js'
import { isStoreProtected, hostSeesMoney, hostAuthOk } from './roomAuth.js'
import { onJoin } from './roomJoin.js'
import { onConfig, onUpdate, onRemove, onOrderUpdate, onOrderRemove, onNote, onRecountFlag } from './roomItemMsgs.js'
import { onLeave, onDone, onUndone, onGuestsClosed, onDissolve, onRename, onSessionStart, onSessionEnd } from './roomSessionMsgs.js'
import { onChatMessage, onChatDelete, onTyping, onConflictNotify, onConflictLock, onItemAddRequest, onItemAddResponse } from './roomChatMsgs.js'
import { RoomAuditLog, AUDIT_PREFIX } from './roomAudit.js'
import { canGrantHost, normalizeConfig, keepImagesFromPrevious } from './roomConfig.js'
export { canGrantHost, normalizeConfig, keepImagesFromPrevious }
import { encodeRoomServerMsg, sendRoomServerMsg, encodeRoomClientMsg, parseMsg } from '../../shared/wsMessage.js'

// 操作ログを D1 へ書き切れないとき、ルームを消す前に試し直す間隔と回数（REC-002）
const D1_ALARM_RETRY_MS = 10 * 60 * 1000
const D1_ALARM_RETRY_MAX = 6

const PING_FRAME = encodeRoomClientMsg({ type: 'ping' })
const PONG_FRAME = encodeRoomServerMsg({ type: 'pong' })

export class RoomDO {
  constructor(state, env) {
    this.state = state
    this.env   = env
    this._itemAddRequests = new Map()  // requestId → requesting WS (in-memory only)
    this._audit = new RoomAuditLog(state, env)
    // 生存確認（25秒ごと）は DO を起こさずに返す（hibernation のまま・2026-12-08）。
    // 端末は JSON.stringify({ type: 'ping' }) を送るので、その文字列そのままで照合する。
    // ルームの寿命は alarm() が応答の時刻（getWebSocketAutoResponseTimestamp）を見て延ばす
    try { state.setWebSocketAutoResponse(new WebSocketRequestResponsePair(PING_FRAME, PONG_FRAME)) } catch (_) {}
  }

  async fetch(request) {
    const url = new URL(request.url)
    if (url.pathname === '/internal/account-delete') {
      return this._handleAccountDelete(request)
    }
    // このDOが担当する店舗コードをパスから記録する（Worker 層で存在検証済み・
    // ルームID = 店舗コードの統一設計により、パスのコード＝このDOの正体）。
    // ホスト認証（PIN設定店舗のD1トークン照合）で自分の店舗コードとして使う。
    const codeMatch = url.pathname.match(/\/room\/([A-Za-z0-9]{4,8})\//)
    if (codeMatch) {
      const code = codeMatch[1].toUpperCase()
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

  async _handleAccountDelete(request) {
    if (request.method !== 'DELETE') return new Response('Method Not Allowed', { status: 405 })
    if (request.headers.get('X-Inventory-Internal-Action') !== ACCOUNT_DELETION_INTERNAL_HEADER) {
      return new Response('Forbidden', { status: 403 })
    }

    this._broadcast({ type: 'account_deleted' })
    for (const ws of this.state.getWebSockets()) {
      try {
        ws.serializeAttachment({ leftCleanly: true })
        ws.close(1000, 'Account deleted')
      } catch (_) {}
    }
    this._itemAddRequests.clear()
    await this.state.storage.deleteAlarm()
    await this.state.storage.deleteAll()
    return new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { 'Content-Type': 'application/json' },
    })
  }

  async _handleHttpDissolve(request) {
    const json = (body, status) =>
      new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } })

    let body = {}
    try { body = await request.json() } catch (_) {}

    const storedToken = await this.state.storage.get('hostToken')
    // ルームが存在しない（既に解散済み）: 成功扱い
    if (!storedToken) return json({ ok: true, alreadyGone: true }, 200)

    const providedToken = String(body.hostToken ?? '').slice(0, MAX_TOKEN_LEN)
    if (providedToken !== storedToken) return json({ error: 'auth_failed' }, 403)

    // 全クライアントへ解散通知して切断、ストレージを破棄（操作ログは先に D1 へ・REC-002）
    await this._flushD1()
    this._broadcast({ type: 'dissolved' })
    for (const w of this.state.getWebSockets()) {
      try { w.close(1000, 'Room dissolved') } catch (_) {}
    }
    await this.state.storage.deleteAll()
    return json({ ok: true }, 200)
  }

  async _handleHttpStatus() {
    const [inventory, orders, isActive, sessionId, config, hostToken] = await Promise.all([
      this.state.storage.get('inventory').then(v => v ?? {}),
      this.state.storage.get('orders').then(v => v ?? {}),
      this.state.storage.get('isActive').then(v => v ?? false),
      this.state.storage.get('sessionId').then(v => v ?? ''),
      this.state.storage.get('config').then(v => v ?? null),
      this.state.storage.get('hostToken').then(v => v ?? null),
    ])
    const participants = this._getParticipants().map(p => ({
      name:   p.deviceName ?? '名前未設定',
      isHost: !!p.isHost,
      isDone: !!p.isDone,
    }))
    // 最近の変更（ホームの進行中のカードに流す・User 2026-10-07）。末尾のチャンクだけ読む。
    // 品目名・数量が入るので、Worker 側でログインしている店の端末にだけ渡す（index.js）
    const tail = await this.state.storage.list({ prefix: AUDIT_PREFIX, reverse: true, limit: 1 })
    let recent = []
    for (const chunk of tail.values()) if (Array.isArray(chunk)) recent = chunk.slice(-6)
    recent = recent.reverse().map(e => ({
      id: e.id, at: e.timestamp, item: e.ingredient, qty: e.totalQty, unit: e.unit ?? '',
      delta: e.delta ?? null, action: e.action ?? '', by: e.enteredBy ?? '',
    }))
    return new Response(JSON.stringify({
      recent,
      sessionId,
      isActive,
      itemCount:      Object.keys(inventory).length,
      orderItemCount: Object.keys(orders).length,
      totalItems:  Array.isArray(config?.order) ? config.order.length : null,
      participants,
      clientCount: participants.length,
      roomExists:  !!hostToken || isActive || participants.length > 0,
    }), { status: 200, headers: { 'Content-Type': 'application/json' } })
  }

  async webSocketMessage(ws, message) {
    const msg = parseMsg(message)
    if (msg === undefined) return
    try {
      await this._handleMessage(ws, msg)
    } catch (err) {
      console.error('[RoomDO] error:', msg?.type, err)
    }
    // 返事と配信が済んでから、溜まった操作ログを D1 へ（REC-002）。失敗しても棚卸は止めない
    await this._flushD1()
  }

  async _handleMessage(ws, msg) {
    const type = typeof msg?.type === 'string' ? msg.type : ''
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
      const att   = ws.deserializeAttachment() ?? {}
      const now   = Date.now()
      const start = att._rlTime ?? 0
      const count = att._rlCount ?? 0
      if (now - start <= WS_RATE_WINDOW_MS) {
        if (count >= WS_RATE_MAX_MSG) return
        ws.serializeAttachment({ ...att, _rlCount: count + 1 })
      } else {
        ws.serializeAttachment({ ...att, _rlTime: now, _rlCount: 1 })
      }
    }

    switch (msg.type) {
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

  async webSocketClose(ws, code, reason) {
    // 'leave' メッセージで既にブロードキャスト済みの場合は二重送信しない
    const attachment = ws.deserializeAttachment()
    if (attachment?.joined === true && !attachment.leftCleanly) {
      this._broadcast({ type: 'participants', list: this._getParticipants() })
    }
    replyClose(ws, code, reason)
  }

  async alarm() {
    // 参加中の端末が生存確認を続けている（自動応答した時刻が寿命の内）なら、ルームは使われている。延ばして残す
    const now = Date.now()
    const alive = this.state.getWebSockets().some(ws => {
      if (!this._isJoined(ws)) return false
      try { const t = this.state.getWebSocketAutoResponseTimestamp?.(ws); return !!t && now - t.getTime() < ROOM_TTL_MS } catch (_) { return false }
    })
    if (alive) { await this.state.storage.setAlarm(now + ROOM_TTL_MS); return }
    // 操作ログを D1 へ書き切るまで消さない（REC-002）。書けなければ10分後にもう一度（6回まで）
    if (!(await this._flushD1())) {
      const tries = ((await this.state.storage.get('d1Retry')) ?? 0) + 1
      if (tries <= D1_ALARM_RETRY_MAX) {
        await this.state.storage.put('d1Retry', tries)
        await this.state.storage.setAlarm(Date.now() + D1_ALARM_RETRY_MS)
        return
      }
      console.error('[RoomDO] audit outbox dropped after retries:', await this.state.storage.get('shopCode'))
    }
    for (const ws of this.state.getWebSockets()) {
      try { ws.close(1001, 'Room expired') } catch (_) {}
    }
    await this.state.storage.deleteAll()
  }

  // 店に1本の常時接続（SYNC-2 段2）: ルームが変わったら、一覧を見ている端末へ「ルームが変わった」。
  // 数えている間は何度も変わるので、3秒に1回までにまとめる（最後の変化は必ず届く）
  _feedRooms() {
    if (!this.env?.FEED || this._feedTimer) return
    this._feedTimer = setTimeout(async () => {
      this._feedTimer = null
      try {
        const code = this._feedCode ?? (this._feedCode = await this.state.storage.get('shopCode'))
        if (code) await notifyFeed(this.env, code, ['rooms'])
      } catch (_) {}
    }, FEED_THROTTLE_MS)
  }

  // 参加者への配信と接続の状態は roomPeers.ts、ホストの確かめは roomAuth.ts（ここは呼び口だけ）
  _broadcast(msg, exclude = null) {
    this._feedRooms()
    sendToJoined(this.state.getWebSockets(), msg, exclude)
  }
  _stripPricesForGuest(msg) { return stripPricesForGuest(msg) }
  _broadcastPriceAware(msg, exclude = null) {
    this._feedRooms()
    sendPriceAware(this.state.getWebSockets(), msg, exclude)
  }
  _noMoney(ws) { return noMoney(ws) }
  _isJoined(ws) { return isJoined(ws) }
  _isHost(ws) { return isHost(ws) }
  _isStoreProtected(shopCode) { return isStoreProtected(this.env, shopCode) }
  _hostSeesMoney(shopCode, rawToken) { return hostSeesMoney(this.env, shopCode, rawToken) }
  _hostAuthOk(shopCode, rawToken) { return hostAuthOk(this.env, shopCode, rawToken) }
  _getParticipants() { return participantsOf(this.state.getWebSockets()) }

  // 操作ログ・在庫の版・D1 への控えは roomAudit.ts（ここは呼び口だけ）
  _readAudit() { return this._audit.read() }
  _appendAudit(fields) { return this._audit.append(fields) }
  _nextRev() { return this._audit.nextRev() }
  _flushD1() { return this._audit.flush() }
  _clearAudit() { return this._audit.clear() }
  _recordIdFor(who) { return this._audit.recordIdFor(who) }
}
