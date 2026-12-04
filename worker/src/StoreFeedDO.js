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

const TICKET_MS = 60_000
const MAX_TICKETS = 200
const MAX_SOCKETS = 200
const KINDS = new Set(['tasks', 'checklists'])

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
    if (p === '/ticket' && request.method === 'POST') return this._ticket()
    if (p === '/notify' && request.method === 'POST') return this._notify(await request.json().catch(() => ({})))
    if (p === '/close' && request.method === 'POST') return this._closeAll()
    if (p === '/connect') return this._connect(request, url.searchParams.get('t') || '')
    return new Response('Not found', { status: 404 })
  }

  _ticket() {
    const now = Date.now()
    for (const [t, exp] of this._tickets) if (exp <= now) this._tickets.delete(t)
    if (this._tickets.size >= MAX_TICKETS) return Response.json({ error: 'busy' }, { status: 429 })
    const b = new Uint8Array(24)
    crypto.getRandomValues(b)
    const ticket = [...b].map(x => x.toString(16).padStart(2, '0')).join('')
    this._tickets.set(ticket, now + TICKET_MS)
    return Response.json({ ticket })
  }

  _connect(request, ticket) {
    if (request.headers.get('Upgrade') !== 'websocket') return new Response('WebSocket upgrade required', { status: 426 })
    const exp = this._tickets.get(ticket)
    this._tickets.delete(ticket)
    if (!exp || exp <= Date.now()) return new Response('ticket', { status: 401 })
    if (this.state.getWebSockets().length >= MAX_SOCKETS) return new Response('busy', { status: 429 })
    const { 0: client, 1: server } = new WebSocketPair()
    this.state.acceptWebSocket(server)
    server.send(JSON.stringify({ type: 'hello' }))
    return new Response(null, { status: 101, webSocket: client })
  }

  _notify(body) {
    const kinds = (Array.isArray(body?.kinds) ? body.kinds : []).filter(k => KINDS.has(k))
    if (!kinds.length) return Response.json({ sent: 0 })
    const msg = JSON.stringify({ type: 'changed', kinds })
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
    return Response.json({ ok: true })
  }

  // 端末からは ping（自動応答）以外を受けない
  async webSocketMessage(_ws, _message) {}
  async webSocketClose(ws, code) {
    try { ws.close(code === 1005 ? 1000 : code, 'bye') } catch (_) {}
  }
  async webSocketError(_ws) {}
}

/** 保存が成功した後に呼ぶ（待たない）。DO が無い・失敗しても保存は止めない */
export async function notifyFeed(env, code, kinds) {
  if (!env?.FEED || !code || !kinds?.length) return
  try {
    const stub = env.FEED.get(env.FEED.idFromName(`feed:${code}`))
    await stub.fetch('https://feed/notify', { method: 'POST', body: JSON.stringify({ kinds }) })
  } catch (e) {
    console.warn('[feed] notify failed:', e?.message ?? e)
  }
}

/** どの保存が、どの「変わった」になるか（書き込みの道 → 種類）。読むだけ・失敗は知らせない */
export function feedKindsFor(method, path, status) {
  if (method === 'GET' || method === 'HEAD' || method === 'OPTIONS') return null
  if (status < 200 || status >= 300) return null
  const m = path.match(/^\/store\/([A-Z]{4,8})\/(tasks|templates|checklists)(\/|$)/i)
  if (!m) return null
  const kind = m[2].toLowerCase() === 'checklists' ? 'checklists' : 'tasks'
  return { code: m[1].toUpperCase(), kinds: [kind] }
}
