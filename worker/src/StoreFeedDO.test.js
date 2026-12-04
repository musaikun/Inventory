// 店に1本の常時接続（SYNC-2）: 切符・知らせ・どの保存が知らせになるか
import { describe, it, expect, vi, beforeAll } from 'vitest'
import { StoreFeedDO, feedKindsFor, notifyFeed } from './StoreFeedDO.js'

beforeAll(() => {
  globalThis.WebSocketRequestResponsePair ??= class { constructor(a, b) { this.a = a; this.b = b } }
  globalThis.WebSocketPair ??= class { constructor() { const s = { sent: [], send(m) { this.sent.push(m) } }; this[0] = {}; this[1] = s } }
})

function fakeState() {
  const sockets = []
  return { sockets, setWebSocketAutoResponse: vi.fn(), acceptWebSocket: ws => sockets.push(ws), getWebSockets: () => sockets }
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
    expect(st.sockets[0].sent).toEqual([JSON.stringify({ type: 'hello' })])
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
