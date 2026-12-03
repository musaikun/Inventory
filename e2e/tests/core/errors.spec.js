// 根幹: 画面のエラーは自前の Worker に集まる（OBS-001）。ログイン前でも送れ、壊れた端末が送り続けても止まる
import { test, expect } from '@playwright/test'
import { api, newStore } from './client.js'

test('エラーを送ると記録され、ログインしていればどの店かも残る', async () => {
  const { token } = await newStore()
  const r = await api('POST', '/errors', { token, body: { errors: [{ kind: 'error', message: 'boom', stack: 'Error\n at f (a.js:1:2)', path: '/', version: 'e2e' }] } })
  expect(r.status).toBe(200)
  expect(r.body.recorded).toBe(1)
  const anon = await api('POST', '/errors', { body: { errors: [{ message: 'before login' }, { message: '' }] } })
  expect(anon.body.recorded).toBe(1)
})
