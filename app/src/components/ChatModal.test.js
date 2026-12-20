// チャット: 並び（日付の区切り・自分と相手・お知らせ）・本文の安全な表示・送る・返信・長押しの操作・@の候補。
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest'
import { createApp, h, nextTick } from 'vue'

const H = vi.hoisted(() => ({ sent: [], deleted: [], confirmAnswer: true, asked: [] }))
vi.mock('../composables/useSync.js', async () => {
  const { reactive: r, ref: rf } = await import('vue')
  const S = globalThis.__chatSync = { state: r({ roomCode: 'ABCD' }), participantList: rf([]), messages: r([]) }
  return {
    useSync: () => S,
    broadcastMessage: (text, replyTo) => H.sent.push({ text, replyTo }),
    broadcastMessageDelete: id => H.deleted.push(id),
  }
})
vi.mock('../composables/useDeviceId.js', () => ({ deviceId: 'me' }))
vi.mock('../composables/askConfirm.js', () => ({ askConfirm: async o => { H.asked.push(o.title); return H.confirmAnswer } }))

let app = null
let host = null
let closed = 0
const S = () => globalThis.__chatSync

const T1 = new Date(2026, 8, 30, 9, 5).getTime()
const T2 = new Date(2026, 8, 30, 10, 7).getTime()
const T3 = new Date(2026, 9, 1, 8, 0).getTime()
const msg = (id, senderId, text, timestamp, extra = {}) => ({ id, senderId, senderName: senderId === 'me' ? '自分' : '山田', text, timestamp, ...extra })

async function mount(list = [], people = []) {
  const { default: Chat } = await import('./ChatModal.vue')
  S().messages.splice(0, S().messages.length, ...list)
  S().participantList.value = people
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(Chat, { onClose: () => { closed++ } }) })
  app.mount(host)
  await nextTick(); await nextTick()
}
const $ = s => host.querySelector(s)
const $$ = s => [...host.querySelectorAll(s)]
async function click(el) { el.dispatchEvent(new MouseEvent('click', { bubbles: true })); await nextTick() }
async function type(value, caret = value.length) {
  const ta = $('.chat-input')
  ta.value = value
  ta.setSelectionRange(caret, caret)
  ta.dispatchEvent(new Event('input'))
  await nextTick()
}
async function key(k, shift = false) {
  const e = new KeyboardEvent('keydown', { key: k, shiftKey: shift, bubbles: true, cancelable: true })
  $('.chat-input').dispatchEvent(e)
  await nextTick()
  return e
}

beforeEach(() => { H.sent = []; H.deleted = []; H.asked = []; H.confirmAnswer = true; closed = 0 })
afterEach(() => {
  app?.unmount(); host?.remove()
  app = null; host = null
  vi.useRealTimers()
})

describe('並び', () => {
  it('メッセージが無ければ案内、招待コードを見出しに', async () => {
    await mount()
    expect($('.chat-empty').textContent).toContain('まだメッセージはありません')
    expect($('.chat-room').textContent).toBe('招待 ABCD')
  })

  it('日が変わるところに区切り、自分の行は mine で名前を出さない、お知らせは別の形', async () => {
    await mount([
      msg('a', 'u1', 'おはよう', T1),
      msg('b', 'me', '了解', T2),
      { id: 's', isSystem: true, text: '山田 が棚卸完了を報告しました ✓', timestamp: T3, senderId: 'system' },
    ])
    expect($$('.date-sep').map(e => e.textContent.trim())).toEqual(['9月30日(水)', '10月1日(木)'])
    const rows = $$('.msg-row')
    expect(rows.map(r => r.classList.contains('mine'))).toEqual([false, true])
    expect(rows[0].querySelector('.msg-sender-name').textContent.trim()).toBe('山田')
    expect(rows[1].querySelector('.msg-sender-name')).toBeNull()
    expect(rows[0].id).toBe('msg-a')
    expect($$('.msg-time').map(e => e.textContent)).toEqual(['09:05', '10:07'])
    expect($('.msg-system').textContent).toBe('山田 が棚卸完了を報告しました ✓')
  })

  it('本文は HTML を効かせず、@名前を強調し、改行を残す', async () => {
    await mount([msg('a', 'u1', '<b>x</b> & "q"\n@佐藤 さん', T1)])
    const t = $('.msg-text')
    expect(t.querySelector('b')).toBeNull()
    expect(t.innerHTML).toBe('&lt;b&gt;x&lt;/b&gt; &amp; "q"<br><span class="mention">@佐藤</span> さん')
  })

  it('文字参照のように見える文字もそのまま見せる', async () => {
    await mount([msg('a', 'u1', 'a &lt; b', T1)])
    expect($('.msg-text').textContent).toBe('a &lt; b')
  })

  it('返信の引用を押すと元のメッセージへスクロール', async () => {
    await mount([msg('a', 'u1', '元', T1), msg('b', 'me', '返し', T2, { replyTo: { id: 'a', text: '元', senderName: '山田' } })])
    const target = $('#msg-a')
    target.scrollIntoView = vi.fn()
    expect($('.msg-quote-sender').textContent).toBe('山田')
    expect($('.msg-quote-text').textContent).toBe('元')
    await click($('.msg-quote'))
    expect(target.scrollIntoView).toHaveBeenCalledWith({ behavior: 'smooth', block: 'center' })
  })

  it('開いたら一番下までスクロールし、入力に合わせる', async () => {
    await mount([msg('a', 'u1', 'x', T1)])
    expect(document.activeElement).toBe($('.chat-input'))
  })
})

describe('送る', () => {
  it('Enter で前後の空白を除いて送り、入力を空にする。Shift+Enter は送らない', async () => {
    await mount()
    expect($('.chat-send-btn').disabled).toBe(true)
    await type('  こんにちは  ')
    expect($('.chat-send-btn').disabled).toBe(false)
    const shift = await key('Enter', true)
    expect(shift.defaultPrevented).toBe(false)
    expect(H.sent).toEqual([])
    const e = await key('Enter')
    expect(e.defaultPrevented).toBe(true)
    expect(H.sent).toEqual([{ text: 'こんにちは', replyTo: null }])
    await nextTick()
    expect($('.chat-input').value).toBe('')
  })

  it('空白だけは送らない。ボタンでも送れる', async () => {
    await mount()
    await type('   ')
    expect($('.chat-send-btn').disabled).toBe(true)
    await key('Enter')
    expect(H.sent).toEqual([])
    await type('ok')
    await click($('.chat-send-btn'))
    expect(H.sent).toEqual([{ text: 'ok', replyTo: null }])
  })
})

describe('長押しの操作', () => {
  beforeEach(() => { vi.useFakeTimers() })

  it('相手のメッセージを長押しすると返信だけ。返信を選ぶと引用つきで送る', async () => {
    await mount([msg('a', 'u1', '牛乳の数あってますか？', T1)])
    const bubble = $('.msg-bubble')
    bubble.dispatchEvent(new MouseEvent('mousedown'))
    vi.advanceTimersByTime(449); await nextTick()
    expect($('.action-sheet')).toBeNull()
    vi.advanceTimersByTime(1); await nextTick()
    expect($('.action-preview').textContent).toBe('牛乳の数あってますか？')
    expect($('.action-item.danger')).toBeNull()
    await click($$('.action-item')[0])
    expect($('.action-sheet')).toBeNull()
    expect($('.reply-ind-sender').textContent).toBe('山田 への返信')
    expect($('.reply-ind-text').textContent).toBe('牛乳の数あってますか？')
    await type('はい')
    await key('Enter')
    expect(H.sent).toEqual([{ text: 'はい', replyTo: { id: 'a', text: '牛乳の数あってますか？', senderName: '山田' } }])
    expect($('.reply-indicator')).toBeNull()
  })

  it('指を離すと長押しにならない。返信の × で引用をやめる', async () => {
    await mount([msg('a', 'u1', 'x', T1)])
    const bubble = $('.msg-bubble')
    bubble.dispatchEvent(new MouseEvent('mousedown'))
    vi.advanceTimersByTime(300)
    bubble.dispatchEvent(new MouseEvent('mouseup'))
    vi.advanceTimersByTime(500); await nextTick()
    expect($('.action-sheet')).toBeNull()
    bubble.dispatchEvent(new MouseEvent('mousedown'))
    vi.advanceTimersByTime(200)
    bubble.dispatchEvent(new MouseEvent('mouseleave'))
    vi.advanceTimersByTime(500); await nextTick()
    expect($('.action-sheet')).toBeNull()
    bubble.dispatchEvent(new MouseEvent('contextmenu', { cancelable: true }))
    await nextTick()
    await click($$('.action-item')[0])
    await click($('.reply-ind-cancel'))
    expect($('.reply-indicator')).toBeNull()
  })

  it('自分のメッセージは送信を取り消せる（確かめてから）。やめれば消さない', async () => {
    await mount([msg('m1', 'me', '間違い', T1)])
    $('.msg-bubble').dispatchEvent(new MouseEvent('contextmenu', { cancelable: true })); await nextTick()
    H.confirmAnswer = false
    await click($('.action-item.danger'))
    await vi.runAllTimersAsync()
    expect(H.asked).toEqual(['このメッセージの送信を取り消しますか？'])
    expect(H.deleted).toEqual([])
    $('.msg-bubble').dispatchEvent(new MouseEvent('contextmenu', { cancelable: true })); await nextTick()
    H.confirmAnswer = true
    await click($('.action-item.danger'))
    await vi.runAllTimersAsync()
    expect(H.deleted).toEqual(['m1'])
  })

  it('キャンセルと外側で閉じる', async () => {
    await mount([msg('a', 'u1', 'x', T1)])
    $('.msg-bubble').dispatchEvent(new MouseEvent('contextmenu', { cancelable: true })); await nextTick()
    await click($('.action-item.cancel'))
    expect($('.action-sheet')).toBeNull()
    $('.msg-bubble').dispatchEvent(new MouseEvent('contextmenu', { cancelable: true })); await nextTick()
    await click($('.action-overlay'))
    expect($('.action-sheet')).toBeNull()
  })
})

describe('@の候補', () => {
  const people = [
    { id: 'me', name: '自分', isMe: true },
    { id: 'u1', name: 'Yamada', isMe: false },
    { id: 'u2', name: 'yoshida', isMe: false },
    { id: 'u3', name: 'Sato', isMe: false },
  ]

  it('@ の後の文字で自分以外を絞り（大文字小文字を区別しない）、選ぶと @名前 と空白を入れる', async () => {
    await mount([], people)
    await type('こんにちは @')
    expect($$('.mention-item').map(e => e.textContent.trim())).toEqual(['@Yamada', '@yoshida', '@Sato'])
    await type('こんにちは @Y')
    expect($$('.mention-item').map(e => e.textContent.trim())).toEqual(['@Yamada', '@yoshida'])
    await type('こんにちは @ya 続き', 'こんにちは @ya'.length)
    expect($$('.mention-item').map(e => e.textContent.trim())).toEqual(['@Yamada'])
    $('.mention-item').dispatchEvent(new MouseEvent('mousedown', { cancelable: true }))
    await nextTick(); await nextTick()
    const ta = $('.chat-input')
    expect(ta.value).toBe('こんにちは @Yamada  続き')
    expect(ta.selectionStart).toBe('こんにちは @Yamada '.length)
    expect($('.mention-popup')).toBeNull()
  })

  it('@ の後に空白が来たら候補を閉じる。当てはまる人がいなければ出さない', async () => {
    await mount([], people)
    await type('@')
    expect($('.mention-popup')).not.toBeNull()
    await type('@ ')
    expect($('.mention-popup')).toBeNull()
    await type('@zz')
    expect($('.mention-popup')).toBeNull()
  })

  it('@ の後は英数字だけを名前の手がかりにする（かなが続くと候補を閉じる）', async () => {
    await mount([], [{ id: 'u1', name: '山田', isMe: false }])
    await type('@')
    expect($$('.mention-item').map(e => e.textContent.trim())).toEqual(['@山田'])
    await type('@山')
    expect($('.mention-popup')).toBeNull()
  })
})

describe('閉じる', () => {
  it('× と外側で閉じる', async () => {
    await mount()
    await click($('.chat-close-btn'))
    expect(closed).toBe(1)
    await click($('.modal-overlay'))
    expect(closed).toBe(2)
    await click($('.chat-sheet'))
    expect(closed).toBe(2)
  })
})
