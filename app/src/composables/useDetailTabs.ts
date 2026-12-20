// 棚卸の詳細のタブ。品目一覧・参加者別・変更履歴の3枚を横に並べて払って移る
// （無い面は飛ばす・引いている間は指についてずれる）。レポートは3枚とは別に描き、品目一覧の左隣。
// 画面は components/SessionDetailPage.vue
import { ref, computed } from 'vue'
import { useHorizontalSwipe } from './useSwipe'

export type DetailTab = 'report' | 'items' | 'participants' | 'history'

export interface DetailTabsOptions {
  hasParticipants: () => boolean
  hasAuditLog: () => boolean
  /** レポートはホストにだけある */
  isHost: () => boolean
}

export function useDetailTabs(opts: DetailTabsOptions) {
  const activeTab  = ref<DetailTab>('items')
  const dragOffset = ref(0)

  // パネルは常に3枚DOMに存在し、スムーズなスライドを実現する
  const TAB_ORDER: readonly DetailTab[] = ['items', 'participants', 'history']
  // 'report' はスライド対象外（下の3枚パネルとは別に描画する）。-1 のまま使わない。
  const activeIdx  = computed(() => Math.max(0, TAB_ORDER.indexOf(activeTab.value)))

  const swipe = useHorizontalSwipe({
    onLeft: () => {
      const idx = activeIdx.value
      if (idx === 0) {
        if (opts.hasParticipants()) activeTab.value = 'participants'
        else if (opts.hasAuditLog()) activeTab.value = 'history'
      } else if (idx === 1 && opts.hasAuditLog()) {
        activeTab.value = 'history'
      }
    },
    onRight: () => {
      const idx = activeIdx.value
      // 品目一覧から右へ払うとレポート（タブの並びで左隣）。レポートはホストにだけある
      if (activeTab.value === 'items' && opts.isHost()) { activeTab.value = 'report'; return }
      if (idx === 2) {
        activeTab.value = opts.hasParticipants() ? 'participants' : 'items'
      } else if (idx === 1) {
        activeTab.value = 'items'
      }
    },
    onDrag: (dx: number) => {
      if (dx === 0) { dragOffset.value = 0; return }
      const idx = activeIdx.value
      if (dx > 0 && idx === 0) return   // レポートへは払い切ったときだけ移る（パネルの外なので引きずらない）
      if (dx < 0 && idx === 2) return
      if (dx < 0 && idx === 1 && !opts.hasAuditLog()) return
      if (dx > 0 && idx === 2 && !opts.hasParticipants()) return
      dragOffset.value = dx
    },
  })

  // レポートで左へ払うと品目一覧へ（右隣）。レポートはスライドの3枚とは別に描いているので、ここだけ別に持つ
  const reportSwipe = useHorizontalSwipe({ onLeft: () => { activeTab.value = 'items' } })

  const trackStyle = computed(() => {
    const base = -activeIdx.value * (100 / 3)
    if (dragOffset.value === 0) {
      return { transform: `translateX(${base}%)`, transition: 'transform 0.32s cubic-bezier(0.4, 0, 0.2, 1)' }
    }
    return { transform: `translateX(calc(${base}% + ${dragOffset.value}px))`, transition: 'none' }
  })

  return { activeTab, swipe, reportSwipe, trackStyle }
}
