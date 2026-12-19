// 本文の大きさの上限（SEC-05）。Worker の入口で、認証・D1・DO・R2 より前に1回だけ見る。
// 上限は経路の形で決め（BODY_LIMITS の最初に合うもの・無ければ既定）、どの経路にも効く（経路を足しても漏れない）。
// Content-Length が上限を超えれば読まずに断り、無い・偽る本文は上限まで読んで超えたら断る。
// 読んだ本文はそのまま渡し直すので、経路の側の検査（readJsonBodyWithLimit・MAX_PAYLOAD_BYTES）はこれまでどおり効く。
import { BODY_SLACK_BYTES, MAX_CONFIG_TOTAL_BYTES, MAX_MCP_BODY_BYTES, MAX_PAYLOAD_BYTES, MAX_SMALL_BODY_BYTES } from './constants.js'
import { IMAGE_UPLOAD_MAX_BYTES } from './imageHandler.js'

const STORE = '^/store/[^/]+'
export const BODY_LIMITS: readonly (readonly [RegExp, number])[] = [
  [new RegExp(`${STORE}/config(/patch)?$`), MAX_CONFIG_TOTAL_BYTES + BODY_SLACK_BYTES],
  [new RegExp(`${STORE}/images$`), IMAGE_UPLOAD_MAX_BYTES],
  [/^\/(auth|staff)\//, MAX_SMALL_BODY_BYTES],
  [/^\/errors$/, MAX_SMALL_BODY_BYTES],
  [/^\/oauth\//, MAX_SMALL_BODY_BYTES],   // AI のアプリの登録・トークン（誰でも呼べる。本文は小さい）
  [/^\/mcp$/, MAX_MCP_BODY_BYTES],        // AI の入口（品目・入庫をまとめて送る）
  [new RegExp(`${STORE}/(push/|presence$|feed/ticket$|owner-name$|store-name$|staff(/|$))`), MAX_SMALL_BODY_BYTES],
]
export const DEFAULT_BODY_BYTES = MAX_PAYLOAD_BYTES + BODY_SLACK_BYTES

export function bodyLimitFor(path: string): number {
  return BODY_LIMITS.find(([re]) => re.test(path))?.[1] ?? DEFAULT_BODY_BYTES
}

/** 断るときの本文（_status は入口が応答の状態にして消す） */
export interface BodyError {
  _status: number
  code: string
  error: string
}
/** 本文を読んだ結果。body は確かめる前 */
export interface BodyRead {
  body?: unknown
  error?: BodyError
}
interface Capped {
  bytes?: Uint8Array | null
  error?: BodyError
  skip?: boolean
}

// 呼ぶたびに新しく作る（resultResponse が _status を消すので、使い回すと2回目から 200 になる）
const TOO_LARGE = (): BodyError => ({ _status: 413, code: 'payload_too_large', error: 'リクエストデータが大きすぎます' })
const BAD_JSON = (): BodyError => ({ _status: 400, code: 'invalid_json', error: 'JSONが不正です' })

/** 本文を maxBytes まで読む。{ bytes } ／ { error }（超えた・読めない）／ { skip }（流れを持たない試験の偽物） */
async function readCapped(request: Request, maxBytes: number): Promise<Capped> {
  const declared = Number(request.headers.get('Content-Length') ?? '')
  if (Number.isFinite(declared) && declared > maxBytes) return { error: TOO_LARGE() }
  if (!request.body) return { bytes: null }
  if (typeof request.body.getReader !== 'function') return { skip: true }
  const reader = request.body.getReader()
  const chunks: Uint8Array[] = []
  let total = 0
  try {
    while (true) {
      const { done, value } = await reader.read()
      if (done) break
      const chunk = value instanceof Uint8Array ? value : new Uint8Array(value)
      total += chunk.byteLength
      if (total > maxBytes) {
        await reader.cancel().catch(() => {})
        return { error: TOO_LARGE() }
      }
      chunks.push(chunk)
    }
  } catch (_) {
    return { error: BAD_JSON() }
  } finally {
    reader.releaseLock()
  }
  const bytes = new Uint8Array(total)
  let offset = 0
  for (const c of chunks) { bytes.set(c, offset); offset += c.byteLength }
  return { bytes }
}

/** 入口の検査。{ request }（読んだ本文を詰め直した要求）／ { error }（413） */
export async function guardBody(
  request: Request, path: string,
): Promise<{ request: Request, error?: undefined } | { error: BodyError, request?: undefined }> {
  if (request.method === 'GET' || request.method === 'HEAD' || request.method === 'OPTIONS') return { request }
  const r = await readCapped(request, bodyLimitFor(path))
  if (r.error) return { error: r.error }
  if (r.skip || r.bytes === null) return { request }
  return { request: new Request(request, { body: r.bytes }) }
}

/** JSON の本文を maxBytes まで読んで解く。{ body } ／ { error } */
export async function readJsonBodyWithLimit(request: Request, maxBytes: number): Promise<BodyRead> {
  const r = await readCapped(request, maxBytes)
  if (r.error) return { error: r.error }
  if (r.skip) {
    // 流れを持たない試験の偽物は、解いてから大きさを見る
    try {
      const body = await request.json()
      if (new TextEncoder().encode(JSON.stringify(body)).byteLength > maxBytes) return { error: TOO_LARGE() }
      return { body }
    } catch (_) { return { error: BAD_JSON() } }
  }
  try {
    // ignoreBOM: false は既定の値（workers-types の型が両方を求める）
    return { body: JSON.parse(new TextDecoder('utf-8', { fatal: true, ignoreBOM: false }).decode(r.bytes ?? new Uint8Array())) }
  } catch (_) { return { error: BAD_JSON() } }
}
