import { describe, it, expect, vi } from 'vitest'
import { encodeMsg, sendMsg, parseMsg } from '../../shared/wsMessage.js'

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
})
