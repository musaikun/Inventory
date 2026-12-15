import { describe, it, expect } from 'vitest'
import { edgeTouchStart, edgeTouchEnd, EDGE_PX } from './edgeSwipe.js'

const ev = (el, x) => ({ currentTarget: el, touches: [{ clientX: x }] })
describe('端から始まった指は帯を払わない（戻るのジェスチャと取り違えない）', () => {
  it('左右の端では横スクロールを止め、指を離すと戻す。内側では何もしない', () => {
    const el = document.createElement('div')
    const w = window.innerWidth
    edgeTouchStart(ev(el, 4)); expect(el.style.overflowX).toBe('hidden')
    edgeTouchEnd({ currentTarget: el }); expect(el.style.overflowX).toBe('')
    edgeTouchStart(ev(el, w - 3)); expect(el.style.overflowX).toBe('hidden')
    edgeTouchEnd({ currentTarget: el })
    edgeTouchStart(ev(el, EDGE_PX + 30)); expect(el.style.overflowX).toBe('')
  })
})
