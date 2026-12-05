import { ref, computed } from 'vue'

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
 * @param {object}   opts
 * @param {Function} opts.enabled  受け付けるか（読み取り専用・発注・完了後は false）
 * @param {Function} opts.onLeft   左へ払って決まったとき（品目名）
 * @param {Function} opts.onRight  右へ払って決まったとき（品目名）
 */
export const REVEAL_AT = 24   // これ以上動いたら帯を出す
const COMMIT_MIN   = 90       // 決まる最小の移動量(px)
const COMMIT_RATIO = 0.3      // 行幅に対する割合（広い画面ほど少し深く）
const GRAY = [148, 163, 168]

export function useRowSwipeActions({ enabled = () => true, onLeft, onRight, colorLeft = [37, 99, 235], colorRight = [234, 88, 12] } = {}) {
  const swipeItem     = ref(null)
  const swipeDx       = ref(0)
  const swipeDragging = ref(false)
  const swipeW        = ref(0)
  let _sx = 0, _sy = 0, _dir = null, _suppressClick = false

  const commitAt = computed(() => Math.max(COMMIT_MIN, Math.round(swipeW.value * COMMIT_RATIO)))
  const swipeSide = computed(() => (swipeDx.value > 0 ? 'right' : swipeDx.value < 0 ? 'left' : null))
  const swipeReady = computed(() => Math.abs(swipeDx.value) >= commitAt.value)
  const swipeColor = computed(() => {
    const p = Math.min(1, Math.max(0, (Math.abs(swipeDx.value) - REVEAL_AT) / Math.max(1, commitAt.value - REVEAL_AT)))
    const to = swipeSide.value === 'right' ? colorRight : colorLeft
    const [r, g, b] = GRAY.map((v, i) => Math.round(v + (to[i] - v) * p))
    return `rgb(${r}, ${g}, ${b})`
  })

  function resetSwipe() { swipeItem.value = null; swipeDx.value = 0; swipeDragging.value = false }
  function consumeClick() { if (!_suppressClick) return false; _suppressClick = false; return true }

  function onRowTouchStart(e, item) {
    if (!enabled()) return
    _suppressClick = false
    const t = e.changedTouches[0]
    _sx = t.clientX; _sy = t.clientY; _dir = null
    swipeW.value = e.currentTarget?.getBoundingClientRect?.().width || 0
    swipeItem.value = item
    swipeDx.value = 0
    swipeDragging.value = true
  }
  function onRowTouchMove(e) {
    if (!swipeDragging.value) return
    const t = e.changedTouches[0]
    const dx = t.clientX - _sx, dy = t.clientY - _sy
    if (_dir === null) {
      if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return
      _dir = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v'
    }
    if (_dir !== 'h') return
    e.stopPropagation?.()
    const max = Math.max(commitAt.value * 1.6, 140)
    swipeDx.value = Math.abs(dx) > max ? Math.sign(dx) * (max + (Math.abs(dx) - max) * 0.3) : dx
  }
  function onRowTouchEnd(e) {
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
  function onRowTouchCancel() { if (swipeDragging.value) { _dir = null; resetSwipe() } }

  return {
    swipeItem, swipeDx, swipeDragging, swipeSide, swipeReady, swipeColor,
    onRowTouchStart, onRowTouchMove, onRowTouchEnd, onRowTouchCancel,
    resetSwipe, consumeClick,
  }
}
