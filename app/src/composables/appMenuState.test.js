// @vitest-environment node
// ↑ ブラウザの機能を使わないテスト。jsdom の用意を省いて速く回す（関門の時間）
import { describe, it, expect, vi, beforeEach } from 'vitest'

describe('閉じてはいけないモーダルの Back guard（IMPORT-001）', () => {
  beforeEach(() => { vi.resetModules() })

  it('登録が無ければ Back を止めない', async () => {
    const { isBackBlocked } = await import('./appMenuState.js')
    expect(isBackBlocked()).toBe(false)
  })

  it('guard が true を返すあいだだけ Back を止める', async () => {
    const { registerModalBackGuard, isBackBlocked } = await import('./appMenuState.js')
    let blocking = false
    const unregister = registerModalBackGuard(() => blocking)

    expect(isBackBlocked()).toBe(false)
    blocking = true
    expect(isBackBlocked()).toBe(true)
    blocking = false
    expect(isBackBlocked()).toBe(false)

    unregister()
  })

  it('解除すると止めなくなる（モーダルの unmount 後に残らない）', async () => {
    const { registerModalBackGuard, isBackBlocked } = await import('./appMenuState.js')
    const unregister = registerModalBackGuard(() => true)
    expect(isBackBlocked()).toBe(true)

    unregister()
    expect(isBackBlocked()).toBe(false)
  })

  it('複数登録では1つでも true なら止める', async () => {
    const { registerModalBackGuard, isBackBlocked } = await import('./appMenuState.js')
    const off1 = registerModalBackGuard(() => false)
    const off2 = registerModalBackGuard(() => true)
    expect(isBackBlocked()).toBe(true)

    off2()
    expect(isBackBlocked()).toBe(false)
    off1()
  })

  it('guard が例外を投げても Back 制御を壊さない', async () => {
    const { registerModalBackGuard, isBackBlocked } = await import('./appMenuState.js')
    const off = registerModalBackGuard(() => { throw new Error('boom') })
    expect(isBackBlocked()).toBe(false)
    off()
  })
})
