// ゲストの受付を止める（「受付終了」で解散していたのをやめた）と、生存確認を DO を起こさずに返す（2026-12-08）
import { describe, it, expect } from 'vitest'
import { RoomDO } from './RoomDO.js'
import { makeState as makeSharedState } from '../test/doState.js'

function makeState(wsList = [], initial = {}) {
  const state = makeSharedState(wsList, initial)
  let alarmAt = null
  state.storage.setAlarm = async (t) => { alarmAt = t }
  state.storage.deleteAll = async () => { state._store.clear() }
  state._alarmAt = () => alarmAt
  return state
}
function makeWs(attachment = null) {
  const sent = []; const closed = []
  let att = attachment == null ? null : { ...attachment }
  return {
    deserializeAttachment() { return att }, serializeAttachment(v) { att = v },
    send(d) { sent.push(JSON.parse(d)) }, close(code, reason) { closed.push({ code, reason }) },
    _sent: sent, _closed: closed, _att: () => att,
  }
}
const host = () => makeWs({ joined: true, deviceId: 'h1', deviceName: 'オーナー', actorId: 'owner', isHost: true })
const guest = () => makeWs({ joined: true, deviceId: 'g1', deviceName: '山田', actorId: 'g1', isHost: false })

describe('ゲストの受付を止める', () => {
  it('ホストが止めると、入っているゲストに知らせて外し、ホストは残る', async () => {
    const h = host(); const g = guest()
    const state = makeState([h, g], { isActive: true, sessionId: 's1' })
    const room = new RoomDO(state, {})
    await room._handleMessage(h, { type: 'guests_closed', closed: true })
    expect(state._store.get('guestsClosed')).toBe(true)
    expect(g._sent[0]).toEqual({ type: 'guests_closed' })
    expect(g._closed).toHaveLength(1)
    expect(g._att().joined).toBe(false)
    expect(h._closed).toHaveLength(0)
    expect(h._sent.some(m => m.type === 'guests_state' && m.closed === true)).toBe(true)
  })

  it('ゲストは止められない', async () => {
    const g = guest()
    const state = makeState([g], { isActive: true, sessionId: 's1' })
    await new RoomDO(state, {})._handleMessage(g, { type: 'guests_closed', closed: true })
    expect(state._store.get('guestsClosed')).toBeUndefined()
  })

  it('止めている間は、正しい招待リンクのゲストも入れない', async () => {
    const ws = makeWs()
    const state = makeState([ws], { isActive: true, sessionId: 's1', guestsClosed: true })
    await new RoomDO(state, {})._handleMessage(ws, { type: 'join', role: 'guest', deviceId: 'g2', deviceName: '佐藤', joinSessionId: 's1' })
    expect(ws._sent).toEqual([{ type: 'error', code: 'guests_closed' }])
    expect(ws._closed).toEqual([{ code: 1008, reason: 'Guests closed' }])
  })

  it('再開すると入れる。新しいセッションを始めると開け直す', async () => {
    const h = host()
    const state = makeState([h], { isActive: true, sessionId: 's1', guestsClosed: true })
    const room = new RoomDO(state, {})
    await room._handleMessage(h, { type: 'guests_closed', closed: false })
    expect(state._store.get('guestsClosed')).toBe(false)
    state._store.set('guestsClosed', true)
    await room._handleMessage(h, { type: 'session_start', sessionId: 's2', inventory: {} })
    expect(state._store.has('guestsClosed')).toBe(false)
  })

  it('同じセッションの再開では止めたまま', async () => {
    const h = host()
    const state = makeState([h], { isActive: true, sessionId: 's1', guestsClosed: true })
    await new RoomDO(state, {})._handleMessage(h, { type: 'session_start', sessionId: 's1' })
    expect(state._store.get('guestsClosed')).toBe(true)
  })
})

describe('生存確認と寿命', () => {
  it('参加中の端末が自動応答の生存確認を続けていれば、寿命を延ばして消さない', async () => {
    const h = host()
    const state = makeState([h], { isActive: true, inventory: { a: { qty: 1 } } })
    state.getWebSocketAutoResponseTimestamp = () => new Date(Date.now() - 60_000)
    await new RoomDO(state, {}).alarm()
    expect(state._store.get('inventory')).toBeTruthy()
    expect(state._alarmAt()).toBeGreaterThan(Date.now())
    expect(h._closed).toHaveLength(0)
  })

  it('生存確認が無ければ、これまでどおり閉じて消す', async () => {
    const h = host()
    const state = makeState([h], { isActive: true, inventory: { a: { qty: 1 } } })
    state.getWebSocketAutoResponseTimestamp = () => null
    await new RoomDO(state, {}).alarm()
    expect(state._store.size).toBe(0)
    expect(h._closed).toHaveLength(1)
  })

  it('生存確認の自動応答を、端末が送るのと同じ文字列で登録する', () => {
    const pairs = []
    globalThis.WebSocketRequestResponsePair ??= class { constructor(a, b) { this.a = a; this.b = b } }
    const state = makeState([])
    state.setWebSocketAutoResponse = (p) => pairs.push(p)
    new RoomDO(state, {})
    expect(pairs[0].a ?? pairs[0].request).toBe(JSON.stringify({ type: 'ping' }))
  })
})
