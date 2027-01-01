/**
 * ホームに出す業務の種類（UX-001・User 2026-12-31「下の帯」）。6つのうち1つを選び、その中身だけを一覧に出す。
 * 選んでいる種類・下のボタンの大きさ（大きいボタン／細い帯）・中身の先頭へ送る動きを持つ。見た目は HomeDock・HomePanel
 */
import { computed, nextTick, onUnmounted, ref, watch, type Ref } from 'vue'
import type { LoadState } from './useHomeLoad.js'
import { useDockOutside } from './useDockOutside.js'
import { useLayerWhile } from './useEscapeKey.js'
import { useMediaQuery } from './useMediaQuery.js'
import { registerRestorer } from './nav.js'

export const KINDS = [
  { k: 'past', title: '期限超過', icon: 'hourglass' },
  { k: 'today', title: '今日', icon: 'sun' },
  { k: 'routine', title: '繰り返し', icon: 'repeat' },
  { k: 'prog', title: '進行中', icon: 'timer' },
  { k: 'future', title: 'これから', icon: 'date' },
  { k: 'someday', title: 'いつか', icon: 'inbox' },
] as const
export type HomeKind = typeof KINDS[number]['k']
/** left: 残り。total: 済んだものも入れた数。extra: 数えないが中身はあるもの（本日の予定）。late: 遅れがある。alert: 要確認の数（残りには足さない） */
export interface KindCount { left: number, total: number, extra?: number, late?: boolean, alert?: number }
/** 下のボタン1つ。text は大きいボタン、short は細い帯の件数 */
export interface KindTile { k: HomeKind, title: string, icon: string, text: string, short: string, none: boolean, late: boolean, alert: boolean, on: boolean }
/** 中身の見せ方（HomePanel）。next: 残っている次。alert: 一番上に要確認がある */
export interface KindView { show: boolean, left: number, total: number, load: LoadState, next: { k: HomeKind, title: string, left: number } | null, allDone: boolean, alert: boolean }

/** 今日のうちに片づけるもの。1つ終わったら、残っている次を案内する */
const TODAY: readonly HomeKind[] = ['past', 'today', 'routine']

export function kindTile(meta: typeof KINDS[number], c: KindCount, load: LoadState): KindTile {
  const has = c.total + (c.extra ?? 0) + (c.alert ?? 0) > 0
  const wait = load === 'loading' ? '…' : load === 'failed' ? '—' : ''
  const text = c.left ? String(c.left) : c.total ? '済み' : has ? '0' : wait || 'なし'
  return { ...meta, text, short: text === '済み' ? '済' : text === 'なし' ? '0' : text, none: !c.left, late: !!c.late && c.left > 0, alert: !!c.alert, on: has }
}
export function kindView(k: HomeKind, picked: HomeKind, counts: Readonly<Record<HomeKind, KindCount>>, load: LoadState): KindView {
  const nk = TODAY.includes(k) ? TODAY.find(x => x !== k && (counts[x].left || counts[x].alert)) : undefined
  const next = KINDS.find(x => x.k === nk)
  const left = nk ? counts[nk].left : 0
  return {
    show: picked === k, left: counts[k].left, total: counts[k].total, load, alert: !!counts[k].alert,
    next: next ? { k: next.k, title: left ? next.title : '要確認', left: left || (counts[next.k].alert ?? 0) } : null,
    allDone: TODAY.includes(k) && load === 'ok' && TODAY.every(x => !counts[x].left && !counts[x].alert) && TODAY.some(x => counts[x].total > 0),
  }
}

const calm = () => typeof matchMedia !== 'function' || matchMedia('(prefers-reduced-motion: reduce)').matches

export function useHomeKinds(o: { counts: () => Record<HomeKind, KindCount>, load: Ref<LoadState>, list: Ref<HTMLElement | undefined>, page: Ref<number> }) {
  const picked = ref<HomeKind>('today')
  const tiles = computed(() => KINDS.map(m => kindTile(m, o.counts()[m.k], o.load.value)))
  const views = computed((): Record<HomeKind, KindView> => {
    const c = o.counts(), v = (k: HomeKind) => kindView(k, picked.value, c, o.load.value)
    return { past: v('past'), today: v('today'), routine: v('routine'), prog: v('prog'), future: v('future'), someday: v('someday') }
  })

  // 下のボタンの大きさ。開いたときは大きい。縮めるのは、下へ引く・矢印（HomeDock）と、外を触ったとき（useDockOutside）。
  // 種類を選んでも縮めない（続けて見比べる）。広い画面ではいつも大きい
  const big = ref(true), byHand = ref(false)
  const wide = useMediaQuery('(min-width: 1024px)')
  function setBig(v: boolean) { big.value = v; byHand.value = v }
  // 自分で開いた大きいボタンは、端末の戻るで閉じる（初めから大きいときは、戻るを取らない）
  useLayerWhile(() => big.value && byHand.value && !wide.value, () => setBig(false), { key: 'dock' })
  onUnmounted(registerRestorer('dock', () => setBig(true)))
  watch(o.page, () => { if (byHand.value) setBig(false) })
  const outside = useDockOutside({ active: () => big.value && !wide.value && o.page.value === 0, close: () => setBig(false) })

  const order = (k: HomeKind) => KINDS.findIndex(x => x.k === k)
  async function pick(k: HomeKind) {
    const was = picked.value
    if (k === was) return
    picked.value = k
    await nextTick()
    const list = o.list.value, panel = list?.querySelector<HTMLElement>(`[data-kind="${k}"]`)
    if (!list || !panel) return
    // 前の種類で下まで送っていたら、中身の先頭まで戻す
    const top = panel.getBoundingClientRect().top - list.getBoundingClientRect().top + list.scrollTop - 8
    if (list.scrollTop > top) list.scrollTop = top
    if (!calm() && typeof panel.animate === 'function') panel.animate([{ opacity: .3, transform: `translateX(${order(k) < order(was) ? -16 : 16}px)` }, { opacity: 1, transform: 'none' }], { duration: 170, easing: 'ease-out' })
  }
  return { picked, tiles, views, big, wide, setBig, outside, pick }
}
