// はじめて開いたとき、横に払うともう1枚（メニュー）があることを、動いて見せて教える（User 2027-01-01。タブの帯をやめた代わり）
// 端末ごとに1回だけ。ほかの画面が上に無く、ホームが見えてから動かす。触ったらすぐやめる
import { onMounted, onUnmounted, watch, type Ref } from 'vue'
import { STORAGE_KEYS } from '../utils/storageKeys.js'

const CHECK_MS = 500, MS = 2200, SHIFT = 72      // 見えているか確かめる間隔・動きの長さ・ずらす幅（%）

export function useHomePeek(bodyEl: Ref<HTMLElement | null>, page: Ref<number>) {
  let timer: ReturnType<typeof setInterval> | undefined, seenAt = 0, anims: Animation[] = []
  const stop = () => anims.forEach(a => a.cancel())
  /** もう教えた（自分で払えた人にも出さない） */
  function done() {
    clearInterval(timer)
    try { localStorage.setItem(STORAGE_KEYS.homePeek, '1') } catch { /* 覚えられなければ次も見せる */ }
  }
  /** ホームが一番上に見えているか（起動の画面・シート・確認が重なっていない） */
  function inView(el: HTMLElement) {
    const r = el.getBoundingClientRect()
    return !document.hidden && el.contains(document.elementFromPoint(r.left + r.width / 2, r.top + 40))
  }
  function play(el: HTMLElement) {
    done()
    const calm = matchMedia('(prefers-reduced-motion: reduce)').matches
    const to = `translateX(${page.value ? SHIFT : -SHIFT}%)`, easing = calm ? 'step-end' : 'cubic-bezier(.4,0,.2,1)'
    el.style.scrollSnapType = 'none'      // 動かしている間に、ブラウザが位置を直さないように
    anims = [...el.children].map(c => c.animate([{ transform: 'none', easing }, { transform: to, offset: .32, easing: 'linear' }, { transform: to, offset: .66, easing }, { transform: 'none' }], MS))
    void Promise.allSettled(anims.map(a => a.finished)).then(() => { el.style.scrollSnapType = ''; anims = [] })
  }
  function check() {
    const el = bodyEl.value
    if (!el || matchMedia('(min-width: 1024px)').matches || !inView(el)) { seenAt = 0; return }   // PC は2つを並べるので要らない
    if (++seenAt > 1) play(el)
  }
  onMounted(() => {
    // 自動操作のブラウザでは動かさない（exitMotion と同じ）
    if (navigator.webdriver || !document.elementFromPoint || localStorage.getItem(STORAGE_KEYS.homePeek)) return
    timer = setInterval(check, CHECK_MS)
    const off = watch(page, () => { done(); off() })
  })
  onUnmounted(() => { clearInterval(timer); stop() })
  return { stop }
}
