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

/** 状態と、使う他の composable */
function _rowSwipeActionsSetup({ enabled = () => true, onLeft, onRight, colorLeft = [37, 99, 235], colorRight = [234, 88, 12] }: RowSwipeOptions = {}) {
  // 動くたびに変わる値（画面には出さない）。関数どうしで同じものを読み書きする
  const lv: { _sx: number, _sy: number, _suppressClick: boolean, _w: number, _dx: number, _dir: 'h' | 'v' | null, _el: HTMLElement | null } = {
    _sx: 0, _sy: 0, _suppressClick: false, _w: 0, _dx: 0, _dir: null, _el: null,
  }
  // 指が動くたびに変わる量（位置・帯の幅・色）は Vue の状態に置かず、行の CSS 変数へ直に書く。
  // 状態にすると動くたびに表全体を描き直して、品目が多いとカクつく（User 2026-12-07）。
  // 状態に置くのは、まれにしか変わるもの（どの行か・どちら側か・帯を出すか・決まる位置を越えたか）だけ
  const swipeItem: Ref<string | null> = ref(null)
  const swipeDragging = ref(false)
  const swipeSide: Ref<SwipeSide | null> = ref(null)
  const swipeShown    = ref(false)   // 帯を出す（REVEAL_AT を越えた）
  const swipeReady    = ref(false)   // 離すと決まる
  const _commitAt = (): number => Math.max(COMMIT_MIN, Math.round(lv._w * COMMIT_RATIO))
  return {
    enabled, onLeft, onRight, colorLeft, colorRight, swipeItem, swipeDragging, swipeSide, swipeShown, swipeReady, _commitAt, lv,
  }
}
type RowSwipeActionsAx = ReturnType<typeof _rowSwipeActionsSetup>

function _color(ax: RowSwipeActionsAx, dx: number): string {
  const p = Math.min(1, Math.max(0, (Math.abs(dx) - REVEAL_AT) / Math.max(1, ax._commitAt() - REVEAL_AT)))
  const to = dx > 0 ? ax.colorRight : ax.colorLeft
  const mix = (i: 0 | 1 | 2): number => Math.round(GRAY[i] + (to[i] - GRAY[i]) * p)
  const r = mix(0), g = mix(1), b = mix(2)
  return `rgb(${r}, ${g}, ${b})`
}

function _paint(ax: RowSwipeActionsAx, dx: number): void {
  ax.lv._dx = dx
  const side: SwipeSide | null = dx > 0 ? 'right' : dx < 0 ? 'left' : null
  if (ax.swipeSide.value !== side) ax.swipeSide.value = side
  const shown = Math.abs(dx) >= REVEAL_AT
  if (ax.swipeShown.value !== shown) ax.swipeShown.value = shown
  const ready = Math.abs(dx) >= ax._commitAt()
  if (ax.swipeReady.value !== ready) ax.swipeReady.value = ready
  const st = ax.lv._el?.style
  if (!st) return
  st.setProperty('--sdx', `${dx}px`)
  st.setProperty('--sw', `${Math.abs(dx)}px`)
  st.setProperty('--sc', _color(ax, dx))
}

function _clearEl(ax: RowSwipeActionsAx): void {
  const st = ax.lv._el?.style
  if (st) { st.removeProperty('--sdx'); st.removeProperty('--sw'); st.removeProperty('--sc') }
  ax.lv._el = null
}

function resetSwipe(ax: RowSwipeActionsAx): void {
  _clearEl(ax); ax.lv._dx = 0
  ax.swipeItem.value = null; ax.swipeDragging.value = false; ax.swipeSide.value = null; ax.swipeShown.value = false; ax.swipeReady.value = false
}

function consumeClick(ax: RowSwipeActionsAx): boolean { if (!ax.lv._suppressClick) return false; ax.lv._suppressClick = false; return true }

function onRowTouchStart(ax: RowSwipeActionsAx, e: TouchEvent, item: string): void {
  if (!ax.enabled()) return
  ax.lv._suppressClick = false
  const t = e.changedTouches[0]
  if (!t) return
  ax.lv._sx = t.clientX; ax.lv._sy = t.clientY; ax.lv._dir = null
  ax.lv._el = e.currentTarget instanceof HTMLElement ? e.currentTarget : null
  ax.lv._w = ax.lv._el?.getBoundingClientRect?.().width || 0
  ax.swipeItem.value = item
  _paint(ax, 0)
  ax.swipeDragging.value = true
}

function onRowTouchMove(ax: RowSwipeActionsAx, e: TouchEvent): void {
  if (!ax.swipeDragging.value) return
  const t = e.changedTouches[0]
  if (!t) return
  const dx = t.clientX - ax.lv._sx, dy = t.clientY - ax.lv._sy
  if (ax.lv._dir === null) {
    if (Math.abs(dx) < 6 && Math.abs(dy) < 6) return
    ax.lv._dir = Math.abs(dx) > Math.abs(dy) ? 'h' : 'v'
  }
  if (ax.lv._dir !== 'h') return
  e.stopPropagation?.()
  const max = Math.max(ax._commitAt() * 1.6, 140)
  _paint(ax, Math.abs(dx) > max ? Math.sign(dx) * (max + (Math.abs(dx) - max) * 0.3) : dx)
}

function onRowTouchEnd(ax: RowSwipeActionsAx, e?: Event): void {
  if (!ax.swipeDragging.value) return
  ax.swipeDragging.value = false
  if (ax.lv._dir !== 'h') { resetSwipe(ax); return }
  e?.stopPropagation?.()
  ax.lv._suppressClick = true
  setTimeout(() => { ax.lv._suppressClick = false }, 350)   // 払った直後の click だけ捨てる（次のタップまで持ち越さない）
  const it = ax.swipeItem.value, side = ax.swipeSide.value, ready = ax.swipeReady.value
  resetSwipe(ax)
  if (!it || !ready) return
  if (side === 'left') ax.onLeft?.(it)
  else if (side === 'right') ax.onRight?.(it)
}

// ジェスチャがシステムに取られたら何も決めずに戻す
function onRowTouchCancel(ax: RowSwipeActionsAx): void { if (ax.swipeDragging.value) { ax.lv._dir = null; resetSwipe(ax) } }

export function useRowSwipeActions(...args: Parameters<typeof _rowSwipeActionsSetup>) {
  const ax = _rowSwipeActionsSetup(...args)
  const bind = <A extends unknown[], R>(f: (ax: RowSwipeActionsAx, ...a: A) => R) => (...a: A): R => f(ax, ...a)
  return {
    swipeItem: ax.swipeItem, swipeDragging: ax.swipeDragging, swipeSide: ax.swipeSide, swipeShown: ax.swipeShown, swipeReady: ax.swipeReady,
    swipeDx: (): number => ax.lv._dx, onRowTouchStart: bind(onRowTouchStart), onRowTouchMove: bind(onRowTouchMove),
    onRowTouchEnd: bind(onRowTouchEnd), onRowTouchCancel: bind(onRowTouchCancel), resetSwipe: bind(resetSwipe),
    consumeClick: bind(consumeClick),
  }
}
