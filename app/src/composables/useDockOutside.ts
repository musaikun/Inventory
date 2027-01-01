/**
 * ホームの下の大きいボタン（HomeDock）が開いているとき、その外を触ったら閉じる（UX-001・User 2026-12-31）。
 * - 指: 押すか、上下にスライドすると閉じる。左右はメニューへの切り替えなので閉じない。
 *   一覧が流れている間はブラウザが click を出さず、短い一覧は scroll を出さないので、指の動きだけで見る
 * - マウス・キーボード: click で閉じる
 * 外の行や✓は、そのまま効く
 */
const MOVE_PX = 16      // これだけ動いたら、上下か左右かを決める
const HOLD_MS = 400     // これより長く押したら押したことにしない（行の長押しのメニュー → useHold）

export function useDockOutside(o: { active: () => boolean, close: () => void }) {
  const hit = (e: Event) => o.active() && !(e.target instanceof Element && e.target.closest('.dk, .ht-modes'))
  let from: { x: number, y: number, t: number } | null = null
  return {
    touchstart(e: TouchEvent) {
      const t = e.touches[0]
      from = t && e.touches.length === 1 && hit(e) ? { x: t.clientX, y: t.clientY, t: performance.now() } : null   // 2本指は拡大
    },
    touchmove(e: TouchEvent) {
      const t = e.touches[0]
      if (!from || !t) return
      const dx = Math.abs(t.clientX - from.x), dy = Math.abs(t.clientY - from.y)
      if (Math.max(dx, dy) < MOVE_PX) return
      from = null
      if (dy > dx) o.close()
    },
    touchend() {
      if (from && performance.now() - from.t < HOLD_MS) o.close()
      from = null
    },
    click(e: Event) { if (hit(e)) o.close() },
  }
}
