// 根幹: トークンの入れ替え（SEC-006・User決定 2026-12-03）。
// 古くなったトークンは使ううちに新しいものへ替わり、替わった後に古いものを使われたら（盗まれた疑い）一式を失効させる
import { test, expect } from '@playwright/test'
import { createHash } from 'node:crypto'
import { WORKER, api, newStore } from './client.js'
import { localSql as sql } from '../helpers.js'

const hash = t => 'h1:' + createHash('sha256').update(t).digest('hex')
/** 発行から time ミリ秒たったことにする */
function age(token, ms) {
  const iso = new Date(Date.now() - ms).toISOString()
  sql(`UPDATE auth_tokens SET created_at = '${iso}' WHERE token = '${hash(token)}'`)
}
async function get(code, token, rotate = true) {
  const res = await fetch(`${WORKER}/store/${code}/tasks`, {
    headers: { Authorization: `Bearer ${token}`, ...(rotate ? { 'X-Token-Rotate': '1' } : {}) },
  })
  return { status: res.status, next: res.headers.get('x-auth-token') }
}

test('ブラウザから入れ替えを頼め、新しいトークンを読める（CORS）', async () => {
  const res = await fetch(`${WORKER}/store/ABCDEF/tasks`, {
    method: 'OPTIONS',
    headers: { Origin: 'http://localhost:5173', 'Access-Control-Request-Method': 'GET', 'Access-Control-Request-Headers': 'authorization,x-token-rotate' },
  })
  expect((res.headers.get('access-control-allow-headers') || '').toLowerCase()).toContain('x-token-rotate')
  const { code, token } = await newStore()
  const r = await api('GET', `/store/${code}/tasks`, { token })
  expect((r.headers.get('access-control-expose-headers') || '').toLowerCase()).toContain('x-auth-token')
})

test('発行から1日たつまでは入れ替えない。頼まなければ入れ替えない', async () => {
  const { code, token } = await newStore()
  expect((await get(code, token)).next).toBeNull()
  age(token, 25 * 3_600_000)
  expect((await get(code, token, false)).next).toBeNull()
})

test('1日たったトークンは新しいものへ替わり、少しの間は古い方も通る。猶予の後に古い方を使うと一式が失効する', async () => {
  const { code, token } = await newStore()
  age(token, 25 * 3_600_000)
  const r = await get(code, token)
  expect(r.status).toBe(200)
  expect(r.next).toBeTruthy()
  expect(r.next).not.toBe(token)
  // 同時に出ていた要求（古いトークン）も猶予の間は通り、二重に入れ替えない
  const again = await get(code, token)
  expect(again.status).toBe(200)
  expect(again.next).toBeNull()
  expect((await get(code, r.next)).status).toBe(200)
  // 猶予（5分）を過ぎたことにして古い方を使う → 盗まれた疑い。新しい方も含めて失効
  sql(`UPDATE auth_tokens SET replaced_at = '${new Date(Date.now() - 10 * 60_000).toISOString()}' WHERE token = '${hash(token)}'`)
  expect((await get(code, token)).status).toBe(401)
  expect((await get(code, r.next)).status).toBe(401)
})

test('ログアウトすると、入れ替える前のトークンも後のトークンも使えない', async () => {
  const { code, token } = await newStore()
  age(token, 25 * 3_600_000)
  const r = await get(code, token)
  expect(r.next).toBeTruthy()
  expect((await api('POST', '/auth/logout', { token: r.next })).status).toBe(200)
  expect((await get(code, r.next)).status).toBe(401)
  expect((await get(code, token)).status).toBe(401)
})
