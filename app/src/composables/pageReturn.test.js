// 独立ページの戻り先（composables/pageReturn.js）: 来る前の画面へ返す。棚卸中などから来たらホームへ。1度取り出したら既定に戻る。
import { describe, it, expect } from 'vitest'
import { ref } from 'vue'
import { usePageReturn } from './pageReturn.js'

function setup(start) {
  const currentView = ref(start)
  const r = usePageReturn(currentView)
  const open = (v) => { r.rememberFrom(v); currentView.value = v }
  return { currentView, r, open }
}

describe('usePageReturn', () => {
  it('ホームから開いた履歴はホームへ返す', () => {
    const { r, open } = setup('sessions')
    open('history')
    expect(r.take()).toBe('sessions')
  })

  it('棚卸中から開いた履歴はホームへ返す（数えかけに割り込まない）', () => {
    const { r, open } = setup('session')
    open('history')
    expect(r.take()).toBe('sessions')
  })

  it('独立ページでない画面で取り出すとホーム', () => {
    expect(setup('session-detail').r.take()).toBe('sessions')
  })

  it('同じ画面を開き直しても戻り先は変えない。取り出したら既定（ホーム）に戻る', () => {
    const { r, open, currentView } = setup('sessions')
    open('history')
    r.rememberFrom('history')
    expect(r.take()).toBe('sessions')
    currentView.value = 'history'
    expect(r.take()).toBe('sessions')
  })
})
