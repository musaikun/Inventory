// 指を離したあとに降ってくる click を1回だけ食べる（振り分け画面の件数・＋追加から開くシート用）。
// REF-001 で AxisAssignFocus.vue から分けた。
//
// 件数を pointerup で開いた後、同じ指の click が「開いたばかりのシート」の上に降ってくる。
// 背景に当たれば即閉じ、行に当たれば別の品目へ飛ぶ。どちらも「タップでは反応しない」に見える。
// 長押しだと端末が click を出さない（長押しは別ジェスチャ扱い）ので、そちらだけ動いていた。
//
// 食べるのは「その1回」だけ。時間の窓で塞ぐと、窓の間は本当の操作まで死ぬし、
// 端末やアニメーションの速さで当たり外れが出る。指が離れた後に来る click は多くて1回なので、
// 1回だけ食べて即座に戻す。click が来ないまま（長押しなど）のときのために保険の時限も置く。
export const GHOST_CLICK_MS = 500

export function useGhostClick() {
  let swallowNext = false
  let timer: ReturnType<typeof setTimeout> | undefined
  function armGhostSwallow(): void {
    swallowNext = true
    clearTimeout(timer)
    timer = setTimeout(() => { swallowNext = false }, GHOST_CLICK_MS)
  }
  function disarmGhostSwallow(): void {
    swallowNext = false
    clearTimeout(timer)
    timer = undefined
  }
  function swallowGhostClick(e: Event): void {
    if (!swallowNext) return
    disarmGhostSwallow()
    e.stopPropagation()
    e.stopImmediatePropagation?.()
    e.preventDefault()
  }
  return { armGhostSwallow, disarmGhostSwallow, swallowGhostClick, dispose: disarmGhostSwallow }
}
