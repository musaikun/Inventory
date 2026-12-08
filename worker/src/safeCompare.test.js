// @vitest-environment node
import { describe, it, expect } from 'vitest'
import { bytesEqual, safeEqualText } from './safeCompare.js'
import { replyClose } from './wsClose.js'

describe('秘密の比較（W10）', () => {
  it('同じ文字列だけ true。長さ違い・1文字違い・空・文字列でないものは false', async () => {
    expect(await safeEqualText('abc123', 'abc123')).toBe(true)
    expect(await safeEqualText('abc123', 'abc124')).toBe(false)
    expect(await safeEqualText('abc123', 'abc1234')).toBe(false)
    expect(await safeEqualText('', '')).toBe(false)
    expect(await safeEqualText('abc', null)).toBe(false)
    expect(await safeEqualText(undefined, undefined)).toBe(false)
  })
  it('byte 列は長さと中身が同じときだけ true', () => {
    expect(bytesEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 3]))).toBe(true)
    expect(bytesEqual(new Uint8Array([1, 2, 3]), new Uint8Array([1, 2, 4]))).toBe(false)
    expect(bytesEqual(new Uint8Array([1, 2]), new Uint8Array([1, 2, 3]))).toBe(false)
  })
})

describe('閉じた WebSocket に返す（D6）', () => {
  const fakeWs = () => { const calls = []; return { calls, close: (...a) => calls.push(a) } }
  it('送ってよいコードはそのまま返す', () => {
    const ws = fakeWs(); replyClose(ws, 1000, 'bye'); expect(ws.calls).toEqual([[1000, 'bye']])
    const ws2 = fakeWs(); replyClose(ws2, 4001, undefined); expect(ws2.calls).toEqual([[4001, '']])
  })
  it('1005・1006 など送れないコードは、コードなしで返す', () => {
    for (const c of [1004, 1005, 1006, 1015, 999, 5000, undefined]) {
      const ws = fakeWs(); replyClose(ws, c, 'x'); expect(ws.calls).toEqual([[]])
    }
  })
  it('もう閉じていて投げても止まらない', () => {
    expect(() => replyClose({ close() { throw new Error('closed') } }, 1000, '')).not.toThrow()
  })
})
