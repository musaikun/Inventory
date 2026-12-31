/**
 * ホームの下の帯（HomeDock）の指の動き（UX-001・User 2026-12-31）。
 * - 帯を左右になぞる: 指の下の種類に次々替わる（押せないものは飛ばす）
 * - 上へ引く: 指についてせり上がって大きいボタンに開く。大きいときに下へ引くと縮む
 * 画面の端から始めた指には反応しない（端末の戻ると取り合わない → utils/edgeSwipe）
 */
import { ref, type Ref } from 'vue'
import { EDGE_PX } from '../utils/edgeSwipe.js'

const GLIDE = 5         // 横にこれだけ動いたら、なぞる
const PULL = 14         // 縦にこれだけ動いたら、引く。押すだけの指も数px〜10pxほどずれるので、短くすると押せなくなる
const NEAR = 24         // 大きさが変わらずに終わり、ずれがこれより短ければ、押したことにする
const LOOSE = 8         // これより短いずれは、ブラウザが click にする
const FLICK = .35       // px/ms。はじいたときは、動いた長さによらず向きで決める
const AFTER = 80        // 離した直後の click は押したことにしない

export function useDockGlide(o: {
  bar: Ref<HTMLElement | null>
  /** 大きいボタンと帯の高さの差 */
  range: () => number
  big: () => boolean
  off: () => boolean
  setBig: (v: boolean) => void
  /** なぞった先の種類（並びの番号） */
  glide: (i: number) => void
}) {
  const axis = ref<'' | 'x' | 'y'>('')
  const lift = ref(0)      // 引いている間の開き具合（0=帯・1=大きい）
  let from: { id: number, x: number, y: number, t: number, on: HTMLButtonElement | null } | null = null
  let ended = -Infinity, now = -1

  function under(x: number) {
    const bar = o.bar.value
    if (!bar) return
    const all = Array.from(bar.querySelectorAll('button')), box = all.map(b => b.getBoundingClientRect())
    const hit = box.findIndex(r => x >= r.left && x < r.right)
    const i = hit >= 0 ? hit : x < (box[0]?.left ?? 0) ? 0 : all.length - 1
    if (all[i]?.disabled !== false || i === now) return
    if (now >= 0 && 'vibrate' in navigator) navigator.vibrate(8)
    now = i
    o.glide(i)
  }
  function pointerdown(e: PointerEvent) {
    if (o.off() || from || e.button > 0 || e.clientX <= EDGE_PX || e.clientX >= window.innerWidth - EDGE_PX) return
    from = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), on: e.target instanceof Element ? e.target.closest('button') : null }
  }
  function pointermove(e: PointerEvent) {
    if (!from || e.pointerId !== from.id) return
    const dx = e.clientX - from.x, dy = e.clientY - from.y
    if (!axis.value) {
      const side = Math.abs(dx) >= Math.abs(dy)
      if (side ? Math.abs(dx) < GLIDE || o.big() || !from.on || !o.bar.value?.contains(from.on) : Math.abs(dy) < PULL) return
      axis.value = side ? 'x' : 'y'
      now = -1
      if (e.currentTarget instanceof HTMLElement && typeof e.currentTarget.setPointerCapture === 'function') { try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* 指がもう離れている */ } }
    }
    if (axis.value === 'x') under(e.clientX)
    else lift.value = Math.max(0, Math.min(1, (o.big() ? 1 : 0) - (dy - Math.sign(dy) * PULL) / Math.max(1, o.range())))
  }
  function finish(e: PointerEvent) {
    if (!from || e.pointerId !== from.id) return
    const speed = (e.clientY - from.y) / Math.max(1, performance.now() - from.t)
    const far = Math.max(Math.abs(e.clientX - from.x), Math.abs(e.clientY - from.y)), was = axis.value, on = from.on
    axis.value = ''
    from = null
    // 途中で取り上げられた指（着信など）は、元の大きさへ戻す
    if (e.type !== 'pointercancel') {
      const big = was !== 'y' ? o.big() : Math.abs(speed) > FLICK ? speed < 0 : lift.value > .5
      if (big !== o.big()) o.setBig(big)
      else if (was !== 'x' && far >= LOOSE && far < NEAR) { on?.click(); ended = performance.now() }
    }
    if (was) ended = performance.now()
  }
  function click(e: Event) {
    if (performance.now() - ended < AFTER) { e.stopPropagation(); e.preventDefault() }
  }
  return { axis, lift, on: { pointerdown, pointermove, pointerup: finish, pointercancel: finish }, click }
}
