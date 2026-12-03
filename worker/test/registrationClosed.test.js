// 新規登録の停止（User 2026-12-04「許可するまで停止」）。REGISTRATION_CLOSED="1" で店を作れない
import { describe, it, expect } from 'vitest'
import { createD1 } from './d1Harness.js'
import worker from '../src/index.js'

const req = (method, body) => new Request('https://worker.example/auth/register', {
  method, headers: { 'Content-Type': 'application/json', 'CF-Connecting-IP': '203.0.113.9' },
  ...(body ? { body: JSON.stringify(body) } : {}),
})

describe('新規登録の停止', () => {
  it('止めている間は GET が open:false、POST は 403 で店ができない', async () => {
    const h = createD1()
    const env = { DB: h.db, ALLOWED_ORIGIN: '', REGISTRATION_CLOSED: '1' }
    expect(await (await worker.fetch(req('GET'), env)).json()).toEqual({ open: false })
    const res = await worker.fetch(req('POST', { pin: '583920' }), env)
    expect(res.status).toBe(403)
    expect((await res.json()).code).toBe('registration_closed')
    expect((await h.db.prepare('SELECT COUNT(*) AS n FROM stores').first()).n).toBe(0)
  })
  it('止めていなければ受け付ける', async () => {
    const h = createD1()
    const env = { DB: h.db, ALLOWED_ORIGIN: '' }
    expect(await (await worker.fetch(req('GET'), env)).json()).toEqual({ open: true })
    expect((await worker.fetch(req('POST', { pin: '583920' }), env)).status).toBe(200)
  })
})
