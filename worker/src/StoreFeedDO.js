import { handlePresenceBeat } from './presenceHandler.js'
import { replyClose } from './wsClose.js'
import { encodeMsg, sendMsg } from '../../shared/wsMessage.js'

// 店に1本の常時接続（SYNC-2・D-053）。1店＝1つの Durable Object（名前 `feed:<店舗コード>`）。
//
// - 流すのは「変わった」という知らせだけ（{ type:'changed', kinds:['tasks'] }）。中身は流さない。
//   端末は知らせを受けたら、今ある読み込み（認証つきの API）で最新を取りに行く。
//   だから、ここを通って読めるものは何もない（止められたスタッフがつながったままでも中身は読めない）。
// - 知らせを出すのは Worker（保存が成功した後・index.js の notifyFeed）。
// - つなぐ前に、ログインしている端末が切符（1回だけ・60秒）をもらう（/store/:code/feed/ticket）。
//   WebSocket はヘッダにトークンを載せられないので、トークンを URL に出さないため。
// - 休止（Hibernation）の接続にする。つないでいるだけの間は DO が起きない（費用が積み上がらない）。
//   端末からの "ping" も DO を起こさずに "pong" を返す。
// - 保存は使わない（切符はメモリ。DO が入れ替わって切符が消えたら、端末はもう一度もらい直す）。
// - 在席（段2）: つないでいる間＝アプリを開いている。つないだとき・90秒ごと（alarm・つないでいる人がいる間だけ）に
//   work_sessions へ「開いている」を書き、最後の1本が切れたら「閉じた」。端末の 90秒ごとの POST /presence の代わり。
//   ping が 2分半届いていない接続は、切れたものとして閉じる（電波が切れたまま残る接続）。

const TICKET_MS = 60_000
const MAX_TICKETS = 200
const MAX_SOCKETS = 200
const KINDS = new Set(['tasks', 'checklists', 'rooms', 'stock', 'orders'])
const BEAT_MS = 90_000
const STALE_MS = 150_000

export class StoreFeedDO {
  constructor(state, env) {
    this.state = state
    this.env = env
    this._tickets = new Map()   // ticket -> 期限（ms）
    try { state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')) } catch (_) {}
  }

  async fetch(request) {
    const url = new URL(request.url)
    const p = url.pathname
    const c = url.searchParams.get('code')
    if (c && /^[A-Z]{4,8}$/.test(c) && this._shop !== c) {
      this._shop = c
      try { if ((await this.state.storage.get('code')) !== c) await this.state.storage.put('code', c) } catch (_) {}
    }
    if (p === '/ticket' && request.method === 'POST') return this._ticket(await request.json().catch(() => ({})))
    if (p === '/notify' && request.method === 'POST') return this._notify(await request.json().catch(() => ({})))
    if (p === '/close' && request.method === 'POST') return this._closeAll()
    if (p === '/connect') return this._connect(request, url.searchParams.get('t') || '')
    return new Response('Not found', { status: 404 })
  }

  _ticket(body) {
    const now = Date.now()
    for (const [t, v] of this._tickets) if (v.exp <= now) this._tickets.delete(t)
    if (this._tickets.size >= MAX_TICKETS) return Response.json({ error: 'busy' }, { status: 429 })
    const b = new Uint8Array(24)
    crypto.getRandomValues(b)
    const ticket = [...b].map(x => x.toString(16).padStart(2, '0')).join('')
    const a = body?.actor
    const actor = a?.id ? { id: String(a.id).slice(0, 64), name: String(a.name ?? '').slice(0, 40), staff: !!a.staff } : null
    this._tickets.set(ticket, { exp: now + TICKET_MS, actor })
    return Response.json({ ticket })
  }

  async _connect(request, ticket) {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('WebSocket upgrade required', { status: 426 })
    const t = this._tickets.get(ticket)
    this._tickets.delete(ticket)
    if (!t || t.exp <= Date.now()) return new Response('ticket', { status: 401 })
    if (this.state.getWebSockets().length >= MAX_SOCKETS) return new Response('busy', { status: 429 })
    const { 0: client, 1: server } = new WebSocketPair()
    this.state.acceptWebSocket(server)
    try { server.serializeAttachment({ actor: t.actor, at: Date.now() }) } catch (_) {}
    sendMsg(server, { type: 'hello', presence: !!t.actor })
    if (t.actor) {
      await this._beat(t.actor, 'on')
      try { if (!(await this.state.storage.getAlarm())) await this.state.storage.setAlarm(Date.now() + BEAT_MS) } catch (_) {}
    }
    return new Response(null, { status: 101, webSocket: client })
  }

  _notify(body) {
    const kinds = (Array.isArray(body?.kinds) ? body.kinds : []).filter(k => KINDS.has(k))
    if (!kinds.length) return Response.json({ sent: 0 })
    const msg = encodeMsg({ type: 'changed', kinds })
    let sent = 0
    for (const ws of this.state.getWebSockets()) {
      try { ws.send(msg); sent++ } catch (_) {}
    }
    return Response.json({ sent })
  }

  /** 店の削除: つないでいる端末を切る */
  _closeAll() {
    for (const ws of this.state.getWebSockets()) {
      try { ws.close(1000, 'closed') } catch (_) {}
    }
    this._tickets.clear()
    this.state.storage.deleteAlarm?.().catch?.(() => {})
    return Response.json({ ok: true })
  }

  // ── 在席（段2）──
  async _code() {
    if (!this._shop) { try { this._shop = (await this.state.storage.get('code')) ?? null } catch (_) {} }
    return this._shop ?? null
  }
  async _beat(actor, state) {
    const code = await this._code()
    if (!actor?.id || !code || !this.env?.DB) return
    try { await handlePresenceBeat(this.env.DB, code, actor, state) } catch (e) { console.warn('[feed] presence failed:', e?.message ?? e) }
  }
  _actorOf(ws) { try { return ws.deserializeAttachment()?.actor ?? null } catch (_) { return null } }
  _lastSeen(ws) {
    let at = 0
    try { at = ws.deserializeAttachment()?.at ?? 0 } catch (_) {}
    try { const d = this.state.getWebSocketAutoResponseTimestamp?.(ws); if (d) at = Math.max(at, d.getTime()) } catch (_) {}
    return at
  }

  /** 90秒ごと: つないでいる人へ「開いている」。ping の途絶えた接続は閉じる。誰もいなければ止まる */
  async alarm() {
    const now = Date.now()
    const live = new Map()
    for (const ws of this.state.getWebSockets()) {
      if (now - this._lastSeen(ws) > STALE_MS) { await this._gone(ws); try { ws.close(1001, 'stale') } catch (_) {} continue }
      const a = this._actorOf(ws)
      if (a?.id) live.set(a.id, a)
    }
    for (const a of live.values()) await this._beat(a, 'on')
    if (live.size) await this.state.storage.setAlarm(now + BEAT_MS)
  }

  /** この接続が切れた: 同じ人のほかの接続が無ければ「閉じた」 */
  async _gone(ws) {
    const a = this._actorOf(ws)
    if (!a?.id) return
    try { ws.serializeAttachment({ actor: null, at: 0 }) } catch (_) {}   // 2回数えない
    const others = this.state.getWebSockets().some(o => o !== ws && this._actorOf(o)?.id === a.id)
    if (!others) await this._beat(a, 'off')
  }

  // 端末からは ping（自動応答）以外を受けない
  async webSocketMessage(_ws, _message) {}
  async webSocketClose(ws, code, reason) {
    await this._gone(ws)
    replyClose(ws, code, reason)
  }
  async webSocketError(ws) { await this._gone(ws) }
}

/** 保存が成功した後に呼ぶ（待たない）。DO が無い・失敗しても保存は止めない */
export async function notifyFeed(env, code, kinds) {
  if (!env?.FEED || !code || !kinds?.length) return
  try {
    const stub = env.FEED.get(env.FEED.idFromName(`feed:${code}`))
    await stub.fetch(`https://feed/notify?code=${code}`, { method: 'POST', body: JSON.stringify({ kinds }) })
  } catch (e) {
    console.warn('[feed] notify failed:', e?.message ?? e)
  }
}

/** どの保存が、どの「変わった」になるか（書き込みの道 → 種類）。読むだけ・失敗は知らせない */
export function feedKindsFor(method, path, status) {
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return null
  if (status < 200 || status >= 300) return null
  // 棚卸・発注の回が増えた・終わった・戻った（数えている途中の保存 /lines は知らせない。数の変化はルームが知らせる）。
  // 完了・再開は在庫の数（最後の棚卸）も変わる（段3）
  const r = path.match(/^\/store\/([A-Z]{4,8})\/sessions(\/[0-9a-f-]{36}(\/(complete|reopen|restore))?|\/purge-unfinished)?$/i)
  if (r) return { code: r[1].toUpperCase(), kinds: /\/(complete|reopen)$/i.test(path) ? ['rooms', 'stock'] : ['rooms'] }
  // 段3: 在庫の数（入出庫・完了した棚卸の訂正・過去の棚卸の取込）、発注の記録、申し送り
  const s3 = path.match(/^\/store\/([A-Z]{4,8})\/(movements|history|imports|orders)(\/|$)/i)
  if (s3) {
    const w = s3[2].toLowerCase()
    return { code: s3[1].toUpperCase(), kinds: [w === 'orders' ? 'orders' : 'stock'] }
  }
  const m = path.match(/^\/store\/([A-Z]{4,8})\/(tasks|templates|checklists)(\/|$)/i)
  if (!m) return null
  const kind = m[2].toLowerCase() === 'checklists' ? 'checklists' : 'tasks'
  return { code: m[1].toUpperCase(), kinds: [kind] }
}
