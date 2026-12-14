import { describe, it, expect, vi } from 'vitest'
import {
  encodeMsg, sendMsg, parseMsg, isRoomClientMsgType, encodeRoomClientMsg, sendRoomClientMsg, encodeRoomServerMsg, sendRoomServerMsg,
  encodeFeedServerMsg, sendFeedServerMsg,
} from '../../shared/wsMessage.js'

describe('wsMessage', () => {
  it('送る形は JSON.stringify と同じ', () => {
    const msg = { type: 'rev', rev: 3, list: [{ a: 1 }] }
    expect(encodeMsg(msg)).toBe(JSON.stringify(msg))
    const ws = { send: vi.fn() }
    sendMsg(ws, msg)
    expect(ws.send).toHaveBeenCalledWith(JSON.stringify(msg))
  })

  it('送れないときは投げる（握りつぶすのは呼ぶ側）', () => {
    const ws = { send: () => { throw new Error('closed') } }
    expect(() => sendMsg(ws, { type: 'pong' })).toThrow('closed')
  })

  it('JSON でなければ undefined、"null" は null', () => {
    expect(parseMsg('{bad')).toBeUndefined()
    expect(parseMsg('null')).toBeNull()
    expect(parseMsg('{"type":"ping"}')).toEqual({ type: 'ping' })
  })

  it('型の付いた送り口も JSON.stringify と同じで、送れないときは投げる', () => {
    const toRoom = { type: 'update', ingredient: '牛乳', qty: 2, unit: '本', enteredBy: 'A', isAdd: false }
    const fromRoom = { type: 'rev', rev: 4 }
    expect(encodeRoomClientMsg(toRoom)).toBe(JSON.stringify(toRoom))
    expect(encodeRoomServerMsg(fromRoom)).toBe(JSON.stringify(fromRoom))
    const ws = { send: vi.fn() }
    sendRoomClientMsg(ws, toRoom)
    sendRoomServerMsg(ws, fromRoom)
    expect(ws.send.mock.calls).toEqual([[JSON.stringify(toRoom)], [JSON.stringify(fromRoom)]])
    expect(() => sendRoomServerMsg({ send: () => { throw new Error('closed') } }, { type: 'pong' })).toThrow('closed')
    const feed = { type: 'changed', kinds: ['tasks'] }
    expect(encodeFeedServerMsg(feed)).toBe(JSON.stringify(feed))
    sendFeedServerMsg(ws, { type: 'hello', presence: true })
    expect(ws.send).toHaveBeenLastCalledWith(JSON.stringify({ type: 'hello', presence: true }))
  })

  it('端末からルームへの種類: 知っている種類だけ（Object の名前・文字でない値は違う）', () => {
    for (const t of ['join', 'update', 'session_start', 'conflict_lock', 'ping', 'leave', 'dissolve']) expect(isRoomClientMsgType(t)).toBe(true)
    for (const t of ['joined', 'pong', 'constructor', 'toString', '', null, undefined, 1, {}]) expect(isRoomClientMsgType(t)).toBe(false)
  })
})
