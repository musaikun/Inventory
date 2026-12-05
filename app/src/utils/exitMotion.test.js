import { describe, it, expect, vi } from 'vitest'
import { _play } from './exitMotion.js'

describe('閉じるときの動き（D-066）', () => {
  function mk(html) {
    const parent = document.createElement('div'); parent.innerHTML = html
    document.body.appendChild(parent)
    const el = parent.firstElementChild; el.remove()
    return { parent, el }
  }
  it('全面の画面は戻して右へ抜け、押せない。少しあとに消える', () => {
    vi.useFakeTimers()
    const { parent, el } = mk('<div class="pt-page"><button>x</button></div>')
    expect(_play(el, parent, null)).toBe(true)
    expect(parent.contains(el)).toBe(true)
    expect(el.classList.contains('pt-out-page')).toBe(true)
    expect(el.hasAttribute('inert')).toBe(true)
    vi.advanceTimersByTime(400)
    expect(parent.contains(el)).toBe(false)
    vi.useRealTimers()
  })
  it('幕のシートは中のシートが下へ、真ん中の確認は沈む', () => {
    const a = mk('<div class="modal-overlay"><div class="modal-sheet"></div></div>')
    _play(a.el, a.parent, null)
    expect(a.el.querySelector('.modal-sheet').classList.contains('pt-out-down')).toBe(true)
    const b = mk('<div class="pt-fade"><div class="pt-dialog"></div></div>')
    _play(b.el, b.parent, null)
    expect(b.el.querySelector('.pt-dialog').classList.contains('pt-out-sink')).toBe(true)
  })
  it('同じ場所へ入れ替わった（数の入力の前後送り・data-pt-swap）ときは閉じる動きを出さない', () => {
    const { parent, el } = mk('<div class="modal-overlay"><div class="modal-sheet"></div></div>')
    const next = document.createElement('div'); next.className = 'modal-overlay'; next.setAttribute('data-pt-swap', '')
    parent.appendChild(next)
    expect(_play(el, parent, null)).toBe(false)
    expect(parent.contains(el)).toBe(false)
  })
  it('対象でない要素・もう動いている要素は何もしない', () => {
    const a = mk('<div class="row"></div>')
    expect(_play(a.el, a.parent, null)).toBe(false)
    expect(a.parent.contains(a.el)).toBe(false)
    const b = mk('<div class="pt-page pt-out"></div>')
    expect(_play(b.el, b.parent, null)).toBe(false)
  })
})
