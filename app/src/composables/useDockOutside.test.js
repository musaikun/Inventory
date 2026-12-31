// 下の大きいボタンの外を触ったら閉じる（UX-001）: 押す・上下のスライドで閉じ、左右・長押し・2本指・帯の中では閉じない
import { it, expect, beforeEach, vi } from 'vitest'
import { useDockOutside } from './useDockOutside.js'

let n, on, active
const ev = (pts, target = document.body) => ({ target, touches: pts.map(([clientX, clientY]) => ({ clientX, clientY })) })
const swipe = (...pts) => { n = 0; on.touchstart(ev([pts[0]])); for (const p of pts.slice(1)) on.touchmove(ev([p])); on.touchend(); return n }
beforeEach(() => { n = 0; active = true; on = useDockOutside({ active: () => active, close: () => { n++ } }) })

it('押す・上下のスライドで1回だけ閉じる。左右では閉じない', () => {
  expect(swipe([100, 300]), 'click や scroll が来なくても').toBe(1)
  expect(swipe([100, 300], [103, 310])).toBe(1)
  expect(swipe([100, 300], [101, 330], [101, 380])).toBe(1)
  expect(swipe([100, 300], [101, 270])).toBe(1)
  expect(swipe([100, 300], [130, 302], [130, 400])).toBe(0)
})
it('長押し・2本指・帯の中・閉じているときは何もしない', () => {
  const now = vi.spyOn(performance, 'now').mockReturnValue(0)
  on.touchstart(ev([[100, 300]])); now.mockReturnValue(500); on.touchend(); now.mockRestore()
  on.touchstart(ev([[100, 300]])); on.touchstart(ev([[100, 300], [200, 300]])); on.touchmove(ev([[100, 400], [200, 200]])); on.touchend()
  const dock = document.createElement('div'); dock.className = 'dk'
  on.touchstart(ev([[100, 300]], dock)); on.touchend(); on.click({ target: dock })
  active = false; swipe([100, 300]); on.click({ target: document.body })
  expect(n).toBe(0)
  active = true; on.click({ target: document.body }); expect(n, 'マウス・キーボードは click').toBe(1)
})
