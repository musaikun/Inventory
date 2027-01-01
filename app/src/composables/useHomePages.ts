// ホームの2画面（本日の状況 / メニュー）。横に1画面ずつ止まる（D-066・2026-12-05。以前は上下 2026-11-28）。HomeTop から分けた
// アプリを開いたときはいつもホームから（User 2027-01-01）。棚卸などから戻ったときは、いた方のまま
import { onMounted, onUnmounted, type Ref } from 'vue'
import { homePage as page } from './nav.js'

export function useHomePages(bodyEl: Ref<HTMLElement | null>) {
  function goPage(i: number, smooth = true) {
    const el = bodyEl.value
    if (!el) return
    const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    if (typeof el.scrollTo === 'function') el.scrollTo({ left: i * el.clientWidth, behavior: smooth && !still ? 'smooth' : 'auto' })
    else el.scrollLeft = i * el.clientWidth
  }
  function _onPage() {
    const el = bodyEl.value
    if (!el || !el.clientWidth) return
    page.value = Math.round(el.scrollLeft / el.clientWidth) ? 1 : 0
  }
  let _ro: ResizeObserver | null = null
  onMounted(() => {
    const el = bodyEl.value
    if (!el) return
    if (typeof ResizeObserver === 'function') { _ro = new ResizeObserver(() => { goPage(page.value, false) }); _ro.observe(el) }
    el.addEventListener('scroll', _onPage, { passive: true })
    if (page.value) requestAnimationFrame?.(() => goPage(page.value, false))
  })
  onUnmounted(() => { _ro?.disconnect(); bodyEl.value?.removeEventListener('scroll', _onPage) })
  return { page, goPage }
}
