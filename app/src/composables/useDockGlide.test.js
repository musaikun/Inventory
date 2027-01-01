// 下の帯の指の動き（UX-001）: なぞると切り替わる・引くと開け閉めする・画面の端からは動かない
import { it, expect, beforeEach } from 'vitest'
import { ref } from 'vue'
import { useDockGlide } from './useDockGlide.js'

let g, home, work, seen, big, bar   // home: なぞるだけ（ホーム）。work: 引くだけ（詳細・業務管理）
beforeEach(() => {
  seen = []; big = false
  bar = document.createElement('div')
  for (let i = 0; i < 6; i++) { const b = document.createElement('button'); b.disabled = i === 2; b.getBoundingClientRect = () => ({ left: 30 + i * 50, right: 80 + i * 50, width: 50 }); b.onclick = () => seen.push('押す'); bar.append(b) }
  Object.defineProperty(window, 'innerWidth', { configurable: true, value: 390 })
  const o = { off: () => false }
  home = useDockGlide({ ...o, glide: { bar: ref(bar), to: i => { seen.push(i) } } })
  work = useDockGlide({ ...o, pull: { range: () => 80, big: () => big, setBig: v => { seen.push(v) } } })
  g = home
})
const ev = (type, x, y, target = bar.children[0]) => ({ type, pointerId: 1, button: 0, clientX: x, clientY: y, target, currentTarget: null })
const drag = (pts, last = 'pointerup') => { g.on.pointerdown(ev('pointerdown', ...pts[0])); for (const p of pts.slice(1)) g.on.pointermove(ev('pointermove', ...p)); g.on[last](ev(last, ...pts.at(-1))) }

it('なぞると指の下の種類に替わる。押せない種類は飛ばす。離したあとにブラウザが出す click は捨てる', () => {
  drag([[40, 700], [60, 700], [110, 702], [150, 702], [200, 702], [999, 702]])
  expect(seen).toEqual([0, 1, 3, 5])
  let stopped = 0
  const click = x => g.click({ isTrusted: true, detail: 1, stopPropagation: () => { stopped++ }, preventDefault: () => { stopped++ }, ...x })
  click(); expect(stopped).toBe(2)
  click({ isTrusted: false }); click({ detail: 0 }); expect(stopped, '自分で出した click・キーボードは通す').toBe(2)
})
it('上へ引くと開き、下へ引くと縮む。途中で取り上げられたら変えない', async () => {
  drag([[100, 700], [100, 690], [100, 640]]); expect(seen, 'ホームの帯は引いても何も起きない').toEqual([])
  g = work
  drag([[100, 700], [100, 690], [100, 640]]); expect(seen).toEqual([true])
  big = true; drag([[100, 700], [100, 712], [100, 770]]); expect(seen).toEqual([true, false])
  drag([[100, 700], [100, 712], [100, 770]], 'pointercancel'); expect(seen).toEqual([true, false])
})
it('画面の端から始めた指・帯の外の横の動きでは何もしない', () => {
  drag([[10, 700], [100, 700]]); drag([[380, 700], [200, 700]])
  g.on.pointerdown(ev('pointerdown', 100, 660, document.body)); g.on.pointermove(ev('pointermove', 160, 660, document.body)); g.on.pointerup(ev('pointerup', 160, 660))
  expect(seen).toEqual([])
})
it('ブラウザの click を待たず、離したときに押したことにする（画面の端でも）', () => {
  drag([[100, 700]]); drag([[10, 700], [12, 701]]); expect(seen).toEqual(['押す', '押す'])
  drag([[100, 700]], 'pointercancel'); expect(seen).toHaveLength(2)
})
it('押した指が少しずれても、引いたことにせず押したことにする', () => {
  drag([[100, 700], [101, 710]]); drag([[100, 700], [101, 690]]); expect(seen).toEqual(['押す', '押す'])
  g = work; big = true; drag([[100, 700], [112, 703]]); expect(seen).toEqual(['押す', '押す', '押す'])
  drag([[100, 700], [140, 703]]); expect(seen, '大きく動いたら押したことにしない').toHaveLength(3)
})
