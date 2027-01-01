/**
 * 下の帯（ホームの HomeDock・詳細と業務管理の WorkDock）の指の動き（UX-001・User 2026-12-31）。
 * - 左右になぞる（ホーム・glide）: 指の下の種類に次々替わる（押せないものは飛ばす）
 * - 上へ引く（詳細・pull）: 指についてせり上がって残りを出す。開いているときに下へ引くとしまう
 * - 押す: ブラウザの click を待たず、指を離したときに押したことにする。一覧が流れている間に押すと、
 *   ブラウザは初めの1回を流れを止めるのに使い、click を出さない（2回押すことになる）
 * 画面の端から始めた指では、なぞる・引くは動かない（端末の戻ると取り合わない → utils/edgeSwipe）
 */
import { ref, type Ref } from 'vue'
import { EDGE_PX } from '../utils/edgeSwipe.js'

const GLIDE = 5         // 横にこれだけ動いたら、なぞる
const PULL = 14         // 縦にこれだけ動いたら、引く。押すだけの指も数px〜10pxほどずれるので、短くすると押せなくなる
const NEAR = 24         // 大きさが変わらずに終わり、ずれがこれより短ければ、押したことにする
const FLICK = .35       // px/ms。はじいたときは、動いた長さによらず向きで決める
const AFTER = 400       // 離したあとにブラウザが出す click は捨てる（もう押したことにしたか、なぞった・引いたあと）

export function useDockGlide(o: {
  /** なぞる帯と、なぞった先（並びの番号） */
  glide?: { bar: Ref<HTMLElement | null>, to: (i: number) => void }
  /** 引いて出す分の高さと、開いているか */
  pull?: { range: () => number, big: () => boolean, setBig: (v: boolean) => void }
  off: () => boolean
}) {
  const axis = ref<'' | 'x' | 'y'>('')
  const lift = ref(0)      // 引いている間の開き具合（0=しまってある・1=出ている）
  let from: { id: number, x: number, y: number, t: number, edge: boolean, on: HTMLButtonElement | null } | null = null
  let ended = -Infinity, now = -1

  function under(x: number) {
    const bar = o.glide?.bar.value
    if (!bar) return
    const all = Array.from(bar.querySelectorAll('button')), box = all.map(b => b.getBoundingClientRect())
    const hit = box.findIndex(r => x >= r.left && x < r.right)
    const i = hit >= 0 ? hit : x < (box[0]?.left ?? 0) ? 0 : all.length - 1
    if (all[i]?.disabled !== false || i === now) return
    if (now >= 0 && 'vibrate' in navigator) navigator.vibrate(8)
    now = i
    o.glide?.to(i)
  }
  function pointerdown(e: PointerEvent) {
    if (o.off() || (from && !e.isPrimary) || e.button > 0) return
    axis.value = ''
    from = { id: e.pointerId, x: e.clientX, y: e.clientY, t: performance.now(), edge: e.clientX <= EDGE_PX || e.clientX >= window.innerWidth - EDGE_PX,
      on: e.target instanceof Element ? e.target.closest('button') : null }
  }
  function pointermove(e: PointerEvent) {
    if (!from || from.edge || e.pointerId !== from.id) return
    const dx = e.clientX - from.x, dy = e.clientY - from.y
    if (!axis.value) {
      const side = Math.abs(dx) >= Math.abs(dy)
      if (side ? Math.abs(dx) < GLIDE || !from.on || !o.glide?.bar.value?.contains(from.on) : !o.pull || Math.abs(dy) < PULL) return
      axis.value = side ? 'x' : 'y'
      now = -1
      if (e.currentTarget instanceof HTMLElement && typeof e.currentTarget.setPointerCapture === 'function') { try { e.currentTarget.setPointerCapture(e.pointerId) } catch { /* 指がもう離れている */ } }
    }
    if (axis.value === 'x') under(e.clientX)
    else if (o.pull) lift.value = Math.max(0, Math.min(1, (o.pull.big() ? 1 : 0) - (dy - Math.sign(dy) * PULL) / Math.max(1, o.pull.range())))
  }
  function finish(e: PointerEvent) {
    if (!from || e.pointerId !== from.id) return
    const speed = (e.clientY - from.y) / Math.max(1, performance.now() - from.t)
    const far = Math.max(Math.abs(e.clientX - from.x), Math.abs(e.clientY - from.y)), was = axis.value, on = from.on
    axis.value = ''
    from = null
    // 途中で取り上げられた指（着信など）は、元の大きさへ戻す
    if (e.type !== 'pointercancel') {
      const big = o.pull?.big(), next = was !== 'y' ? big : Math.abs(speed) > FLICK ? speed < 0 : lift.value > .5
      if (next !== undefined && next !== big) o.pull?.setBig(next)
      else if (was !== 'x' && far < NEAR) on?.click()
      ended = performance.now()
    }
  }
  const justEnded = () => performance.now() - ended < AFTER
  /** 押して画面が替わったあと、同じ指の click が新しい画面のボタンに当たらないように止める */
  function touchend(e: TouchEvent) { if (justEnded() && e.cancelable) e.preventDefault() }
  /** 自分で出した click（isTrusted が false）と、キーボードの click（detail が 0）は通す */
  function click(e: MouseEvent) {
    if (e.isTrusted && e.detail > 0 && justEnded()) { e.stopPropagation(); e.preventDefault() }
  }
  return { axis, lift, on: { pointerdown, pointermove, pointerup: finish, pointercancel: finish, touchend }, click }
}
