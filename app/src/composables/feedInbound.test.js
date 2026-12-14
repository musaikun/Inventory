// 店の常時接続の受け口（composables/feedInbound.ts）
import { describe, it, expect } from 'vitest'
import { readFeedMsg } from './feedInbound.js'

describe('readFeedMsg', () => {
  it('hello は在席の印を true のときだけ立てる', () => {
    expect(readFeedMsg('{"type":"hello","presence":true}')).toEqual({ type: 'hello', presence: true })
    expect(readFeedMsg('{"type":"hello","presence":"yes"}')).toEqual({ type: 'hello', presence: false })
    expect(readFeedMsg('{"type":"hello"}')).toEqual({ type: 'hello', presence: false })
  })
  it('changed は文字の種類だけ渡す', () => {
    expect(readFeedMsg('{"type":"changed","kinds":["tasks","rooms"]}')).toEqual({ type: 'changed', kinds: ['tasks', 'rooms'] })
    expect(readFeedMsg('{"type":"changed","kinds":["tasks",3,null]}')).toEqual({ type: 'changed', kinds: ['tasks'] })
  })
  it('JSON でない・知らない種類・形の違うものは null', () => {
    for (const raw of ['pong', '', '3', 'null', '[]', '{}', '{"type":"changed"}', '{"type":"changed","kinds":"tasks"}',
      '{"type":"joined"}', 3, null, undefined, {}]) {
      expect(readFeedMsg(raw), String(raw)).toBe(null)
    }
  })
})
