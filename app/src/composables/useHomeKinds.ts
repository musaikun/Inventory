/**
 * ホームに出す業務の種類（UX-001・User 2026-12-31「下の帯」）。6つのうち1つを選び、その中身だけを一覧に出す。
 * 選んでいる種類・下のボタンの大きさ（大きいボタン／細い帯）・中身の先頭へ送る動きを持つ。見た目は HomeDock・HomePanel
 */
import { computed, nextTick, onUnmounted, ref, watch, type Ref } from 'vue'
import type { LoadState } from './useHomeLoad.js'
import { useLayerWhile } from './useEscapeKey.js'
import { useMediaQuery } from './useMediaQuery.js'
import { registerRestorer } from './nav.js'

export const KINDS = [
  { k: 'past', title: '期限超過', icon: 'hourglass' },
  { k: 'today', title: '今日', icon: 'sun' },
  { k: 'routine', title: 'ルーティン', icon: 'repeat' },
  { k: 'prog', title: '進行中', icon: 'timer' },
  { k: 'future', title: 'これから', icon: 'date' },
  { k: 'someday', title: 'いつか', icon: 'inbox' },
] as const
export type HomeKind = typeof KINDS[number]['k']
/** お知らせ・要確認も、種類と同じ場所に出す */
export type HomePick = HomeKind | 'news' | 'alerts'
/** left: 残り。total: 済んだものも入れた数。extra: 数えないが中身はあるもの（本日の予定）。late: 遅れがある */
export interface KindCount { left: number, total: number, extra?: number, late?: boolean }
/** 下のボタン1つ。text は大きいボタン、short は細い帯の件数 */
export interface KindTile { k: HomeKind, title: string, icon: string, text: string, short: string, none: boolean, late: boolean, on: boolean }
/** 中身の見せ方（HomePanel） */
export interface KindView { show: boolean, left: number, total: number, load: LoadState, next: { k: HomeKind, title: string, left: number } | null, allDone: boolean }

/** 今日のうちに片づけるもの。1つ終わったら、残っている次を案内する */
const TODAY: readonly HomeKind[] = ['past', 'today', 'routine']

export function kindTile(meta: typeof KINDS[number], c: KindCount, load: LoadState): KindTile {
  const has = c.total + (c.extra ?? 0) > 0
  const wait = load === 'loading' ? '…' : load === 'failed' ? '—' : ''
  const text = c.left ? String(c.left) : c.total ? '済み' : has ? '0' : wait || 'なし'
  return { ...meta, text, short: text === '済み' ? '済' : text === 'なし' ? '0' : text, none: !c.left, late: !!c.late && c.left > 0, on: has }
}
export function kindView(k: HomeKind, picked: HomePick, counts: Readonly<Record<HomeKind, KindCount>>, load: LoadState): KindView {
  const nk = TODAY.includes(k) ? TODAY.find(x => x !== k && counts[x].left > 0) : undefined
  const next = KINDS.find(x => x.k === nk)
  return {
    show: picked === k, left: counts[k].left, total: counts[k].total, load, next: next ? { k: next.k, title: next.title, left: counts[next.k].left } : null,
    allDone: TODAY.includes(k) && load === 'ok' && TODAY.every(x => !counts[x].left) && TODAY.some(x => counts[x].total > 0),
  }
}

/** 押したとみなす、指のずれと長さ */
const TAP_PX = 24, TAP_MS = 350
/** これだけ動いたら、上下か左右かを決める */
const SLIDE_PX = 16
const calm = () => typeof matchMedia !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches

export function useHomeKinds(o: { counts: () => Record<HomeKind, KindCount>, load: Ref<LoadState>, list: Ref<HTMLElement | undefined>, page: Ref<number> }) {
  const picked = ref<HomePick>('today')
  const tiles = computed(() => KINDS.map(m => kindTile(m, o.counts()[m.k], o.load.value)))
  const views = computed((): Record<HomeKind, KindView> => {
    const c = o.counts(), v = (k: HomeKind) => kindView(k, picked.value, c, o.load.value)
    return { past: v('past'), today: v('today'), routine: v('routine'), prog: v('prog'), future: v('future'), someday: v('someday') }
  })

  // 下のボタン: 開いたときは大きい。下へ引くか、ボタンの外を上下にスライドするか、押すと細い帯に縮む。種類を選んでも縮めない（続けて見比べる・User 2026-12-31）。広い画面では縮めない（HomeDock）
  const big = ref(true), byHand = ref(false)
  const wide = useMediaQuery('(min-width: 1024px)')
  function setBig(v: boolean) { big.value = v; byHand.value = v }
  // 自分で開いた大きいボタンは、端末の戻るで閉じる（初めから大きいときは、戻るを取らない）
  useLayerWhile(() => big.value && byHand.value && !wide.value, () => setBig(false), { key: 'dock' })
  onUnmounted(registerRestorer('dock', () => setBig(true)))
  watch(o.page, () => { if (byHand.value) setBig(false) })
  let y = 0
  function onScroll() {
    const at = o.list.value?.scrollTop ?? 0
    if (at > y && at > 24 && big.value && !wide.value) setBig(false)
    y = at
  }

  /** ボタンの外を押したら縮める。押した行や✓は、そのまま効く。ホームとメニューの行き来では縮めない */
  const isOutside = (e: Event) => big.value && !wide.value && o.page.value === 0 && !(e.target instanceof Element && e.target.closest('.dk, .ht-modes'))
  function tapOutside(e: Event) { if (isOutside(e)) setBig(false) }
  // 一覧が流れている間に押すと、ブラウザは click を出さない（useDockGlide と同じ）。離して少し待っても click が来なければ縮める。
  // 先に縮めると一覧の余白が変わり、押した行がずれることがあるので、click が来るときはそちらに任せる。長押しはメニューが開くので縮めない
  let down: { x: number, y: number, t: number } | null = null
  let late: ReturnType<typeof setTimeout> | undefined
  const outside = {
    pointerdown(e: PointerEvent) { clearTimeout(late); down = isOutside(e) ? { x: e.clientX, y: e.clientY, t: performance.now() } : null },
    pointerup(e: PointerEvent) {
      const d = down
      down = null
      if (!d || Math.hypot(e.clientX - d.x, e.clientY - d.y) > TAP_PX || performance.now() - d.t > TAP_MS) return
      late = setTimeout(() => { if (big.value && !wide.value) setBig(false) }, 80)
    },
    pointercancel() { down = null },
  }
  onUnmounted(() => clearTimeout(late))
  // 外を上下にスライドしても縮める。一覧が短くて動かないときは scroll が来ないので、指の動きで見る。左右はメニューへの切り替え
  let from: { x: number, y: number } | null = null
  const slide = {
    start(e: TouchEvent) { const t = e.touches[0]; from = t && e.touches.length === 1 && isOutside(e) ? { x: t.clientX, y: t.clientY } : null },
    move(e: TouchEvent) {
      const t = e.touches[0]
      if (!from || !t) return
      const dx = Math.abs(t.clientX - from.x), dy = Math.abs(t.clientY - from.y)
      if (e.touches.length > 1) { from = null; return }   // 2本指は拡大
      if (Math.max(dx, dy) < SLIDE_PX) return
      from = null
      if (dy > dx && big.value) setBig(false)
    },
  }

  const order = (k: HomePick) => KINDS.findIndex(x => x.k === k)
  async function pick(k: HomePick) {
    const was = picked.value
    if (k === was) return
    picked.value = k
    await nextTick()
    const list = o.list.value, panel = list?.querySelector<HTMLElement>(`[data-kind="${k}"]`)
    if (!list || !panel) return
    // 前の種類で下まで送っていたら、中身の先頭まで戻す（上のお知らせまでは戻さない）
    const top = panel.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop - 8
    if (list.scrollTop > top) list.scrollTop = top
    if (!calm() && typeof panel.animate === 'function') panel.animate([{ opacity: .3, transform: `translateX(${order(k) < order(was) ? -16 : 16}px)` }, { opacity: 1, transform: 'none' }], { duration: 170, easing: 'ease-out' })
  }
  return { picked, tiles, views, big, wide, setBig, onScroll, tapOutside, outside, slide, pick }
}
