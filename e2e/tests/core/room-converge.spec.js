// 根幹: 切れても戻れ、同時に入れても全員が同じ値に揃う（DATA-08・DATA-09。quality/sync-cases.json）。
// 画面を通さず WebSocket を直接張る。揃ったかは、新しくつないだ端末が受け取るルームの在庫と、D1 の操作ログで見る。
import { test, expect } from '@playwright/test'
import { api, newStore, roomSocket } from './client.js'

async function openRoom() {
  const { code, token } = await newStore()
  const s = await api('POST', `/store/${code}/sessions`, { token, body: { type: 'stock' } })
  expect(s.status).toBe(200)
  const sessionId = s.body.id
  const host = await roomSocket(code)
  host.send({ type: 'join', role: 'host', deviceId: 'dev-host', deviceName: 'オーナー', authToken: token })
  await host.waitFor((m) => m.type === 'joined', 'host joined')
  host.send({ type: 'session_start', sessionId, inventory: { トマト: { qty: 1, unit: '' } }, config: { order: ['トマト', 'なす'] } })
  await host.waitFor((m) => m.type === 'session_started', 'session_started')
  const guest = async (name, deviceId) => {
    const ws = await roomSocket(code)
    ws.send({ type: 'join', role: 'guest', deviceId, deviceName: name, joinSessionId: sessionId })
    const joined = await ws.waitFor((m) => m.type === 'joined', `${name} joined`)
    return { ws, joined }
  }
  const audit = async () => {
    const g = await api('GET', `/store/${code}/sessions/${sessionId}/audit`, { token })
    return (Array.isArray(g.body) ? g.body : []).map((e) => `${e.ingredient}:${e.totalQty}:${e.enteredBy}`)
  }
  return { code, token, sessionId, host, guest, audit }
}

test('ゲストは切れても同じ招待で入り直し、切れている間の入力を含むルームの在庫に揃う', async () => {
  const r = await openRoom()
  const a = await r.guest('鈴木', 'dev-a')
  a.ws.close()
  r.host.send({ type: 'update', ingredient: 'トマト', qty: 6, unit: '', enteredBy: 'オーナー' })
  await r.host.waitFor((m) => m.type === 'rev', 'host rev')

  const back = await r.guest('鈴木', 'dev-a')
  expect(back.joined.inventory['トマト'].qty).toBe(6)
  expect(back.joined.rev).toBeGreaterThan(a.joined.rev)
  back.ws.close(); r.host.close()
})

test('切れている間に入れた分は、入り直してから送ればホストに届き、操作ログに残る', async () => {
  const r = await openRoom()
  const a = await r.guest('鈴木', 'dev-a')
  a.ws.close()
  // 端末は切れている間の入力を手元に溜め、入り直してから送る（useSync）。ルームはそれを普通の入力として受ける
  const back = await r.guest('鈴木', 'dev-a')
  back.ws.send({ type: 'update', ingredient: 'なす', qty: 2, unit: '', enteredBy: '鈴木' })
  const u = await r.host.waitFor((m) => m.type === 'update' && m.ingredient === 'なす', 'host got update')
  expect(u.qty).toBe(2)
  await expect.poll(r.audit, { timeout: 5000 }).toEqual(['なす:2:鈴木'])
  back.ws.close(); r.host.close()
})

test('同じ品目を2人が同時に入れると、全員が版の大きい方に揃い、両方の入力が操作ログに残る', async () => {
  const r = await openRoom()
  const a = await r.guest('鈴木', 'dev-a')
  const b = await r.guest('佐藤', 'dev-b')
  a.ws.send({ type: 'update', ingredient: 'トマト', qty: 3, unit: '', enteredBy: '鈴木' })
  b.ws.send({ type: 'update', ingredient: 'トマト', qty: 5, unit: '', enteredBy: '佐藤' })
  const ra = (await a.ws.waitFor((m) => m.type === 'rev', 'a rev')).rev
  const rb = (await b.ws.waitFor((m) => m.type === 'rev', 'b rev')).rev
  expect(ra).not.toBe(rb)
  const winner = ra > rb ? 3 : 5

  // それぞれの端末が受け取った相手の入力にも版が付き、版の大きい方を残せば同じ値になる
  const fromB = await a.ws.waitFor((m) => m.type === 'update' && m.ingredient === 'トマト', 'a got b')
  const fromA = await b.ws.waitFor((m) => m.type === 'update' && m.ingredient === 'トマト', 'b got a')
  const settle = (mine, myRev, theirs) => (theirs.rev > myRev ? theirs.qty : mine)
  expect(settle(3, ra, fromB)).toBe(winner)
  expect(settle(5, rb, fromA)).toBe(winner)

  // 新しくつないだ端末（再読み込み）も同じ値。入力は2件とも残る
  const c = await r.guest('田中', 'dev-c')
  expect(c.joined.inventory['トマト'].qty).toBe(winner)
  await expect.poll(async () => (await r.audit()).sort(), { timeout: 5000 }).toEqual(['トマト:3:鈴木', 'トマト:5:佐藤'])
  for (const ws of [a.ws, b.ws, c.ws, r.host]) ws.close()
})

test('送り直した変更は2回当たらず、受けた変更の id が入り直したときに分かる', async () => {
  const r = await openRoom()
  const a = await r.guest('鈴木', 'dev-a')
  a.ws.send({ type: 'update', ingredient: 'なす', qty: 2, unit: '', enteredBy: '鈴木', id: 'c1' })
  await a.ws.waitFor((m) => m.type === 'rev' && m.id === 'c1', 'ack c1')
  r.host.send({ type: 'update', ingredient: 'なす', qty: 5, unit: '', enteredBy: 'オーナー', id: 'h1' })
  await r.host.waitFor((m) => m.type === 'rev' && m.id === 'h1', 'ack h1')
  a.ws.close()
  const back = await r.guest('鈴木', 'dev-a')
  expect(back.joined.applied.map(([id]) => id)).toEqual(['c1', 'h1'])
  back.ws.send({ type: 'update', ingredient: 'なす', qty: 2, unit: '', enteredBy: '鈴木', id: 'c1' })
  await back.ws.waitFor((m) => m.type === 'rev' && m.id === 'c1', 'ack c1 again')
  back.ws.close()
  const see = await r.guest('佐藤', 'dev-b')
  expect(see.joined.inventory['なす'].qty).toBe(5)
  await expect.poll(r.audit, { timeout: 5000 }).toEqual(['なす:2:鈴木', 'なす:5:オーナー'])
  see.ws.close(); r.host.close()
})

test('続けて60件の変更を送っても、全部ルームに入る', async () => {
  const r = await openRoom()
  for (let i = 0; i < 60; i++) r.host.send({ type: 'update', ingredient: `品${i}`, qty: i + 1, unit: '', enteredBy: 'オーナー', id: `b${i}` })
  await r.host.waitFor((m) => m.type === 'rev' && m.id === 'b59', 'ack b59')
  const see = await r.guest('佐藤', 'dev-b')
  expect(Object.keys(see.joined.inventory).filter((k) => k.startsWith('品'))).toHaveLength(60)
  see.ws.close(); r.host.close()
})
