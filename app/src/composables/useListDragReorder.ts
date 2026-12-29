/**
 * 一覧のカードを長押しして掴み、上下へ運んで並べ替える操作。
 *
 * 分類先（グループ）の並べ替えと、分類先の中の品目の並べ替えで**同じ操作**にするため、
 * ここに1つだけ持つ。片方だけ手を入れて操作感がずれるのを防ぐ（`useRowHideSwipe` と同じ理由）。
 *
 * ## 掴み方
 * 掴むのは「並べ替えたいカードそのもの」を長押ししたとき。つまみだけを掴ませると
 * 狙いが 44px の細い柱になり、一覧をなぞる指が当たって意図しない入れ替えが起きる。
 * カード全体なら狙いを外さないが、その代わり触れた瞬間に掴んではいけないので長押しにする。
 *
 * ## スクロールとの関係
 * 一覧にも行にも `touch-action` を置かない＝待っている間はブラウザが普通にスクロールする
 * （指が流れればブラウザが `pointercancel` を投げ、こちらは待つのをやめる）。
 * **掴み切った後だけ** `touchmove` を `preventDefault` してこちらが引き取る。長押しの間は
 * 指が止まっていてスクロールがまだ始まっていないため、この時点の `preventDefault` が間に合う。
 *
 * ## 保存の時機
 * DOM の並びを先に完成させ、保存は指を離した時に1回だけ行う。ドラッグ中に Vue の
 * keyed patch を走らせると、周囲の FLIP animation と競合して片方向が飛ぶ。
 */
import type { Ref } from 'vue'

export const HOLD_MS = 220
// 指の震えで持ち損なわないよう、判定はやや緩くする（8pxだと押し続けているつもりでも外れる）
export const HOLD_SLOP = 14

const FLIP_MS = 620
const FLIP_EASE = 'cubic-bezier(.4, 0, .2, 1)'
const FLIP_MS_REDUCED = 180                 // 「視差効果を減らす」でも 0 にはしない。
const FLIP_EASE_REDUCED = 'linear'          // どの行がどこへ動いたかは飾りではなく情報のため
const DROP_MS = 280
const DROP_EASE = 'cubic-bezier(.22, .8, .28, 1)'
// 20件近くあると、下の行を上まで運ぶのに一覧のスクロールが要る。
const EDGE = 64, EDGE_SPEED = 10

const SEP = String.fromCharCode(1)   // 並びの比較用。品目名に現れない区切り
const pointerMatches = (e: { pointerId?: number | null }, id: number | null): boolean => id == null || e.pointerId == null || e.pointerId === id
// 行は HTML の要素だけ（dataset と style を読む）
const _rows = (parent: Element | null | undefined): HTMLElement[] => [...(parent?.children ?? [])].filter((r): r is HTMLElement => r instanceof HTMLElement)
const _rowOf = (target: EventTarget | null, selector: string): HTMLElement | null => {
  const r = target instanceof Element ? target.closest(selector) : null
  return r instanceof HTMLElement ? r : null
}

export interface ListDragReorderOptions {
  listEl: Ref<HTMLElement | null>
  rowSelector: string
  ignoreSelector?: string
  keyAttr?: string
  currentOrder: () => readonly string[]
  commitOrder: (ids: string[]) => void
  focusAfterKeyboard?: ((rowEl: HTMLElement) => void) | undefined
}

/**
 * opts:
 *   listEl 行の親（スクロールする要素）／rowSelector 行に付けている class セレクタ／ignoreSelector この中を押したときは掴まない（行の上のボタン類）／
 *   keyAttr 行のキーを持つ dataset のキー名（既定 'key' = data-key）／currentOrder 現在の並び（保存済みの値）／commitOrder 指を離したときに1回だけ呼ぶ／
 *   focusAfterKeyboard 上下キーで動かした後の焦点
 */
/** 状態と、使う他の composable */
function _listDragReorderSetup({
  listEl, rowSelector, ignoreSelector = '', keyAttr = 'key',
  currentOrder, commitOrder, focusAfterKeyboard,
}: ListDragReorderOptions) {
  // 動くたびに変わる値（画面には出さない）。関数どうしで同じものを読み書きする
  const lv: { _dragRow: HTMLElement | null, _dragCaptureEl: HTMLElement | null, _dragPointerId: number | null, _dragY0: number, _dragOrder: string[] | null, _holdTimer: ReturnType<typeof setTimeout> | undefined, _holdRow: HTMLElement | null, _holdPointerId: number | null, _holdX: number, _holdY: number, _holdLastY: number, _edgeRaf: number, _edgeDir: number } = {
    _dragRow: null, _dragCaptureEl: null, _dragPointerId: null, _dragY0: 0, _dragOrder: null, _holdTimer: undefined, _holdRow: null, _holdPointerId: null, _holdX: 0, _holdY: 0, _holdLastY: 0, _edgeRaf: 0, _edgeDir: 0,
  }
  const reduceMotion = typeof matchMedia === 'function'
    && matchMedia('(prefers-reduced-motion: reduce)').matches

  const _rowShift = new WeakMap<HTMLElement, Animation>()
  const _shiftAnimations = new Set<Animation>()

  const rowKey = (row: HTMLElement | null | undefined): string | undefined => row?.dataset?.[keyAttr]
  const domOrder = (): string[] => _rows(listEl.value).map(rowKey).filter((k): k is string => k != null)
  return {
    listEl, rowSelector, ignoreSelector, keyAttr, currentOrder, commitOrder, focusAfterKeyboard, reduceMotion, _rowShift, _shiftAnimations,
    rowKey, domOrder, lv,
  }
}
type ListDragReorderAx = ReturnType<typeof _listDragReorderSetup>

// ── 掴むまで ──────────────────────────────────────────────
function _stopHoldTimer(ax: ListDragReorderAx): void {
  clearTimeout(ax.lv._holdTimer)
  ax.lv._holdTimer = undefined
  ax.lv._holdRow?.classList.remove('holding')
  ax.lv._holdRow = null
}

function _clearHold(ax: ListDragReorderAx): void {
  _stopHoldTimer(ax)
  ax.lv._holdPointerId = null
}

// 持ち切ったところで掴む。開始位置はここでの指の位置にする（押した場所を基準にすると、
// 持っている間のわずかなぶれの分だけ行が最初に跳ねる）。
function _armDrag(ax: ListDragReorderAx, y: number): void {
  const row = ax.lv._holdRow
  row?.classList.remove('holding')
  _clearHold(ax)
  if (!row || ax.lv._dragRow) return
  // 直前のswapでこの行自身がまだ移動中なら、WAAPIのtransformが指追従の
  // inline transformより優先される前に、その補間を終点へ戻す。
  cancelRowShift(ax, row)
  ax.lv._dragRow = row
  // 動かす行やその子へcaptureを置くと、DOM順を入れ替えた瞬間にスマホが
  // lostpointercaptureを発火し、1段目でドラッグが終わる。移動しない一覧側で捕捉する。
  ax.lv._dragCaptureEl = ax.listEl.value
  ax.lv._dragY0 = y
  ax.lv._dragOrder = [...ax.currentOrder()]
  row.classList.add('drag')
  ax.listEl.value?.classList.add('dragging')
  if (ax.lv._dragPointerId != null) ax.lv._dragCaptureEl?.setPointerCapture?.(ax.lv._dragPointerId)
  navigator.vibrate?.(10)
}

function onDown(ax: ListDragReorderAx, e: PointerEvent): void {
  if (ax.lv._dragRow || ax.lv._holdTimer || e.isPrimary === false) return
  if (ax.ignoreSelector && e.target instanceof Element && e.target.closest(ax.ignoreSelector)) return
  const row = _rowOf(e.target, ax.rowSelector)
  if (!row || !ax.listEl.value?.contains(row)) return
  ax.lv._holdRow = row
  ax.lv._holdPointerId = e.pointerId ?? null
  ax.lv._dragPointerId = ax.lv._holdPointerId
  ax.lv._holdX = e.clientX; ax.lv._holdY = e.clientY; ax.lv._holdLastY = e.clientY
  row.classList.add('holding')
  ax.lv._holdTimer = setTimeout(() => _armDrag(ax, ax.lv._holdLastY), HOLD_MS)
}

function onMove(ax: ListDragReorderAx, e: PointerEvent): void {
  // まだ掴んでいない指。動いたら掴む意図ではなかったとみて降り、スクロールはブラウザに任せる
  if (!ax.lv._dragRow && ax.lv._holdPointerId != null && pointerMatches(e, ax.lv._holdPointerId)) {
    if (ax.lv._holdTimer
        && (Math.abs(e.clientX - ax.lv._holdX) > HOLD_SLOP || Math.abs(e.clientY - ax.lv._holdY) > HOLD_SLOP)) {
      _clearHold(ax)
      ax.lv._dragPointerId = null
    }
    ax.lv._holdLastY = e.clientY
    return
  }
  const dragRow = ax.lv._dragRow
  if (!dragRow || !pointerMatches(e, ax.lv._dragPointerId)) return
  if (e.cancelable) e.preventDefault()
  dragRow.style.transition = 'none'
  dragRow.style.transform = `translateY(${e.clientY - ax.lv._dragY0}px)`
  edgeScroll(ax, e.clientY)
  // 掴んだ行は指に追従しているので、指の位置でいちばん上に居るのは常に自分自身。
  // 重なり全部から自分以外の最初の行を選ばないと、入れ替え先が永久に見つからない。
  const over = document.elementsFromPoint(e.clientX, e.clientY)
    .map(el => _rowOf(el, ax.rowSelector))
    .find(r => r && r !== dragRow)
  if (!over) return
  const rows = _rows(ax.listEl.value)
  const from = rows.indexOf(dragRow), to = rows.indexOf(over)
  if (from < 0 || to < 0) return
  // 触れた時点では入れ替えない。中点を越えてから動かす（触れただけで避けると
  // 「避けすぎ」に見えるうえ、境界で行ったり来たりしてぶれる）。
  const box = over.getBoundingClientRect()
  const mid = box.top + box.height / 2
  if (to > from ? e.clientY < mid : e.clientY > mid) return

  flipRows(ax, () => {
    ax.listEl.value?.insertBefore(dragRow, from < to ? over.nextSibling : over)
  })
  ax.lv._dragOrder = ax.domOrder()
  ax.lv._dragY0 = e.clientY                      // 入れ替えた行は指の位置へ移っている
  dragRow.style.transform = ''
  navigator.vibrate?.(6)
}

function onUp(ax: ListDragReorderAx, e?: PointerEvent): void {
  if (ax.lv._holdPointerId != null && (!e || pointerMatches(e, ax.lv._holdPointerId))) {
    // 持ち切る前に離した＝掴む意図ではなかった。何も起こさない
    _clearHold(ax)
    if (!ax.lv._dragRow) ax.lv._dragPointerId = null
  }
  if (!ax.lv._dragRow || (e && !pointerMatches(e, ax.lv._dragPointerId))) return
  const row = ax.lv._dragRow
  const captureEl = ax.lv._dragCaptureEl
  const pointerId = ax.lv._dragPointerId
  const order = ax.lv._dragOrder
  row.style.transition = `transform ${ax.reduceMotion ? FLIP_MS_REDUCED : DROP_MS}ms ${ax.reduceMotion ? FLIP_EASE_REDUCED : DROP_EASE}`
  row.style.transform = ''
  row.classList.remove('drag')
  ax.listEl.value?.classList.remove('dragging')
  ax.lv._dragRow = null
  ax.lv._dragCaptureEl = null
  ax.lv._dragPointerId = null
  ax.lv._dragOrder = null
  stopEdgeScroll(ax)
  // stateを先に片付ける。release直後のlostpointercaptureが同期発火しても二重確定しない。
  try { if (pointerId != null) captureEl?.releasePointerCapture?.(pointerId) } catch { /* 既に解放済み */ }
  if (order && order.join(SEP) !== ax.currentOrder().join(SEP)) ax.commitOrder(order)
}

// 掴んでいる間だけ既定の動作（一覧のスクロール）を止める
function onTouchMove(ax: ListDragReorderAx, e: TouchEvent): void {
  if (ax.lv._dragRow && e.cancelable) e.preventDefault()
}

function moveByKeyboard(ax: ListDragReorderAx, key: string, delta: number): void {
  if (ax.lv._dragRow || !delta) return
  const rows = _rows(ax.listEl.value)
  const from = rows.findIndex(row => ax.rowKey(row) === key)
  const to = Math.max(0, Math.min(rows.length - 1, from + delta))
  if (from < 0 || to === from) return
  const row = rows[from]
  const over = rows[to]
  if (!row || !over) return
  flipRows(ax, () => {
    ax.listEl.value?.insertBefore(row, from < to ? over.nextSibling : over)
  })
  ax.commitOrder(ax.domOrder())
  ax.focusAfterKeyboard?.(row)
}

function onKeydown(ax: ListDragReorderAx, e: KeyboardEvent, key: string): void {
  if (!['ArrowUp', 'ArrowDown'].includes(e.key)) return
  e.preventDefault()
  e.stopPropagation()
  moveByKeyboard(ax, key, e.key === 'ArrowUp' ? -1 : 1)
}

// ── 入れ替えの見せ方（FLIP）──────────────────────────────
// 並べ替えは「どれがどこへ動いたか」が分からないと結果を確かめられないので、
// 瞬間移動させず、退く行が滑って場所を空ける。掴んでいる行は指の下に居るべきなので動かさない。
function flipRows(ax: ListDragReorderAx, mutate: () => void): void {
  const rows = _rows(ax.listEl.value)
  // 走っているanimation込みの「いま目に見えている位置」を先に取る。DOMを動かした後で
  // 以前のanimationを外し、新しい終点との差を取り直すと、連続swapや反転でも瞬間移動しない。
  const before = new Map(rows.map(r => [r, r.getBoundingClientRect().top]))
  mutate()
  const ms   = ax.reduceMotion ? FLIP_MS_REDUCED : FLIP_MS
  const ease = ax.reduceMotion ? FLIP_EASE_REDUCED : FLIP_EASE
  for (const r of rows) {
    if (r === ax.lv._dragRow) continue
    cancelRowShift(ax, r)
    const d = (before.get(r) ?? 0) - r.getBoundingClientRect().top
    if (!d) continue
    animateRowShift(ax, r, d, ms, ease)
  }
}

function cancelRowShift(ax: ListDragReorderAx, row: HTMLElement): void {
  const animation = ax._rowShift.get(row)
  if (animation) {
    ax._rowShift.delete(row)
    ax._shiftAnimations.delete(animation)
    try { animation.cancel() } catch { /* 既に終了済み */ }
  }
  // Web Animations API が無い環境で使うfallbackのinline styleも終点へ戻す。
  if (row !== ax.lv._dragRow) {
    row.style.transition = ''
    row.style.transform = ''
  }
}

function animateRowShift(ax: ListDragReorderAx, row: HTMLElement, delta: number, ms: number, ease: string): void {
  const frames = [
    { transform: `translateY(${delta}px)` },
    { transform: 'translateY(0)' },
  ]
  if (typeof row.animate === 'function') {
    const animation = row.animate(frames, { duration: ms, easing: ease })
    if (animation) {
      ax._rowShift.set(row, animation)
      ax._shiftAnimations.add(animation)
      const clear = () => {
        if (ax._rowShift.get(row) === animation) ax._rowShift.delete(row)
        ax._shiftAnimations.delete(animation)
      }
      animation.onfinish = clear
      animation.oncancel = clear
    }
    return
  }
  // 古いWebView向けfallback。開始位置を確定してから終点へ補間する。
  row.style.transition = 'none'
  row.style.transform = `translateY(${delta}px)`
  void row.offsetHeight
  row.style.transition = `transform ${ms}ms ${ease}`
  row.style.transform = 'translateY(0)'
}

function edgeScroll(ax: ListDragReorderAx, y: number): void {
  const el = ax.listEl.value
  if (!el) return
  const r = el.getBoundingClientRect()
  ax.lv._edgeDir = y < r.top + EDGE ? -1 : y > r.bottom - EDGE ? 1 : 0
  if (!ax.lv._edgeDir) return stopEdgeScroll(ax)
  if (ax.lv._edgeRaf) return
  const step = (): void => {
    if (!ax.lv._dragRow || !ax.lv._edgeDir) return stopEdgeScroll(ax)
    el.scrollTop += ax.lv._edgeDir * EDGE_SPEED
    ax.lv._edgeRaf = requestAnimationFrame(step)
  }
  ax.lv._edgeRaf = requestAnimationFrame(step)
}

function stopEdgeScroll(ax: ListDragReorderAx): void { cancelAnimationFrame(ax.lv._edgeRaf); ax.lv._edgeRaf = 0; ax.lv._edgeDir = 0 }

/** 画面を閉じるときに必ず呼ぶ。掴んだままの行と走っているanimationを片付ける */
function cleanup(ax: ListDragReorderAx): void {
  _clearHold(ax)
  if (ax.lv._dragRow) onUp(ax)
  stopEdgeScroll(ax)
  for (const animation of ax._shiftAnimations) {
    try { animation.cancel() } catch { /* 既に終了済み */ }
  }
  ax._shiftAnimations.clear()
}

export function useListDragReorder(...args: Parameters<typeof _listDragReorderSetup>) {
  const ax = _listDragReorderSetup(...args)
  const bind = <A extends unknown[], R>(f: (ax: ListDragReorderAx, ...a: A) => R) => (...a: A): R => f(ax, ...a)
  return {
    onDown: bind(onDown), onMove: bind(onMove), onUp: bind(onUp), onTouchMove: bind(onTouchMove), onKeydown: bind(onKeydown),
    moveByKeyboard: bind(moveByKeyboard), cleanup: bind(cleanup),
  }
}
