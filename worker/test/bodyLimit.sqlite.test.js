/**
 * 本文の大きさの上限（SEC-05）。Worker の全経路（入口の index から読む）へ、上限を1バイト超える本文を送り、
 * 認証・D1・DO・R2 より前に 413 で断ることを見る。Content-Length を付けた場合と、付けずに流した場合の両方。
 * scripts/health/ledgers.mjs が同じ経路の一覧と、この名前（BODY_TITLE）でテストの結果を読む。
 */
import { describe, it, expect } from 'vitest'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { createD1 } from './d1Harness.js'
import worker from '../src/index.js'
import { bodyLimitFor, DEFAULT_BODY_BYTES } from '../src/bodyLimit.js'
import { MAX_SMALL_BODY_BYTES } from '../src/constants.js'
import { extractWorkerRoutes } from '../../scripts/check-api-contract.mjs'
import { workerEntry } from '../../scripts/sourceFiles.mjs'

const A = 'SHOPAA'
// 入口は wrangler.toml の main から探す（.ts へ改名しても、上の import と同じファイルを文字で読む。TS-001 段階0a）
const REPO = fileURLToPath(new URL('../../', import.meta.url))
const ROUTES = extractWorkerRoutes(readFileSync(new URL(workerEntry(REPO), new URL('../../', import.meta.url)), 'utf8'))
const sample = (shape) => shape.replace(/^\/store\/\*/, `/store/${A}`).replace(/\*/g, 'x1')

function setup() {
  const h = createD1()
  h.seedStore(A)
  const touched = []
  const DB = new Proxy(h.db, { get: (t, k) => { if (['prepare', 'batch', 'exec'].includes(k)) touched.push(`DB.${k}`); const v = t[k]; return typeof v === 'function' ? v.bind(t) : v } })
  const ns = (name) => ({ idFromName: (n) => n, get: () => ({ fetch: async () => { touched.push(name); return new Response('{}') } }) })
  const IMAGES = new Proxy({}, { get: (_, k) => async () => { touched.push(`IMAGES.${String(k)}`); return null } })
  return { env: { DB, ALLOWED_ORIGIN: 'https://app.test', ROOMS: ns('ROOMS'), FEED: ns('FEED'), IMAGES }, touched }
}

const send = (env, path, bytes, { declare }) => {
  const body = 'a'.repeat(bytes)
  const headers = { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.9', ...(declare ? { 'Content-Length': String(bytes) } : {}) }
  // 宣言しない場合は流れで送る（Content-Length を持たない）
  const init = declare ? { body } : { body: new Blob([body]).stream(), duplex: 'half' }
  return worker.fetch(new Request(`https://w.test${path}`, { method: 'POST', headers, ...init }), env, { waitUntil: () => {} })
}

describe('本文の上限', () => {
  it('経路の一覧が読めている', () => expect(ROUTES.length).toBeGreaterThan(40))

  it.each(ROUTES)('%s は上限を超えた本文を、処理の前に 413 で断る', async (shape) => {
    const path = sample(shape), limit = bodyLimitFor(path)
    for (const declare of [true, false]) {
      const { env, touched } = setup()
      const res = await send(env, path, limit + 1, { declare })
      expect(res.status, `${shape} declare=${declare}`).toBe(413)
      expect((await res.json()).code).toBe('payload_too_large')
      expect(touched, shape).toEqual([])
    }
  })

  it('上限ちょうどの本文は入口を通る（経路の側の検査へ進む）', async () => {
    for (const path of ['/auth/login', `/store/${A}/inventory`]) {
      const { env } = setup()
      const res = await send(env, path, bodyLimitFor(path), { declare: false })
      expect(res.status, path).not.toBe(413)
    }
  })

  it('小さい本文だけの経路は小さい上限、それ以外は既定', () => {
    expect(bodyLimitFor('/auth/login')).toBe(MAX_SMALL_BODY_BYTES)
    expect(bodyLimitFor(`/store/${A}/staff/st_1/stop`)).toBe(MAX_SMALL_BODY_BYTES)
    expect(bodyLimitFor(`/store/${A}/sessions`)).toBe(DEFAULT_BODY_BYTES)
    expect(bodyLimitFor(`/store/${A}/config`)).toBeGreaterThan(DEFAULT_BODY_BYTES)
  })

  it('Content-Length を小さく偽っても、読んだ量で断る', async () => {
    const { env, touched } = setup()
    const big = 'a'.repeat(MAX_SMALL_BODY_BYTES + 10)
    const req = new Request('https://w.test/auth/login', { method: 'POST', headers: { 'Content-Length': '10' }, body: new Blob([big]).stream(), duplex: 'half' })
    const res = await worker.fetch(req, env, { waitUntil: () => {} })
    expect(res.status).toBe(413)
    expect(touched).toEqual([])
  })
})
