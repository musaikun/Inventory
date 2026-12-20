import { describe, it, expect } from 'vitest'
import { chatMsgsOf, needsDateSep } from './chatText'

describe('chatMsgsOf', () => {
  it('形のそろったものはそのまま、欠けた文字は空に、id の無いものは除く', () => {
    expect(chatMsgsOf([
      { id: 'a', text: 'x', senderId: 'u1', senderName: '山田', timestamp: 5, replyTo: { id: 'z', text: 'q', senderName: '佐藤' } },
      { id: 's', text: 'お知らせ', isSystem: true, timestamp: 6 },
      { text: 'id なし' }, null, 'str',
    ])).toEqual([
      { id: 'a', text: 'x', senderId: 'u1', senderName: '山田', timestamp: 5, isSystem: false, replyTo: { id: 'z', text: 'q', senderName: '佐藤' } },
      { id: 's', text: 'お知らせ', senderId: '', senderName: '', timestamp: 6, isSystem: true, replyTo: null },
    ])
  })

  it('返信の引用は id が文字のときだけ', () => {
    expect(chatMsgsOf([{ id: 'a', replyTo: { text: 'q' } }])[0].replyTo).toBeNull()
  })
})

describe('needsDateSep', () => {
  it('最初と、日が変わる行だけ', () => {
    const m = [new Date(2026, 8, 30, 9).getTime(), new Date(2026, 8, 30, 23).getTime(), new Date(2026, 9, 1, 0).getTime()]
      .map((timestamp, i) => ({ id: String(i), text: '', senderId: '', senderName: '', timestamp }))
    expect(m.map((_, i) => needsDateSep(m, i))).toEqual([true, false, true])
  })
})
