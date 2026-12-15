// 根幹: 複数人で同時に数えるときの約束（ルームの WebSocket プロトコル）。画面を通さず、端末の代わりに WebSocket を直接張る。
// 守るもの（sync-spec「接続・join認可」「lifecycle」）: ホストになれるのは店のトークンを持つ端末だけ、
// ゲストは招待リンクの鍵（いまの sessionId）が無いと入れない、入ったゲストはホストの在庫に揃う、
// 入力は他の全員に届く、金額はゲストに渡さない、ホストは hostToken で戻れる。
import { test, expect } from '@playwright/test'
import { api, newStore, roomSocket } from './client.js'

// 単価は時刻や ID に偶然現れない値にする（120 にしていたら、時刻のミリ秒 1796958120131 に含まれて落ちた・2026-12-11）
const PRICE = 12345.67

async function startRoom(code, token, inventory) {
  const host = await roomSocket(code)
  host.send({ type: 'join', role: 'host', deviceId: 'dev-host', deviceName: 'オーナー', authToken: token })
  const joined = await host.waitFor((m) => m.type === 'joined', 'host joined')
  expect(joined.hostToken).toBeTruthy()
  const sessionId = crypto.randomUUID()
  host.send({
    type: 'session_start', sessionId,
    inventory,
    config: { order: Object.keys(inventory), prices: { トマト: PRICE } },
  })
  await host.waitFor((m) => m.type === 'session_started', 'session_started')
  return { host, sessionId, hostToken: joined.hostToken }
}

function joinGuest(ws, { name, sessionId, deviceId }) {
  ws.send({ type: 'join', role: 'guest', deviceId, deviceName: name, joinSessionId: sessionId })
}

test('店のトークンが無い端末はホストになれず、招待の鍵が無いゲストは入れない', async () => {
  const { code, token } = await newStore()
  const { host, sessionId } = await startRoom(code, token, { トマト: { qty: 7, unit: '' } })

  const fakeHost = await roomSocket(code)
  fakeHost.send({ type: 'join', role: 'host', deviceId: 'dev-fake', deviceName: '他人', authToken: 'not-a-token' })
  await fakeHost.waitFor(() => false, 'close', 5000).catch(() => {})
  expect(fakeHost.inbox.some((m) => m.type === 'error' && m.code === 'auth_failed')).toBe(true)
  expect(fakeHost.closed).not.toBeNull()

  const noKey = await roomSocket(code)
  joinGuest(noKey, { name: '鍵なし', sessionId: 'wrong-session', deviceId: 'dev-nokey' })
  await noKey.waitFor(() => false, 'close', 5000).catch(() => {})
  expect(noKey.inbox.some((m) => m.type === 'error' && m.code === 'invalid_link')).toBe(true)
  // 入れなかった端末には在庫を1件も渡していない
  expect(noKey.inbox.some((m) => m.type === 'joined')).toBe(false)

  host.close()
})

test('ゲストはホストの在庫に揃い、入力は全員に届き、金額はゲストに渡らない', async () => {
  const { code, token } = await newStore()
  const { host, sessionId } = await startRoom(code, token, { トマト: { qty: 7, unit: '' }, なす: { qty: 2, unit: '' } })

  const a = await roomSocket(code)
  joinGuest(a, { name: '鈴木', sessionId, deviceId: 'dev-a' })
  const ja = await a.waitFor((m) => m.type === 'joined', 'guest joined')
  expect(Object.fromEntries(Object.entries(ja.inventory).map(([k, v]) => [k, v.qty]))).toEqual({ トマト: 7, なす: 2 })
  expect(JSON.stringify(ja)).not.toContain(String(PRICE))   // 単価はゲストに届かない
  expect(JSON.stringify(ja)).not.toContain('"prices"')

  const b = await roomSocket(code)
  joinGuest(b, { name: '田中', sessionId, deviceId: 'dev-b' })
  await b.waitFor((m) => m.type === 'joined', 'guest b joined')

  // 同じ名前ではもう1人入れない（だれが入れたかを取り違えない）
  const dup = await roomSocket(code)
  joinGuest(dup, { name: '鈴木', sessionId, deviceId: 'dev-dup' })
  await dup.waitFor(() => false, 'close', 5000).catch(() => {})
  expect(dup.inbox.some((m) => m.type === 'error' && m.code === 'name_taken')).toBe(true)

  // ゲストAの入力 → ホストとゲストBに、だれが入れたか付きで届く
  a.send({ type: 'update', ingredient: 'なす', qty: 5, unit: '', enteredBy: '鈴木' })
  for (const ws of [host, b]) {
    const u = await ws.waitFor((m) => m.type === 'update' && m.ingredient === 'なす', 'update なす')
    expect(u.qty).toBe(5)
    expect(u.enteredBy).toBe('鈴木')
  }
  // 変更履歴にも残る
  await host.waitFor((m) => m.type === 'audit_entry' && m.entry?.ingredient === 'なす', 'audit_entry')

  // あとから入ったゲストも最新に揃う
  const c = await roomSocket(code)
  joinGuest(c, { name: '佐藤', sessionId, deviceId: 'dev-c' })
  const jc = await c.waitFor((m) => m.type === 'joined', 'guest c joined')
  expect(jc.inventory['なす'].qty).toBe(5)

  for (const ws of [host, a, b, c]) ws.close()
})

test('ホストは切れても hostToken で同じルームのホストに戻り、在庫はそのまま', async () => {
  const { code, token } = await newStore()
  const { host, sessionId, hostToken } = await startRoom(code, token, { トマト: { qty: 7, unit: '' } })
  host.close()

  const back = await roomSocket(code)
  back.send({ type: 'join', role: 'host', deviceId: 'dev-host', deviceName: 'オーナー', hostToken, authToken: token })
  const j = await back.waitFor((m) => m.type === 'joined', 'host rejoined')
  expect(j.sessionId).toBe(sessionId)
  expect(j.isSessionActive).toBe(true)
  expect(j.inventory['トマト'].qty).toBe(7)
  back.close()
})

// REC-002: 端末が送らなくても、ルーム自身が操作ログを D1 に残す。SYNC-005: 入力のたびに版が進む
test('ゲストの入力は、ホストが送らなくてもルームが D1 の操作ログに残し、版が進む', async () => {
  const { code, token } = await newStore()
  const s = await api('POST', `/store/${code}/sessions`, { token, body: { type: 'stock' } })
  expect(s.status).toBe(200)
  const host = await roomSocket(code)
  host.send({ type: 'join', role: 'host', deviceId: 'dev-host', deviceName: 'オーナー', authToken: token })
  await host.waitFor((m) => m.type === 'joined', 'host joined')
  host.send({ type: 'session_start', sessionId: s.body.id, inventory: {}, config: { order: ['トマト'] } })
  await host.waitFor((m) => m.type === 'session_started', 'session_started')

  const a = await roomSocket(code)
  joinGuest(a, { name: '鈴木', sessionId: s.body.id, deviceId: 'dev-a' })
  const ja = await a.waitFor((m) => m.type === 'joined', 'guest joined')
  a.send({ type: 'update', ingredient: 'トマト', qty: 4, unit: '', enteredBy: '鈴木' })
  const r = await a.waitFor((m) => m.type === 'rev', 'rev')
  expect(r.rev).toBeGreaterThan(ja.rev)
  const u = await host.waitFor((m) => m.type === 'update' && m.ingredient === 'トマト', 'update')
  expect(u.rev).toBe(r.rev)

  // ホストは記録を送っていない。それでも D1 から読める
  await expect.poll(async () => {
    const g = await api('GET', `/store/${code}/sessions/${s.body.id}/audit`, { token })
    return (Array.isArray(g.body) ? g.body : []).map((e) => `${e.ingredient}:${e.totalQty}:${e.enteredBy}`)
  }, { timeout: 5000 }).toEqual(['トマト:4:鈴木'])
  host.close(); a.close()
})
