// エラーを読む口 GET /ops/errors（HARN-001 の A）と、受け口 POST /errors（OBS-001）
import { describe, it, expect } from 'vitest'
import { createD1 } from './d1Harness.js'
import worker from '../src/index.js'

const KEY = 'k'.repeat(48)
const get = (headers = {}, q = '') => new Request(`https://worker.example/ops/errors${q}`, { headers: { 'CF-Connecting-IP': '203.0.113.7', ...headers } })
const post = (errors, ip = '203.0.113.8') => new Request('https://worker.example/errors', {
  method: 'POST', headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': ip }, body: JSON.stringify({ errors }),
})

describe('GET /ops/errors', () => {
  it('鍵が無い環境では口が無い（404）', async () => {
    const h = createD1()
    expect((await worker.fetch(get({ 'X-Ops-Key': KEY }), { DB: h.db, ALLOWED_ORIGIN: '' })).status).toBe(404)
  })
  it('鍵が無い・違うと 401、続けて間違えると 429', async () => {
    const h = createD1()
    const env = { DB: h.db, ALLOWED_ORIGIN: '', OPS_READ_KEY: KEY }
    expect((await worker.fetch(get(), env)).status).toBe(401)
    let last
    for (let i = 0; i < 12; i++) last = (await worker.fetch(get({ 'X-Ops-Key': 'x' + KEY.slice(1) }), env)).status
    expect(last).toBe(429)
    expect((await worker.fetch(get({ 'X-Ops-Key': KEY }), env)).status).toBe(429)   // 止めている間は正しい鍵でも
  })
  it('正しい鍵で、受けたエラーの要約を返す（店舗コード・端末の情報は返さない）', async () => {
    const h = createD1()
    const env = { DB: h.db, ALLOWED_ORIGIN: '', OPS_READ_KEY: KEY }
    const e = { kind: 'error', message: 'x is undefined', stack: 'at f (app.js:1:2)', path: '/home', version: '0.284.40' }
    expect((await worker.fetch(post([e]), env)).status).toBe(200)
    expect((await worker.fetch(post([e]), env)).status).toBe(200)
    const res = await worker.fetch(get({ 'X-Ops-Key': KEY }, '?days=1'), env)
    expect(res.status).toBe(200)
    const body = await res.json()
    expect(body.days).toBe(1)
    expect(body.rows).toHaveLength(1)
    expect(body.rows[0]).toMatchObject({ source: 'app', kind: 'error', n: 2, message: 'x is undefined', path: '/home', version: '0.284.40' })
    expect(Object.keys(body.rows[0])).not.toContain('shop_code')
    expect(Object.keys(body.rows[0])).not.toContain('ua')
  })
})
