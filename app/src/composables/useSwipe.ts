export interface HorizontalSwipeOptions {
  /** 左へ払った（次へ） */
  onLeft?: () => void
  /** 右へ払った（前へ） */
  onRight?: () => void
  /** 確定とみなす横の距離（px） */
  threshold?: number
  /** 指に追従させる（dx。終わり・取り消しでは 0） */
  onDrag?: (dx: number) => void
}

export interface VerticalSwipeOptions {
  /** 上へ払った（次へ） */
  onUp?: () => void
  /** 下へ払った（前へ） */
  onDown?: () => void
  /** 確定とみなす縦の距離（px） */
  threshold?: number
  /** 指に追従させる（dy。終わり・取り消しでは 0） */
  onDrag?: (dy: number) => void
}

export function useHorizontalSwipe({ onLeft, onRight, threshold = 55, onDrag }: HorizontalSwipeOptions = {}) {
  let startX = 0
  let startY = 0
  let tracking = false
  let dragging = false

  function onTouchStart(e: TouchEvent) {
    const t = e.changedTouches[0]
    if (!t) return  // 触った位置の無いタッチは何もしない
    startX = t.clientX
    startY = t.clientY
    tracking = true
    dragging = false
  }

  function onTouchMove(e: TouchEvent) {
    if (!tracking) return
    const t = e.changedTouches[0]
    if (!t) return
    const dx = t.clientX - startX
    const dy = t.clientY - startY
    if (!dragging) {
      if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return
      if (Math.abs(dy) > Math.abs(dx)) return  // vertical: don't track
      dragging = true
    }
    onDrag?.(dx)
  }

  /**
   * ジェスチャがシステムに取られたとき（iOS の画面端スワイプ、通知・着信、
   * ブラウザが横スワイプを戻る操作として拾ったとき）。touchend は来ない。
   *
   * 受けずにいると tracking が立ったまま、onDrag で動かした分がその位置で固定される
   * （タブが半分ずれたまま止まる）。取り消しなので **左右の確定は呼ばず**、引きかけを戻す。
   */
  function onTouchCancel() {
    if (!tracking) return
    tracking = false
    dragging = false
    onDrag?.(0)
  }

  function onTouchEnd(e: TouchEvent) {
    if (!tracking) return
    tracking = false
    dragging = false
    onDrag?.(0)
    const t = e.changedTouches[0]
    if (!t) return
    const dx = t.clientX - startX
    const dy = t.clientY - startY
    if (Math.abs(dx) < threshold) return
    if (Math.abs(dx) < Math.abs(dy) * 1.5) return
    if (dx < 0) onLeft?.()
    else        onRight?.()
  }

  return { onTouchStart, onTouchMove, onTouchEnd, onTouchCancel }
}

/**
 * 縦のスワイプ（カレンダーの月送り・User決定 2026-10-04・2026-11-28）。左右には使わないので、
 * 縦の動きだけを拾い、横の動きには何もしない（親へそのまま伝わる）。
 * 上へ払う = onUp（次へ）、下へ払う = onDown（前へ）。onDrag(dy) で指に追従させる。
 */
export function useVerticalSwipe({ onUp, onDown, threshold = 50, onDrag }: VerticalSwipeOptions = {}) {
  let startX = 0
  let startY = 0
  let tracking = false
  let dragging = false

  function onTouchStart(e: TouchEvent) {
    const t = e.changedTouches[0]
    if (!t) return  // 触った位置の無いタッチは何もしない
    startX = t.clientX
    startY = t.clientY
    tracking = true
    dragging = false
  }
  function onTouchMove(e: TouchEvent) {
    if (!tracking) return
    const t = e.changedTouches[0]
    if (!t) return
    const dx = t.clientX - startX
    const dy = t.clientY - startY
    if (!dragging) {
      if (Math.abs(dx) < 4 && Math.abs(dy) < 4) return
      if (Math.abs(dx) > Math.abs(dy)) { tracking = false; return }   // 横は戻る操作に任せる
      dragging = true
    }
    onDrag?.(dy)
  }
  function onTouchCancel() {
    if (!tracking) return
    tracking = false
    dragging = false
    onDrag?.(0)
  }
  function onTouchEnd(e: TouchEvent) {
    if (!tracking) return
    tracking = false
    const wasDragging = dragging
    dragging = false
    onDrag?.(0)
    if (!wasDragging) return
    const t = e.changedTouches[0]
    if (!t) return
    const dx = t.clientX - startX
    const dy = t.clientY - startY
    if (Math.abs(dy) < threshold) return
    if (Math.abs(dy) < Math.abs(dx) * 1.5) return
    if (dy < 0) onUp?.()
    else        onDown?.()
  }
  return { onTouchStart, onTouchMove, onTouchEnd, onTouchCancel }
}
