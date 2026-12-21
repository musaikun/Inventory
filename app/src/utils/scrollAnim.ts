/**
 * 横につながった画面の切り替えを、ほかの画面を開く速さ（--pt-dur 0.26 秒・減速）で動かす。
 * ブラウザの smooth スクロールは遅く、速さも端末で違う（User 2026-12-06・12-07「0.26 秒にそろえる」）。
 * 動かしている間は scroll-snap を外す（1フレームごとに吸い付いて引っかかるため）。
 * 動きを減らす設定・smooth=false ではすぐ移す。戻り値は止める関数
 */
export const PANE_MS = 260

export function animateScrollLeft(el: HTMLElement | null | undefined, left: number, { smooth = true }: { smooth?: boolean } = {}): () => void {
  if (!el) return () => {}
  const still = !smooth || typeof requestAnimationFrame !== 'function'
    || (typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches)
  if (still) { el.scrollLeft = left; return () => {} }
  const from = el.scrollLeft, t0 = performance.now()
  const snap = el.style.scrollSnapType
  el.style.scrollSnapType = 'none'
  let raf = 0
  const done = () => { el.style.scrollSnapType = snap }
  const step = (now: number): void => {
    const k = Math.min(1, (now - t0) / PANE_MS)
    el.scrollLeft = from + (left - from) * (1 - Math.pow(1 - k, 3))
    if (k < 1) raf = requestAnimationFrame(step)
    else done()
  }
  raf = requestAnimationFrame(step)
  return () => { cancelAnimationFrame(raf); done() }
}
