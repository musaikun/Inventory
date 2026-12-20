// 振り分け画面（AxisAssignFocus）の進み具合と、導線の「まだ他の場所にもある」。REF-001 で画面から分けた。
import { computed } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import type { useConfig } from './useConfig.js'
import type { RouteAsk } from './useAxisAssignFeedback.js'

type ConfigApi = ReturnType<typeof useConfig>

export interface AxisProgressDeps extends Pick<ConfigApi, 'config' | 'setRouteMore'> {
  isRoute: ComputedRef<boolean>
  itemGroups: (item: string) => string[]
  visibleOrder: ComputedRef<string[]>
  routeAsk: Ref<RouteAsk | null>
  clearRouteAsk: () => void
  showFlash: (msg: string, item: string) => void
}

export function useAxisProgress(d: AxisProgressDeps) {
  const { config, setRouteMore, isRoute, itemGroups, visibleOrder, routeAsk } = d

  // ── 導線の「まだ他の場所にもある」（User決定 2026-10-30）───────────────
  // 1か所目に入れたら済み。「まだ」の品目は場所があっても未振り分けに残し、進み具合にも数えない
  const routeMoreSet = computed(() => new Set(isRoute.value ? (config.routeMore ?? []) : []))
  const isMore = (item: string): boolean => routeMoreSet.value.has(item) && itemGroups(item).length > 0
  const moreCount = computed(() => visibleOrder.value.reduce((n, i) => n + (isMore(i) ? 1 : 0), 0))
  function toggleMore(item: string): void {
    const more = !isMore(item)
    setRouteMore(item, more)
    routeAsk.value = null
    d.showFlash(more ? `「${item}」は、まだ他の場所にもある品目にしました` : `「${item}」は、これで全部の場所に入りました`, '')
  }
  // 入れた直後の一言（［他の場所にもある］・［これで全部］［まだある］）への答え
  function answerRoute(more: boolean): void {
    const a = routeAsk.value
    if (!a) return
    d.clearRouteAsk()
    setRouteMore(a.item, more)
    if (more) d.showFlash(`「${a.item}」は、全部の場所に入れるまで「まだ」に残ります`, '')
  }

  // ── 進捗（非表示を除いた品目のうち、1つ以上のグループに入っている数）───────
  const assignedCount = computed(() => visibleOrder.value.reduce((n, i) => n + (itemGroups(i).length && !isMore(i) ? 1 : 0), 0))
  const total = computed(() => visibleOrder.value.length)
  const progressPct = computed(() => total.value ? Math.round(assignedCount.value / total.value * 100) : 0)
  const allDone = computed(() => total.value > 0 && assignedCount.value === total.value)

  return { routeMoreSet, isMore, moreCount, toggleMore, answerRoute, assignedCount, total, progressPct, allDone }
}
