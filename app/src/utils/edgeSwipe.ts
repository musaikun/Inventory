/**
 * 横に払って切り替える面（scroll-snap の帯）が、画面の端から始まった指を受けないようにする（User報告 2026-12-05）。
 * Android の「戻る」のジェスチャ（画面の端から内へ払う）の初めの動きが帯に入ると、
 * 戻るの代わりに隣の面（業務の一覧 → カレンダー）へ移ってしまう。
 * 端から始まった指の間だけ帯の横スクロールを止める（タップ・縦のスクロールはそのまま）。
 */
export const EDGE_PX = 24
/** 帯（currentTarget）の要素。style を持つものだけ触る */
const bandOf = (e: Event): HTMLElement | null => e.currentTarget instanceof HTMLElement ? e.currentTarget : null

export function edgeTouchStart(e: TouchEvent): void {
  const t = e.touches?.[0] ?? e.changedTouches?.[0]
  const el = bandOf(e)
  if (!t || !el?.style) return
  const w = window.innerWidth || 0
  if (t.clientX <= EDGE_PX || (w && t.clientX >= w - EDGE_PX)) el.style.overflowX = 'hidden'
}
export function edgeTouchEnd(e: Event): void {
  const el = bandOf(e)
  if (el?.style?.overflowX) el.style.overflowX = ''
}
