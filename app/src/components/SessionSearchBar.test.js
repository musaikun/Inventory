// 棚卸・発注の画面の検索欄（components/SessionSearchBar.vue）。外から触るのは focus と blur だけ、
// 文字は sessionScreenState の searchText と分け合い、押したことを App へ返す。
import { describe, it, expect, beforeEach, afterEach } from 'vitest'
import { createApp, h, nextTick, ref } from 'vue'
import SessionSearchBar from './SessionSearchBar.vue'
import { searchText, resetSessionScreenState } from '../composables/sessionScreenState.js'

let app, host, ev, bar
async function mount(props = {}) {
  ev = []
  bar = ref(null)
  host = document.createElement('div')
  document.body.appendChild(host)
  const on = (n) => () => ev.push(n)
  app = createApp({
    render: () => h(SessionSearchBar, {
      ref: bar, ...props,
      onForceStop: on('stop'), onTextSearch: on('search'), onSearchFocus: on('focus'), onVoiceToggle: on('voice'),
    }),
  })
  app.mount(host)
  await nextTick()
}
beforeEach(() => resetSessionScreenState())
afterEach(() => { app?.unmount(); host?.remove() })

describe('SessionSearchBar', () => {
  it('focus と blur を出す。文字は searchText に入る', async () => {
    await mount()
    const input = host.querySelector('input')
    bar.value.focus()
    expect(document.activeElement).toBe(input)
    expect(ev).toEqual(['focus'])
    bar.value.blur()
    expect(document.activeElement).not.toBe(input)
    input.value = 'なす'; input.dispatchEvent(new Event('input'))
    expect(searchText.value).toBe('なす')
  })

  it('Enter と検索のボタンで検索を返す', async () => {
    await mount()
    host.querySelector('input').dispatchEvent(new KeyboardEvent('keyup', { key: 'Enter' }))
    host.querySelector('.search-btn[title="検索"]').click()
    expect(ev).toEqual(['search', 'search'])
  })

  it('連続の声のときだけ帯と停止を出す。バーコードのボタンは隠している', async () => {
    await mount({ continuousMode: true, isListening: true })
    expect(host.querySelector('.continuous-status').textContent).toBe('聞いています…')
    host.querySelector('.continuous-stop-btn').click()
    expect(ev).toEqual(['stop'])
    expect(host.querySelector('.barcode-btn')).toBe(null)
  })
})
