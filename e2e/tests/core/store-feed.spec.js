// 根幹: 店に1本の常時接続（SYNC-2）。保存が成功したら、店の端末へ「変わった」の知らせだけが届く。中身は流さない
import { test, expect } from '@playwright/test'
import { api, newStore, feedSocket, WORKER } from './client.js'

const task = (o = {}) => ({ id: 't_feed' + Math.random().toString(36).slice(2, 8), date: '2026-12-04', text: '仕込み', assign: 'anyone', updatedAt: new Date().toISOString(), ...o })

test('業務を足すと、同じ店の接続に「業務が変わった」が届く。別の店には届かない', async () => {
  const a = await newStore()
  const b = await newStore()
  const fa = await feedSocket(a.code, a.token)
  const fb = await feedSocket(b.code, b.token)
  await fa.waitFor(m => m.type === 'hello', 'hello')
  await fb.waitFor(m => m.type === 'hello', 'hello')

  expect((await api('POST', `/store/${a.code}/tasks`, { token: a.token, body: task() })).status).toBe(200)
  const msg = await fa.waitFor(m => m.type === 'changed', 'changed')
  expect(msg).toEqual({ type: 'changed', kinds: ['tasks'] })   // 中身は流さない

  fa.send('ping')
  await fa.waitFor(m => m.raw === 'pong', 'pong')
  expect(fb.inbox.some(m => m.type === 'changed')).toBe(false)
  fa.close(); fb.close()
})

test('切符はログインした端末だけ・1回だけ。切符なしではつなげない', async () => {
  const { code, token } = await newStore()
  expect((await api('POST', `/store/${code}/feed/ticket`)).status).toBe(401)
  const { ticket } = (await api('POST', `/store/${code}/feed/ticket`, { token })).body
  const url = `${WORKER.replace('http', 'ws')}/store/${code}/feed?t=${ticket}`
  const open = u => new Promise(resolve => {
    const ws = new WebSocket(u)
    ws.addEventListener('open', () => { ws.close(); resolve(true) }, { once: true })
    ws.addEventListener('error', () => resolve(false), { once: true })
  })
  expect(await open(url)).toBe(true)
  expect(await open(url)).toBe(false)   // 使った切符
  expect(await open(`${WORKER.replace('http', 'ws')}/store/${code}/feed?t=nope`)).toBe(false)
})
