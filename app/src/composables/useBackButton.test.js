// 端末・ブラウザの戻ると終了の確認（composables/useBackButton.js）。
// 層を閉じる中身は nav.js（そちらのテスト）。ここは App との継ぎ目だけを見る:
// 付けた popstate・click を外す／ホームで戻ると確認が出て、もう一度で消える／終了すると戻り切り、残ったら案内する。
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { createApp, h } from 'vue'

const nav = vi.hoisted(() => ({ handleBack: vi.fn(), initNavHistory: vi.fn(), armRootGuard: vi.fn(), allowExit: vi.fn(), isAtRoot: vi.fn(() => true) }))
vi.mock('./nav.js', () => nav)
const blocked = vi.hoisted(() => ({ isBackBlocked: vi.fn(() => false) }))
vi.mock('./appMenuState.js', () => blocked)
const { useBackButton } = await import('./useBackButton.js')

let app = null, host = null, api = null, toasts = []
beforeEach(() => {
  vi.useFakeTimers()
  Object.values(nav).forEach(f => f.mockClear())
  toasts = []
  host = document.createElement('div')
  document.body.appendChild(host)
  app = createApp({ setup() { api = useBackButton({ showToast: (m) => toasts.push(m) }); return () => h('div') } })
  app.mount(host)
})
afterEach(() => { app?.unmount(); host?.remove(); app = null; vi.useRealTimers(); vi.restoreAllMocks() })

describe('useBackButton', () => {
  it('付けたときに履歴を整え、戻るを nav.js へ渡す（閉じられないものがある間の判定も渡す）', () => {
    expect(nav.initNavHistory).toHaveBeenCalledTimes(1)
    window.dispatchEvent(new PopStateEvent('popstate'))
    expect(nav.handleBack).toHaveBeenCalledTimes(1)
    expect(nav.handleBack.mock.calls[0][0].blocked).toBe(blocked.isBackBlocked)
  })

  it('ホームで戻ると終了の確認を出し、もう一度戻るとやめる', () => {
    window.dispatchEvent(new PopStateEvent('popstate'))
    nav.handleBack.mock.calls[0][0].onRoot()
    expect(api.showExitConfirm.value).toBe(true)
    expect(nav.armRootGuard).toHaveBeenCalled()
    nav.handleBack.mock.calls[0][0].onRoot()
    expect(api.showExitConfirm.value).toBe(false)
  })

  it('終了すると戻るを通して履歴を戻り、まだ居れば案内を出す', () => {
    const back = vi.spyOn(history, 'back').mockImplementation(() => {})
    api.showExitConfirm.value = true
    api.onConfirmExit()
    expect(api.showExitConfirm.value).toBe(false)
    expect(nav.allowExit).toHaveBeenCalled()
    vi.advanceTimersByTime(500)
    expect(back).toHaveBeenCalledTimes(1)
    expect(toasts).toEqual(['端末の戻るをもう一度押すと終了します'])
  })

  it('外すと popstate と click を外す', () => {
    app.unmount(); app = null
    window.dispatchEvent(new PopStateEvent('popstate'))
    window.dispatchEvent(new Event('click'))
    expect(nav.handleBack).not.toHaveBeenCalled()
    expect(nav.armRootGuard).not.toHaveBeenCalled()
  })
})
