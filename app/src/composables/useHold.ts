// 行の長押し（450ミリ秒）。動いたらスクロールに譲る。長押しのあとに届く click は止める。右クリック・メニューキーでも同じ
const HOLD_MS = 450, SLOP = 8

export function useHold(onHold: () => void, enabled: () => boolean) {
  let timer: ReturnType<typeof setTimeout> | undefined, x = 0, y = 0, fired = false
  const cancel = () => clearTimeout(timer)
  const fire = () => { cancel(); if (fired) return; fired = true; onHold() }
  return {
    pointerdown(e: PointerEvent) {
      cancel(); fired = false
      if (!enabled() || !e.isPrimary || e.button !== 0 || (e.target instanceof Element && e.target.closest('.ht-ck'))) return
      x = e.clientX; y = e.clientY
      timer = setTimeout(fire, HOLD_MS)
    },
    pointermove(e: PointerEvent) { if (Math.hypot(e.clientX - x, e.clientY - y) > SLOP) cancel() },
    pointerup() { cancel(); if (fired) setTimeout(() => { fired = false }, 400) },   // 指では click が来ないことがある
    pointercancel: cancel, pointerleave: cancel,
    contextmenu(e: Event) { if (!enabled()) return; e.preventDefault(); fire() },
    clickCapture(e: Event) { if (fired) { fired = false; e.preventDefault(); e.stopPropagation() } },
  }
}
