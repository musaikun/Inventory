// 店に1本の常時接続（SYNC-2）: 切符・知らせ・どの保存が知らせになるか
import { describe, it, expect, vi, beforeAll } from 'vitest'
import { StoreFeedDO, feedKindsFor, notifyFeed } from './StoreFeedDO.js'
vi.mock('./presenceHandler.js', () => ({ handlePresenceBeat: (...a) => beats.push(a.slice(1, 4)) }))
const beats = []

beforeAll(() => {
  globalThis.WebSocketRequestResponsePair ??= class { constructor(a, b) { this.a = a; this.b = b } }
  globalThis.WebSocketPair ??= class { constructor() { const s = { sent: [], send(m) { this.sent.push(m) } }; this[0] = {}; this[1] = s } }
})

function fakeState() {
  const sockets = []
  const store = new Map()
  let alarm = null
  return {
    sockets, store, get alarm() { return alarm },
    setWebSocketAutoResponse: vi.fn(),
    acceptWebSocket: ws => {
      ws.att = null
      ws.serializeAttachment = a => { ws.att = a }
      ws.deserializeAttachment = () => ws.att
      ws.close = () => { ws.closed = true; const i = sockets.indexOf(ws); if (i >= 0) sockets.splice(i, 1) }
      sockets.push(ws)
    },
    getWebSockets: () => [...sockets],
    getWebSocketAutoResponseTimestamp: ws => ws.pongAt ?? null,
    storage: {
      get: async k => store.get(k), put: async (k, v) => { store.set(k, v) },
      getAlarm: async () => alarm, setAlarm: async t => { alarm = t }, deleteAlarm: async () => { alarm = null },
    },
  }
}
const post = p => new Request(`https://feed${p}`, { method: 'POST' })

describe('どの保存が「変わった」になるか', () => {
  it('業務・定期は tasks、チェック表は checklists。読む・失敗・ほかの道は知らせない', () => {
    expect(feedKindsFor('POST', '/store/ABCD/tasks', 200)).toEqual({ code: 'ABCD', kinds: ['tasks'] })
    expect(feedKindsFor('POST', '/store/abcd/tasks/t1/mark', 200)).toEqual({ code: 'ABCD', kinds: ['tasks'] })
    expect(feedKindsFor('DELETE', '/store/ABCD/templates/x', 200)).toEqual({ code: 'ABCD', kinds: ['tasks'] })
    expect(feedKindsFor('POST', '/store/ABCD/checklists/c1/runs/2026-12-04/mark', 200)).toEqual({ code: 'ABCD', kinds: ['checklists'] })
    expect(feedKindsFor('GET', '/store/ABCD/tasks', 200)).toBe(null)
    expect(feedKindsFor('POST', '/store/ABCD/tasks', 409)).toBe(null)
    expect(feedKindsFor('PUT', '/store/ABCD/config', 200)).toBe(null)
    expect(feedKindsFor('POST', '/store/ABCD/tasksx', 200)).toBe(null)
    const sid = '0f8fad5b-d9cb-469f-a165-70867728950e'
    expect(feedKindsFor('POST', '/store/ABCD/sessions', 200)).toEqual({ code: 'ABCD', kinds: ['rooms'] })
    expect(feedKindsFor('PUT', `/store/ABCD/sessions/${sid}/lines`, 200)).toBe(null)
    expect(feedKindsFor('POST', `/store/ABCD/sessions/${sid}/complete`, 200).kinds).toEqual(['rooms', 'stock'])
    expect(feedKindsFor('POST', '/store/ABCD/movements', 200).kinds).toEqual(['stock'])
    expect(feedKindsFor('DELETE', '/store/ABCD/movements/mv_1', 200).kinds).toEqual(['stock'])
    expect(feedKindsFor('POST', '/store/ABCD/history', 200).kinds).toEqual(['stock'])
    expect(feedKindsFor('POST', '/store/ABCD/imports/im_1/sessions', 200).kinds).toEqual(['stock'])
    expect(feedKindsFor('POST', '/store/ABCD/orders', 200).kinds).toEqual(['orders'])
    expect(feedKindsFor('PUT', '/store/ABCD/inventory', 200)).toBe(null)
  })
})

describe('StoreFeedDO', () => {
  it('切符は1回だけ。知らせはつないでいる全員へ、決まった種類だけ', async () => {
    const st = fakeState()
    const d = new StoreFeedDO(st, {})
    const { ticket } = await (await d.fetch(post('/ticket'))).json()
    expect(ticket).toMatch(/^[0-9a-f]{48}$/)
    const upgrade = t => new Request(`https://feed/connect?t=${t}`, { headers: { Upgrade: 'websocket' } })
    const r = await d.fetch(upgrade(ticket)).catch(e => e)
    // Node の Response は 101 を作れないので、受け入れたかは接続の数で見る
    expect(st.sockets.length).toBe(1)
    expect(st.sockets[0].sent).toEqual([JSON.stringify({ type: 'hello', presence: false })])
    void r
    expect((await d.fetch(upgrade(ticket))).status).toBe(401)
    expect((await d.fetch(upgrade('nope'))).status).toBe(401)
    expect((await d.fetch(new Request(`https://feed/connect?t=x`))).status).toBe(426)

    const n = await (await d.fetch(new Request('https://feed/notify', { method: 'POST', body: JSON.stringify({ kinds: ['tasks', 'secret'] }) }))).json()
    expect(n.sent).toBe(1)
    expect(st.sockets[0].sent.at(-1)).toBe(JSON.stringify({ type: 'changed', kinds: ['tasks'] }))
  })

  it('notifyFeed: FEED が無い・失敗しても投げない', async () => {
    await expect(notifyFeed({}, 'ABCD', ['tasks'])).resolves.toBeUndefined()
    const env = { FEED: { idFromName: n => n, get: () => ({ fetch: () => Promise.reject(new Error('down')) }) } }
    await expect(notifyFeed(env, 'ABCD', ['tasks'])).resolves.toBeUndefined()
  })
})

describe('在席（段2）', () => {
  it('つないだら開いている、90秒ごとに延ばす、ping の途絶えた接続は閉じて閉じたにする', async () => {
    beats.length = 0
    const st = fakeState()
    const d = new StoreFeedDO(st, { DB: {} })
    const actor = { id: 'st_1', name: '田中', staff: true }
    const tk = async () => (await (await d.fetch(new Request('https://feed/ticket?code=ABCD', { method: 'POST', body: JSON.stringify({ actor }) }))).json()).ticket
    await d.fetch(new Request(`https://feed/connect?code=ABCD&t=${await tk()}`, { headers: { Upgrade: 'websocket' } })).catch(() => {})
    expect(JSON.parse(st.sockets[0].sent[0])).toEqual({ type: 'hello', presence: true })
    expect(beats).toEqual([['ABCD', actor, 'on']])
    expect(st.alarm).not.toBe(null)

    // 同じ人の2台目。1台が切れても、もう1台があれば閉じたにしない
    await d.fetch(new Request(`https://feed/connect?code=ABCD&t=${await tk()}`, { headers: { Upgrade: 'websocket' } })).catch(() => {})
    beats.length = 0
    const [a, b] = st.sockets
    await d.webSocketClose(a, 1000)
    expect(beats).toEqual([])

    // DO が入れ替わっても（メモリが空）、店は保存から分かる
    const d2 = new StoreFeedDO(st, { DB: {} })
    b.pongAt = new Date()
    await d2.alarm()
    expect(beats).toEqual([['ABCD', actor, 'on']])
    beats.length = 0
    b.pongAt = new Date(Date.now() - 200_000); b.att.at = 0
    await d2.alarm()
    expect(beats).toEqual([['ABCD', actor, 'off']])
    expect(b.closed).toBe(true)
  })

  it('ログインしていない（actor なし）の接続は在席にしない', async () => {
    beats.length = 0
    const st = fakeState()
    const d = new StoreFeedDO(st, { DB: {} })
    const { ticket } = await (await d.fetch(new Request('https://feed/ticket?code=ABCD', { method: 'POST' }))).json()
    await d.fetch(new Request(`https://feed/connect?code=ABCD&t=${ticket}`, { headers: { Upgrade: 'websocket' } })).catch(() => {})
    expect(JSON.parse(st.sockets[0].sent[0]).presence).toBe(false)
    expect(beats).toEqual([])
  })
})

// TS へ移す前の留め（TS-001 段階2）: 外から来た本文の読み方
describe('外からの本文の読み方（TS-001 の留め）', () => {
  const upgrade = t => new Request(`https://feed/connect?t=${t}`, { headers: { Upgrade: 'websocket' } })
  it('知らせの種類は文字だけ。配列・数・崩れた本文は送らない', async () => {
    const st = fakeState()
    const d = new StoreFeedDO(st, {})
    const { ticket } = await (await d.fetch(post('/ticket'))).json()
    await d.fetch(upgrade(ticket)).catch(() => {})
    const notify = async body => (await (await d.fetch(new Request('https://feed/notify', { method: 'POST', body }))).json()).sent
    expect(await notify(JSON.stringify({ kinds: [['tasks'], 1, null, { k: 'tasks' }] }))).toBe(0)
    expect(await notify(JSON.stringify({ kinds: 'tasks' }))).toBe(0)
    expect(await notify('null')).toBe(0)
    expect(await notify('{')).toBe(0)
    expect(await notify(JSON.stringify({ kinds: ['stock', 'stock'] }))).toBe(1)
    expect(st.sockets[0].sent.at(-1)).toBe(JSON.stringify({ type: 'changed', kinds: ['stock', 'stock'] }))
  })
  it('切符の人: id は文字にして 64字まで、名前は 40字まで。id が無ければ在席にしない', async () => {
    beats.length = 0
    const st = fakeState()
    const d = new StoreFeedDO(st, { DB: {} })
    await d.fetch(post('/ticket?code=ABCD'))
    const ticketFor = async actor => (await (await d.fetch(new Request('https://feed/ticket', { method: 'POST', body: JSON.stringify({ actor }) }))).json()).ticket
    await d.fetch(upgrade(await ticketFor({ id: 12345, name: 'あ'.repeat(50), staff: 1 }))).catch(() => {})
    expect(st.sockets[0].att.actor).toEqual({ id: '12345', name: 'あ'.repeat(40), staff: true })
    expect(beats.at(-1)).toEqual(['ABCD', { id: '12345', name: 'あ'.repeat(40), staff: true }, 'on'])
    for (const actor of ['x', 5, null, { name: '名前だけ' }, { id: '' }]) {
      await d.fetch(upgrade(await ticketFor(actor))).catch(() => {})
      expect(st.sockets.at(-1).att.actor).toBeNull()
    }
    expect(beats.length).toBe(1)
  })
})
