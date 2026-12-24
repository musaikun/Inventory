// Worker の応答の部品（TS-001 段階2・§16-9）: 許可する Origin・CORS の見出し・JSON の応答。
// 経路の表（index.js）と、操作者・権限を決める所（routeGuards.ts）が使う
import { dotField } from './unknownField.js'

// 配信元の Pages project の host。**この project へ deploy できるのは所有者だけ**なので、
// サブドメイン（preview）ごと許可する。Pages の preview URL は
//   - 固定alias        : `develop.<project>.pages.dev`
//   - deployment hash  : `568e490f.<project>.pages.dev`  ← 毎回変わる
// の2種類があり、hash 側は事前に列挙できない。だからここは host 単位で持つ。
//
// **`inventory-app` と `inventory-app-c40` は別物**。実際に配信されているのは `-c40` 付き。
// 2026-08-28、任意Originを反射する旧Workerから現行Workerへ入れ替えた直後、
// `-c40` が入っていなかったせいでフロントが全滅した（`Failed to fetch` = preflight が
// 403 で Access-Control-Allow-Origin を返さない）。旧Workerが緩く、名前も似ていたため、
// 入れ替えるまで食い違いが表面化しなかった。→ 回帰testは test/corsOrigins.test.js
const PAGES_HOSTS = ['inventory-app-c40.pages.dev', 'inventory-app.pages.dev']

// 許可オリジン判定（フェイルクローズ・S-E）。ALLOWED_ORIGIN（カンマ区切りの完全一致）に加え、
// 上記 Pages project とそのサブドメイン、ローカル開発（localhost / 127.0.0.1）を許可する。
// それ以外の Origin は拒否。
// Origin ヘッダ無し（同一オリジン・WebSocket・server-to-server）は従来どおり通す。
export function isAllowedOrigin(origin: string, allowedOrigin: string): boolean {
  if (!origin) return true
  const list = String(allowedOrigin || '').split(',').map(s => s.trim()).filter(Boolean)
  if (list.includes(origin)) return true
  try {
    const { hostname: h, protocol } = new URL(origin)
    // Pages は https のみで配信される。http を許すと、同じ host名の平文Originまで通る。
    if (protocol === 'https:' && PAGES_HOSTS.some(p => h === p || h.endsWith(`.${p}`))) return true
    if (h === 'localhost' || h === '127.0.0.1') return true
  } catch (_) { /* 不正な Origin は不許可 */ }
  return false
}

export function corsHeaders(origin: string, allowedOrigin: string): Record<string, string> {
  const headers: Record<string, string> = {
    'Access-Control-Allow-Methods': 'GET, POST, PUT, DELETE, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type, Authorization, X-Token-Rotate',
    // サーバーの時刻（CLOCK-001）。端末はこれで自分の時計のずれを直す。X-Auth-Token は入れ替えた新しいトークン（SEC-006）
    'Access-Control-Expose-Headers': 'X-Server-Time, X-Auth-Token',
    'X-Server-Time': String(Date.now()),
    'Vary': 'Origin',
  }
  // 許可した Origin のみを個別に反映（ワイルドカード '*' は使わない＝フェイルクローズ）。
  if (origin && isAllowedOrigin(origin, allowedOrigin)) {
    headers['Access-Control-Allow-Origin'] = origin
  }
  return headers
}

export function jsonResponse(body: unknown, status: number, origin: string, allowedOrigin: string): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', ...corsHeaders(origin, allowedOrigin) },
  })
}

// ハンドラ戻り値の { _status } をHTTPステータスへ変換して返す（本文からは除去）。
// 答えの形はハンドラごとに違うので unknown で受ける（_status は HTTP の状態。無ければ 200。null なら JS と同じく投げる）
export function resultResponse(result: unknown, origin: string, allowedOrigin: string): Response {
  const status = Number(dotField(result, '_status') ?? 200)
  // 写してから外す。使い回す定数（409 の返事など）から消すと、2回目からが 200 になる
  const body: unknown = typeof result === 'object' && result !== null && !Array.isArray(result) ? { ...result } : result
  if (typeof body === 'object' && body !== null) Reflect.deleteProperty(body, '_status')
  return jsonResponse(body, status, origin, allowedOrigin)
}
