import { ref, type Ref } from 'vue'

/**
 * 棚卸の行を左右に払って、その場で決める操作（D-067・User 2026-12-05）。
 * 数えている最中は機能の切り替えが無いので、横の動きを速さのために使う:
 *   右へ払う … あとで数える（付いていれば外す）
 *   左へ払う … 0 を入れる
 *
 * 1段で決まる。払った量が「決まる位置」を越えて離したときだけ動き、手前で離せば元へ戻る。
 * 越えたかどうかは、出てくる帯の色（灰 → その操作の色）と文字（「離すと…」）で離す前に読める。
 * 縦のスクロールは妨げない（最初の数pxで縦横を決める）。
 *
 */
export const REVEAL_AT = 24   // これ以上動いたら帯を出す
const COMMIT_MIN   = 90       // 決まる最小の移動量(px)
const COMMIT_RATIO = 0.3      // 行幅に対する割合（広い画面ほど少し深く）
type RGB = readonly [number, number, number]
const GRAY: RGB = [148, 163, 168]
export type SwipeSide = 'left' | 'right'

export interface RowSwipeOptions {
  /** 受け付けるか（読み取り専用・発注・完了後は false） */
  enabled?: () => boolean
  /** 左へ払って決まったとき（品目名） */
  onLeft?: (item: string) => void
  /** 右へ払って決まったとき（品目名） */
  onRight?: (item: string) => void
  colorLeft?: RGB
  colorRight?: RGB
}

export function useRowSwipeActions({ enabled = () => true, onLeft, onRight, colorLeft = [37, 99, 235], colorRight = [234, 88, 12] }: RowSwipeOptions = {}) {
  // 指が動くたびに変わる量（位置・帯の幅・色）は Vue の状態に置かず、行の CSS 変数へ直に書く。
  // 状態にすると動くたびに表全体を描き直して、品目が多いとカクつく（User 2026-12-07）。
  // 状態に置くのは、まれにしか変わるもの（どの行か・どちら側か・帯を出すか・決まる位置を越えたか）だけ
  const swipeItem: Ref<string | null> = ref(null)
  const swipeDragging = ref(false)
  const swipeSide: Ref<SwipeSide | null> = ref(null)
  const swipeShown    = ref(false)   // 帯を出す（REVEAL_AT を越えた）
  const swipeReady    = ref(false)   // 離すと決まる
  let _sx = 0, _sy = 0, _suppressClick = false, _w = 0, _dx = 0
  let _dir: 'h' | 'v' | null = null
  let _el: HTMLElement | null = null

  const _commitAt = (): number => Math.max(COMMIT_MIN, Math.round(_w * COMMIT_RATIO))
  function _color(dx: number): string {
    const p = Math.min(1, Math.max(0, (Math.abs(dx) - REVEAL_AT) / Math.max(1, _commitAt() - REVEAL_AT)))
    const to = dx > 0 ? colorRight : colorLeft
    const mix = (i: 0 | 1 | 2): number => Math.round(GRAY[i] + (to[i] - GRAY[i]) * p)
    const r = mix(0), g = mix(1), b = mix(2)
    return `rgb(${r}, ${g}, ${b})`
  }
  function _paint(dx: number): void {
    _dx = dx
    const side: SwipeSide | null = dx > 0 ? 'right' : dx < 0 ? 'left' : null
    if (swipeSide.value !== side) swipeSide.value = side
    const shown = Math.abs(dx) >= REVEAL_AT
    if (swipeShown.value !== shown) swipeShown.value = shown
    const ready = Math.abs(dx) >= _commitAt()
    if (swipeReady.value !== ready) swipeReady.value = ready
    const st = _el?.style
    if (!st) return
    st.setProperty('--sdx', `${dx}px`)
    st.setProperty('--sw', `${Math.abs(dx)}px`)
    st.setProperty('--sc', _color(dx))
  }
  function _clearEl(): void {
    const st = _el?.style
    if (st) { st.removeProperty('--sdx'); st.removeProperty('--sw'); st.removeProperty('--sc') }
    _el = null
  }

  function resetSwipe(): void {
    _clearEl(); _dx = 0
    swipeItem.value = null; swipeDragging.value = false; swipeSide.value = null; swipeShown.value = false; swipeReady.value = false
  }
  function consumeClick(): boolean { if (!_suppressClick) return false; _suppressClick = false; return true }

  function onRowTouchStart(e: TouchEvent, item: string): void {
    if (!enabled()) return
    _suppressClick = false
    const t = e.changedTouches[0]
    if (!t) return
    _sx = t.clientX; _sy = t.clientY; _dir = null
    _el = e.currentTarget instanceof HTMLElement ? e.currentTarget : null
    _w = _el?.getBoundingClientRect?.().width || 0
    swipeItem.value = item
    _paint(0)
    swipeDragging.value = true
  }
  function onRowTouchMove(e: TouchEvent): void {
    if (!swipeDragging.value) return
    const t = e.changedTouches[0]
    if (!t) return
    const dx = t.clientX - _sx, dy = t.clientY - _sy
    if (_dir === null) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return
      _dir = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v'
    }
    if (_dir !== 'h') return
    e.stopPropagation?.()
    const max = Math.max(_commitAt() * 1.6, 140)
    _paint(Math.abs(dx) > max ? Math.sign(dx) * (max + (Math.abs(dx) - max) * 0.3) : dx)
  }
  function onRowTouchEnd(e?: Event): void {
    if (!swipeDragging.value) return
    swipeDragging.value = false
    if (_dir !== 'h') { resetSwipe(); return }
    e?.stopPropagation?.()
    _suppressClick = true
    setTimeout(() => { _suppressClick = false }, 350)   // 払った直後の click だけ捨てる（次のタップまで持ち越さない）
    const it = swipeItem.value, side = swipeSide.value, ready = swipeReady.value
    resetSwipe()
    if (!it || !ready) return
    if (side === 'left') onLeft?.(it)
    else if (side === 'right') onRight?.(it)
  }
  // ジェスチャがシステムに取られたら何も決めずに戻す
  function onRowTouchCancel(): void { if (swipeDragging.value) { _dir = null; resetSwipe() } }

  return {
    swipeItem, swipeDragging, swipeSide, swipeShown, swipeReady,
    swipeDx: (): number => _dx,
    onRowTouchStart, onRowTouchMove, onRowTouchEnd, onRowTouchCancel,
    resetSwipe, consumeClick,
  }
}
