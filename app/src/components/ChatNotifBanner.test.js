// チャットの知らせ（ChatNotifBanner.vue）: show で出て、3.5 秒か押すと消える。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h, ref, nextTick } from 'vue'
import ChatNotifBanner from './ChatNotifBanner.vue'

let app = null, host = null
const api = ref(null)
// 消えるときの動き（Transition）は jsdom では終わらないので、出ていく途中のものは消えたと見る
const banner = () => host.querySelector('.chat-notif-banner:not(.chat-notif-leave-active)')

beforeEach(() => {
  vi.useFakeTimers()
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ render: () => h(ChatNotifBanner, { ref: api }) })
  app.mount(host)
})
afterEach(() => { app.unmount(); host.remove(); vi.useRealTimers() })

describe('ChatNotifBanner', () => {
  it('はじめは出ない。show で送り手と本文が出る', async () => {
    expect(banner()).toBeNull()
    api.value.show('こんにちは', '山田')
    await nextTick()
    expect(host.querySelector('.chat-notif-sender').textContent).toBe('山田')
    expect(host.querySelector('.chat-notif-text').textContent).toBe('こんにちは')
  })

  it('3.5 秒で消える。続けて出すと時間は後の分から', async () => {
    api.value.show('a')
    vi.advanceTimersByTime(3000)
    api.value.show('b')
    vi.advanceTimersByTime(3000)
    await nextTick()
    expect(host.querySelector('.chat-notif-text').textContent).toBe('b')
    vi.advanceTimersByTime(500)
    await nextTick()
    expect(banner()).toBeNull()
  })

  it('押すと消える', async () => {
    api.value.show('a')
    await nextTick()
    banner().click()
    await nextTick()
    expect(banner()).toBeNull()
  })
})
