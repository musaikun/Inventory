// デスクトップの外枠（composables/useDesktopShell.js）: 広い画面・ログイン済み・アプリ内の画面だけサイドナビ。
// body に dt-shell と data-view を付け、外すと消す。
import { describe, it, expect, afterEach, vi } from 'vitest'
import { createApp, h, ref, nextTick } from 'vue'

let app = null, host = null
afterEach(() => { app?.unmount(); host?.remove(); app = null; vi.unstubAllGlobals(); vi.resetModules() })

async function mount(wide, view = 'sessions', authed = true) {
  vi.stubGlobal('matchMedia', (q) => ({ matches: wide, media: q, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} }))
  const { useDesktopShell } = await import('./useDesktopShell.js')
  const currentView = ref(view), isAuthenticated = ref(authed)
  let shell
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ setup() { shell = useDesktopShell({ currentView, isAuthenticated }); return () => h('div') } })
  app.mount(host)
  return { shell, currentView, isAuthenticated }
}

describe('useDesktopShell', () => {
  it('広い画面・ログイン済み・アプリ内ならサイドナビを出し、body に dt-shell と data-view', async () => {
    const { shell, currentView } = await mount(true)
    expect(shell.showDesktopNav.value).toBe(true)
    expect(document.body.classList.contains('dt-shell')).toBe(true)
    expect(document.body.dataset.view).toBe('sessions')
    currentView.value = 'landing'
    await nextTick()
    expect(shell.showDesktopNav.value).toBe(false)
    expect(document.body.classList.contains('dt-shell')).toBe(false)
    expect(document.body.dataset.view).toBe('landing')
  })

  it('狭い画面・未ログインでは出さない', async () => {
    expect((await mount(false)).shell.showDesktopNav.value).toBe(false)
    app.unmount(); app = null
    expect((await mount(true, 'sessions', false)).shell.showDesktopNav.value).toBe(false)
  })

  it('外すと body の印を消す', async () => {
    await mount(true)
    app.unmount(); app = null
    expect(document.body.classList.contains('dt-shell')).toBe(false)
    expect(document.body.dataset.view).toBeUndefined()
  })
})
