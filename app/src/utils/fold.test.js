// 折りたたみの開閉の動き: 高さを動かし終えてから閉じる・途中で押し直したら今の高さから折り返す
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest'
import { foldDetails, foldOut, installFold } from './fold'

let d, runs, reduce
const finish = () => runs.at(-1).onfinish()
beforeEach(() => {
  runs = []; reduce = false
  vi.stubGlobal('matchMedia', () => ({ matches: reduce }))
  document.body.innerHTML = '<details><summary><b>見出し</b></summary><p>中身</p></details>'
  d = document.querySelector('details')
  d.animate = (frames) => { const a = { frames, cancel: vi.fn(), onfinish: null }; runs.push(a); return a }
  d.now = null
  d.getBoundingClientRect = () => ({ height: d.now ?? (d.open ? 300 : 44) })
})
afterEach(() => { vi.unstubAllGlobals(); document.body.innerHTML = '' })

describe('折りたたみ', () => {
  it('開くときも閉じるときも高さを動かし、閉じる側は終わってから中身をしまう', () => {
    foldDetails(d)
    expect(runs[0].frames).toEqual({ height: ['44px', '300px'] })
    finish(); expect(d.open).toBe(true); expect(d.style.overflow).toBe('')
    foldDetails(d)
    expect(runs[1].frames).toEqual({ height: ['300px', '44px'] })
    expect([d.open, d.classList.contains('folding')]).toEqual([true, true])
    finish(); expect([d.open, d.classList.contains('folding')]).toEqual([false, false])
  })
  it('途中で押し直すと、今の高さから折り返す', () => {
    d.open = true; foldDetails(d)
    const cancel = runs[0].cancel
    d.now = 120; cancel.mockImplementation(() => { d.now = null })
    foldDetails(d)
    expect(runs[1].frames).toEqual({ height: ['120px', '300px'] })
    finish(); expect(d.open).toBe(true)
  })
  it('動きを減らす設定なら、動かさずに開閉する', () => {
    reduce = true; foldDetails(d)
    expect([runs.length, d.open]).toEqual([0, true])
    const done = vi.fn(); foldOut(d, done); expect(done).toHaveBeenCalled()
  })
  it('見出しを押すと効く。自分で止めた押下には手を出さない', () => {
    const doc = document.implementation.createHTMLDocument()
    installFold(doc); doc.body.append(d)
    const click = () => d.querySelector('b').dispatchEvent(new MouseEvent('click', { bubbles: true, cancelable: true }))
    click(); expect(runs.length).toBe(1); finish()
    d.addEventListener('click', e => e.preventDefault())
    click(); expect(runs.length).toBe(1)
  })
})
