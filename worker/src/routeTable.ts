// 経路の表と振り分け（TS-001 段階2・§16-9）。表そのもの（ROUTES・STORE_ROUTES）と各経路の処理は index.js。
// 上から順に見て、最初に当たった経路の応答を返す（undefined なら次へ）。方法は 'GET|HEAD' のように | で並べ、
// '*' はどれでも。道は文字か正規表現。DB 付きは env.DB が無ければ飛ばす。店の経路は /store/:code より後ろの道で見る

/** どの経路にも渡すもの */
export interface RouteCtx {
  request: Request
  env: Env
  ctx: ExecutionContext | undefined
  url: URL
  path: string
  origin: string
  allowedOrigin: string
}
/** 店の経路（/store/:code/…）に渡すもの。code は大文字にした店舗コード、subpath はその後ろの道 */
export interface StoreCtx extends RouteCtx {
  code: string
  subpath: string
}

/** DO へつなぐ応答（WebSocket）。待たずにそのまま返す（表にする前と同じ） */
export class Pass {
  readonly p: Promise<Response>
  constructor(p: Promise<Response>) { this.p = p }
}

/** 道が文字なら [道]、正規表現なら当たり */
export type RouteMatch = RegExpMatchArray | readonly [string]
export type RouteResult = Response | Pass | undefined
export type RouteHandler<C extends RouteCtx> = (c: C, m: RouteMatch) => RouteResult | Promise<RouteResult>
export interface Route<C extends RouteCtx> {
  methods: string[] | null
  pattern: string | RegExp
  handler: RouteHandler<C>
  db: boolean
}

export const DB = { db: true }
export const route = <C extends RouteCtx = RouteCtx>(method: string, pattern: string | RegExp, handler: RouteHandler<C>, { db = false }: { db?: boolean } = {}): Route<C> =>
  ({ methods: method === '*' ? null : method.split('|'), pattern, handler, db })
export const storeRoute = (method: string, pattern: string | RegExp, handler: RouteHandler<StoreCtx>): Route<StoreCtx> => route(method, pattern, handler, DB)

export async function dispatch<C extends RouteCtx>(routes: readonly Route<C>[], c: C, p: string): Promise<RouteResult> {
  for (const r of routes) {
    if ((r.db && !c.env.DB) || (r.methods && !r.methods.includes(c.request.method))) continue
    const m = typeof r.pattern === 'string' ? (r.pattern === p ? [p] as const : null) : p.match(r.pattern)
    if (!m) continue
    const res = await r.handler(c, m)
    if (res !== undefined) return res
  }
  return undefined
}
