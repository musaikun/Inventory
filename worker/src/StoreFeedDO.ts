import { handlePresenceBeat } from './presenceHandler.js'
import { replyClose } from './wsClose.js'
import { encodeFeedServerMsg, sendFeedServerMsg } from '../../shared/wsMessage.js'
import { getField } from './unknownField.js'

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
const KINDS: ReadonlySet<string> = new Set(['tasks', 'checklists', 'rooms', 'stock', 'orders'])
const BEAT_MS = 90_000
const STALE_MS = 150_000

/** 切符をもらった人（在席に使う）。切符を出すときに文字へ揃える */
interface FeedActor { id: string, name: string, staff: boolean }
/** 接続に付ける印（serializeAttachment） */
interface FeedAttachment { actor: FeedActor | null, at: number }

// 接続の印から人を読む（印を書くのはこのファイルだけ。id が文字の人か null）
const _asActor = (v: unknown): FeedActor | null => {
  const id = getField(v, 'id'), name = getField(v, 'name'), staff = getField(v, 'staff')
  return typeof id === 'string' && typeof name === 'string' && typeof staff === 'boolean' ? { id, name, staff } : null
}

export class StoreFeedDO {
  state: DurableObjectState
  env: Env
  _tickets: Map<string, { exp: number, actor: FeedActor | null }>
  _shop?: string | null

  constructor(state: DurableObjectState, env: Env) {
    this.state = state
    this.env = env
    this._tickets = new Map()   // ticket -> 期限（ms）
    try { state.setWebSocketAutoResponse(new WebSocketRequestResponsePair('ping', 'pong')) } catch { /* 古い実行環境・閉じた接続では使えない。既定のまま */ }
  }

  async fetch(request: Request): Promise<Response> {
    const url = new URL(request.url)
    const p = url.pathname
    const c = url.searchParams.get('code')
    if (c && /^[A-Z]{4,8}$/.test(c) && this._shop !== c) {
      this._shop = c
      try { if ((await this.state.storage.get('code')) !== c) await this.state.storage.put('code', c) } catch { /* 端末に保存できない・読めないときは諦める */ }
    }
    if (p === '/ticket' && request.method === 'POST') return this._ticket(await request.json().catch(() => ({})))
    if (p === '/notify' && request.method === 'POST') return this._notify(await request.json().catch(() => ({})))
    if (p === '/close' && request.method === 'POST') return this._closeAll()
    if (p === '/connect') return this._connect(request, url.searchParams.get('t') || '')
    return new Response('Not found', { status: 404 })
  }

  _ticket(body: unknown): Response {
    const now = Date.now()
    for (const [t, v] of this._tickets) if (v.exp <= now) this._tickets.delete(t)
    if (this._tickets.size >= MAX_TICKETS) return Response.json({ error: 'busy' }, { status: 429 })
    const b = new Uint8Array(24)
    crypto.getRandomValues(b)
    const ticket = [...b].map(x => x.toString(16).padStart(2, '0')).join('')
    const a = getField(body, 'actor')
    const aid = getField(a, 'id')
    const actor: FeedActor | null = aid ? { id: String(aid).slice(0, 64), name: String(getField(a, 'name') ?? '').slice(0, 40), staff: !!getField(a, 'staff') } : null
    this._tickets.set(ticket, { exp: now + TICKET_MS, actor })
    return Response.json({ ticket })
  }

  async _connect(request: Request, ticket: string): Promise<Response> {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('WebSocket upgrade required', { status: 426 })
    const t = this._tickets.get(ticket)
    this._tickets.delete(ticket)
    if (!t || t.exp <= Date.now()) return new Response('ticket', { status: 401 })
    if (this.state.getWebSockets().length >= MAX_SOCKETS) return new Response('busy', { status: 429 })
    const { 0: client, 1: server } = new WebSocketPair()
    this.state.acceptWebSocket(server)
    try { server.serializeAttachment({ actor: t.actor, at: Date.now() } satisfies FeedAttachment) } catch { /* 古い実行環境・閉じた接続では使えない。既定のまま */ }
    sendFeedServerMsg(server, { type: 'hello', presence: !!t.actor })
    if (t.actor) {
      await this._beat(t.actor, 'on')
      try { if (!(await this.state.storage.getAlarm())) await this.state.storage.setAlarm(Date.now() + BEAT_MS) } catch { /* 端末に保存できない・読めないときは諦める */ }
    }
    return new Response(null, { status: 101, webSocket: client })
  }

  _notify(body: unknown): Response {
    const raw = getField(body, 'kinds')
    // 種類の集まりは文字だけなので、文字でない値は前も has で外れた
    const kinds = (Array.isArray(raw) ? raw : []).filter((k: unknown): k is string => typeof k === 'string' && KINDS.has(k))
    if (!kinds.length) return Response.json({ sent: 0 })
    const msg = encodeFeedServerMsg({ type: 'changed', kinds })
    let sent = 0
    for (const ws of this.state.getWebSockets()) {
      try { ws.send(msg); sent++ } catch { /* 閉じた接続には送れない。続ける */ }
    }
    return Response.json({ sent })
  }

  /** 店の削除: つないでいる端末を切る */
  _closeAll(): Response {
    for (const ws of this.state.getWebSockets()) {
      try { ws.close(1000, 'closed') } catch { /* 閉じた接続には送れない。続ける */ }
    }
    this._tickets.clear()
    this.state.storage.deleteAlarm?.().catch?.(() => {})
    return Response.json({ ok: true })
  }

  // ── 在席（段2）──
  async _code(): Promise<string | null> {
    if (!this._shop) { try { this._shop = (await this.state.storage.get<string>('code')) ?? null } catch { /* 端末に保存できない・読めないときは諦める */ } }
    return this._shop ?? null
  }
  async _beat(actor: FeedActor | null, state: 'on' | 'off'): Promise<void> {
    const code = await this._code()
    if (!actor?.id || !code || !this.env?.DB) return
    try { await handlePresenceBeat(this.env.DB, code, actor, state) } catch (e) { console.warn('[feed] presence failed:', getField(e, 'message') ?? e) }
  }
  _actorOf(ws: WebSocket): FeedActor | null { try { const att: unknown = ws.deserializeAttachment(); return _asActor(getField(att, 'actor')) } catch { return null } }
  _lastSeen(ws: WebSocket): number {
    let at = 0
    // 印の at は数（Math.max も引き算も数にしてから比べる）
    try { const att: unknown = ws.deserializeAttachment(); at = Number(getField(att, 'at') ?? 0) } catch { /* 古い実行環境・閉じた接続では使えない。既定のまま */ }
    try { const d = this.state.getWebSocketAutoResponseTimestamp?.(ws); if (d) at = Math.max(at, d.getTime()) } catch { /* 古い実行環境・閉じた接続では使えない。既定のまま */ }
    return at
  }

  /** 90秒ごと: つないでいる人へ「開いている」。ping の途絶えた接続は閉じる。誰もいなければ止まる */
  async alarm(): Promise<void> {
    const now = Date.now()
    const live = new Map<string, FeedActor>()
    for (const ws of this.state.getWebSockets()) {
      if (now - this._lastSeen(ws) > STALE_MS) { await this._gone(ws); try { ws.close(1001, 'stale') } catch { /* 閉じた接続には送れない。続ける */ } continue }
      const a = this._actorOf(ws)
      if (a?.id) live.set(a.id, a)
    }
    for (const a of live.values()) await this._beat(a, 'on')
    if (live.size) await this.state.storage.setAlarm(now + BEAT_MS)
  }

  /** この接続が切れた: 同じ人のほかの接続が無ければ「閉じた」 */
  async _gone(ws: WebSocket): Promise<void> {
    const a = this._actorOf(ws)
    if (!a?.id) return
    try { ws.serializeAttachment({ actor: null, at: 0 } satisfies FeedAttachment) } catch { /* 古い実行環境・閉じた接続では使えない。既定のまま */ }   // 2回数えない
    const others = this.state.getWebSockets().some(o => o !== ws && this._actorOf(o)?.id === a.id)
    if (!others) await this._beat(a, 'off')
  }

  // 端末からは ping（自動応答）以外を受けない
  async webSocketMessage(_ws: WebSocket, _message: string | ArrayBuffer): Promise<void> {}
  async webSocketClose(ws: WebSocket, code: number, reason: string): Promise<void> {
    await this._gone(ws)
    replyClose(ws, code, reason)
  }
  async webSocketError(ws: WebSocket): Promise<void> { await this._gone(ws) }
}

/** 保存が成功した後に呼ぶ（待たない）。DO が無い・失敗しても保存は止めない */
export async function notifyFeed(env: Pick<Env, 'FEED'> | null | undefined, code: string, kinds: readonly string[] | null | undefined): Promise<void> {
  if (!env?.FEED || !code || !kinds?.length) return
  try {
    const stub = env.FEED.get(env.FEED.idFromName(`feed:${code}`))
    await stub.fetch(`https://feed/notify?code=${code}`, { method: 'POST', body: JSON.stringify({ kinds }) })
  } catch (e) {
    console.warn('[feed] notify failed:', getField(e, 'message') ?? e)
  }
}

/** どの保存が、どの「変わった」になるか（書き込みの道 → 種類）。読むだけ・失敗は知らせない */
export function feedKindsFor(method: string, path: string, status: number): { code: string, kinds: string[] } | null {
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return null
  if (status < 200 || status >= 300) return null
  // 棚卸・発注の回が増えた・終わった・戻った（数えている途中の保存 /lines は知らせない。数の変化はルームが知らせる）。
  // 完了・再開は在庫の数（最後の棚卸）も変わる（段3）
  const r = path.match(/^\/store\/([A-Z]{4,8})\/sessions(\/[0-9a-f-]{36}(\/(complete|reopen|restore))?|\/purge-unfinished)?$/i)
  // 組（[A-Z]{4,8}）は当たれば必ずある
  if (r) return { code: r[1]!.toUpperCase(), kinds: /\/(complete|reopen)$/i.test(path) ? ['rooms', 'stock'] : ['rooms'] }
  // 段3: 在庫の数（入出庫・完了した棚卸の訂正・過去の棚卸の取込）、発注の記録、申し送り
  const s3 = path.match(/^\/store\/([A-Z]{4,8})\/(movements|history|imports|orders)(\/|$)/i)
  if (s3) {
    const w = s3[2]!.toLowerCase()
    return { code: s3[1]!.toUpperCase(), kinds: [w === 'orders' ? 'orders' : 'stock'] }
  }
  const m = path.match(/^\/store\/([A-Z]{4,8})\/(tasks|templates|checklists)(\/|$)/i)
  if (!m) return null
  const kind = m[2]!.toLowerCase() === 'checklists' ? 'checklists' : 'tasks'
  return { code: m[1]!.toUpperCase(), kinds: [kind] }
}
