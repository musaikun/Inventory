// 分類先ホイールの指の点を読む（状態を持たない。useGroupWheel から分けた）
/** 押したカードの枠の番号（カードの外なら null） */
export function slotFromTarget(targetEl: EventTarget | null): number | null {
  const card = targetEl instanceof Element ? targetEl.closest('[data-slot]') : null
  const slot = Number(card?.getAttribute('data-slot'))
  return Number.isFinite(slot) ? slot : null
}

/** 出来事の時刻（無ければ今） */
export function wheelEventTime(e: { timeStamp?: number } | null | undefined): number {
  const t = Number(e?.timeStamp)
  return Number.isFinite(t) && t >= 0 ? t : performance.now()
}

/** まとめて届いた pointermove の点（未対応なら1点。最後の点が抜けていれば足す） */
export function wheelMovePoints(e: PointerEvent): PointerEvent[] {
  let points: PointerEvent[] = []
  try { points = e.getCoalescedEvents?.() ?? [] } catch { /* 未対応WebView */ }
  if (!points.length) return [e]
  const last = points[points.length - 1]
  if (!last) return [e]
  return last.clientY === e.clientY && wheelEventTime(last) === wheelEventTime(e)
    ? points
    : [...points, e]
}
