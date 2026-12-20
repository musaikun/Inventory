// ホームの2画面（本日の状況 / メニュー）。横に1画面ずつ止まる（D-066・2026-12-05。以前は上下 2026-11-28）。HomeTop から分けた
// 止まった画面を覚えて、次に開いたときもそこから。払っている途中の位置はタブの線が指についてくるのに使う
import { ref, onMounted, onUnmounted, type Ref } from 'vue'
import { STORAGE_KEYS } from '../utils/storageKeys.js'

function _savedPage(): number { try { return localStorage.getItem(STORAGE_KEYS.homePage) === '1' ? 1 : 0 } catch (_) { return 0 } }

export function useHomePages(bodyEl: Ref<HTMLElement | null>) {
  const page = ref(0)
  function goPage(i: number, smooth = true) {
    const el = bodyEl.value
    if (!el) return
    const still = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
    if (typeof el.scrollTo === 'function') el.scrollTo({ left: i * el.clientWidth, behavior: smooth && !still ? 'smooth' : 'auto' })
    else el.scrollLeft = i * el.clientWidth
  }
  // 払っている途中の位置（タブの線が指についてくる）。止まったら null
  const pageProgress = ref<number | null>(null)
  let _ppT: ReturnType<typeof setTimeout> | undefined
  function _onPage() {
    const el = bodyEl.value
    if (!el || !el.clientWidth) return
    pageProgress.value = el.scrollLeft / el.clientWidth
    clearTimeout(_ppT); _ppT = setTimeout(() => { pageProgress.value = null }, 90)
    const i = Math.round(el.scrollLeft / el.clientWidth) ? 1 : 0
    if (i !== page.value) { page.value = i; try { localStorage.setItem(STORAGE_KEYS.homePage, String(i)) } catch (_) { /* 覚えられなくても動く */ } }
  }
  let _ro: ResizeObserver | null = null
  onMounted(() => {
    const el = bodyEl.value
    if (!el) return
    if (typeof ResizeObserver === 'function') { _ro = new ResizeObserver(() => { goPage(page.value, false) }); _ro.observe(el) }
    el.addEventListener('scroll', _onPage, { passive: true })
    const p = _savedPage()
    if (p) { page.value = p; requestAnimationFrame?.(() => goPage(p, false)) }
  })
  onUnmounted(() => { _ro?.disconnect(); clearTimeout(_ppT); bodyEl.value?.removeEventListener('scroll', _onPage) })
  return { page, pageProgress, goPage }
}
