/**
 * 折りたたみ（アコーディオン）の開閉の動き。アプリの <details> すべてと、ホームの「お知らせ」に効く（User 2026-12-28）。
 * CSS だけの方法（interpolate-size）は使えないブラウザがあり、そこでは一瞬で切り替わってカクつく。
 * 開く前と後の高さを測って動かすので、どのブラウザでも同じに動く。途中で押し直したら、今の高さから折り返す
 */
/** 動く長さが大きいほど、少しゆっくり */
const msOf = (px: number) => Math.round(Math.min(380, 220 + Math.abs(px) * .3))
const EASE = 'cubic-bezier(.3, 0, .2, 1)'
interface Run { a: Animation, open: boolean }
const running = new WeakMap<HTMLElement, Run>()

const still = (el: HTMLElement) => typeof el.animate !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches

function slide(el: HTMLElement, from: number, to: number, open: boolean, done: () => void) {
  el.style.overflow = 'hidden'
  el.style.boxSizing = 'border-box'
  const a = el.animate({ height: [`${from}px`, `${to}px`] }, { duration: msOf(to - from), easing: EASE, fill: 'both' })
  running.set(el, { a, open })
  a.onfinish = () => {
    done()   // 閉じる側は、動きを外す前に中身をしまう（元の高さが一瞬見えないように）
    running.delete(el)
    a.cancel()
    el.style.overflow = el.style.boxSizing = ''
  }
}
const heightOf = (el: HTMLElement) => el.getBoundingClientRect().height

/** <details> を開閉する。押した向きの反対へ */
export function foldDetails(d: HTMLDetailsElement): void {
  const now = running.get(d)
  const open = !(now ? now.open : d.open)
  if (still(d)) { d.open = open; return }
  const from = heightOf(d)
  now?.a.cancel()
  d.open = open
  const to = heightOf(d)
  d.open = true   // 閉じる間も中身を見せておく
  d.classList.toggle('folding', !open)
  slide(d, from, to, open, () => { d.open = open; d.classList.remove('folding') })
}

/** 出入りする要素の高さを動かす（Vue の <Transition> の enter / leave から） */
export function foldIn(el: Element, done: () => void): void {
  if (!(el instanceof HTMLElement) || still(el)) return done()
  running.get(el)?.a.cancel()
  slide(el, 0, heightOf(el), true, done)
}
export function foldOut(el: Element, done: () => void): void {
  if (!(el instanceof HTMLElement) || still(el)) return done()
  const from = heightOf(el)
  running.get(el)?.a.cancel()
  slide(el, from, 0, false, done)
}

/** アプリの <summary> を押したときの開閉を、すべてこの動きにする（キーボードの操作も click で届く） */
export function installFold(root: Document = document): void {
  root.addEventListener('click', e => {
    if (e.defaultPrevented || !(e.target instanceof Element)) return
    const s = e.target.closest('summary'), d = s?.parentElement
    if (!(d instanceof HTMLDetailsElement) || e.target.closest('button, a, input, select, textarea, label')) return
    e.preventDefault()
    foldDetails(d)
  })
}
