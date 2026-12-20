// 振り分け画面（AxisAssignFocus）の品目の行の操作: タップで入れる・外す、左スワイプで非表示、
// 長押し・右クリック・キーで分類先を選ぶ。REF-001 で画面から分けた。
import { ref } from 'vue'
import type { ComputedRef, Ref } from 'vue'
import type { useConfig } from './useConfig.js'
import type { RouteAsk } from './useAxisAssignFeedback.js'
import { useRowHideSwipe } from './useRowHideSwipe.js'
import type { Rgb } from './useRowHideSwipe.js'
import { useAxisPick } from './useAxisPick.js'

type ConfigApi = ReturnType<typeof useConfig>

export interface AxisRowActionsDeps extends Pick<ConfigApi, 'config' | 'addItemToGroup' | 'removeItemFromGroup'> {
  activeAxis: Ref<number>
  groups: ComputedRef<string[]>
  groupCount: ComputedRef<Record<string, number>>
  hiddenSet: ComputedRef<Set<string>>
  hiddenOnly: Ref<boolean>
  itemGroups: (item: string) => string[]
  /** 画面の言葉（分類先／場所） */
  G: ComputedRef<string>
  isRoute: ComputedRef<boolean>
  /** 導線で「まだ他の場所にもある」にしている品目 */
  routeMoreSet: ComputedRef<Set<string>>
  /** ホイールの中央の分類先 */
  target: ComputedRef<string>
  stopWheelAtNearest: () => void
  setWheelState: (next: 'band' | 'open') => void
  isDragging: () => boolean
  onListCommit: () => void
  showFlash: (msg: string, item: string) => void
  offerUndo: (msg: string, sub: string, undo: () => void) => void
  askRoute: (v: RouteAsk) => void
  emitHide: (item: string) => void
  emitUnhide: (item: string) => void
}

const SWIPE_BLUE: Rgb = [14, 116, 144]   // #0e7490 表示に戻す

export function useAxisRowActions(d: AxisRowActionsDeps) {
  const { activeAxis, hiddenOnly, itemGroups, showFlash } = d

  // タップで所属トグル＋フィードバック
  function toggle(item: string): void {
    if (consumeClick()) return                                     // 直前がスワイプ操作
    if (consumeLongPress()) return                                 // 直前が長押し（分類先を選ぶを開いた）
    if (swipeItem.value === item && swipeDx.value < 0) { resetSwipe(); return }  // 開いている→タップで閉じる
    if (d.isDragging()) return
    // 非表示の品目は振り分けの対象外。入れようとしても進捗にも棚卸にも出ないので、戻し方を言う
    if (hiddenOnly.value) { showFlash('非表示の品目です。左にスワイプすると一覧に戻せます', ''); return }
    d.stopWheelAtNearest()
    const destination = d.target.value
    d.setWheelState('band')
    if (!destination) { showFlash(`先に${d.G.value}を作ってください`, ''); return }
    const placesBefore = itemGroups(item).length
    if (itemGroups(item).includes(destination)) {
      d.removeItemFromGroup(activeAxis.value, item, destination)
      showFlash(`「${item}」を ${destination} から外しました`, '')
    } else {
      d.addItemToGroup(activeAxis.value, item, destination)
      rememberGroup(destination)
      showFlash(`「${item}」を ${destination} に追加`, item)
      if (d.isRoute.value) {
        if (placesBefore === 0) d.askRoute({ item, kind: 'first', msg: `「${item}」を${destination}に入れました` })
        else if (d.routeMoreSet.value.has(item)) d.askRoute({ item, kind: 'more', msg: `「${item}」を${destination}にも入れました`, sub: `${itemGroups(item).join('・')}。ほかの場所にもありますか？` })
      }
    }
  }

  // ── 一覧から非表示にする（行の左スワイプ）──────────────────────
  // 操作は棚卸の表とまったく同じ（useRowHideSwipe）。実際の hide/unhide は App 側の
  // 既存の onHideItem / onUnhideItem へ渡す。D1 保存・同期・ゲスト側への反映を、
  // 他の非表示導線とまったく同じ経路に乗せるため。
  const swipeHinted = ref(false)   // 左スワイプで一度でも非表示にしたら案内を消す
  function hideFromPool(item: string): void {
    if (hiddenOnly.value) { restoreToPool(item); return }
    swipeHinted.value = true
    d.emitHide(item)
    d.offerUndo(`「${item}」を一覧から非表示にしました`, '棚卸の一覧と進捗からも外れます', () => {
      d.emitUnhide(item)
      showFlash(`「${item}」を一覧に戻しました`, '')
    })
  }

  // 「非表示のみ」で左スワイプしたとき。隠すのと対称に、取り消しも出す
  function restoreToPool(item: string): void {
    d.emitUnhide(item)
    d.offerUndo(`「${item}」を一覧に戻しました`, '棚卸の一覧と進捗にも戻ります', () => {
      d.emitHide(item)
      showFlash(`「${item}」を非表示に戻しました`, '')
    })
  }

  const swipe = useRowHideSwipe({ onHide: hideFromPool, accent: () => (hiddenOnly.value ? SWIPE_BLUE : null) })
  const { swipeItem, swipeDx, onRowTouchStart, onRowTouchMove, onRowTouchEnd, onRowTouchCancel, consumeClick, resetSwipe } = swipe

  // ── 品目から分類先を選ぶ（行を長押し。composables/useAxisPick.ts）────────────
  const pick = useAxisPick({
    config: d.config, addItemToGroup: d.addItemToGroup, removeItemFromGroup: d.removeItemFromGroup,
    activeAxis, groups: d.groups, groupCount: d.groupCount, hiddenSet: d.hiddenSet, hiddenOnly,
    itemGroups, G: d.G, showFlash, resetSwipe, stopWheelAtNearest: d.stopWheelAtNearest,
  })
  const { pickItem, rememberGroup, openPick, onRowPressStart, onRowPressMove, onRowPressEnd, cancelLongPress, consumeLongPress } = pick

  // 行のジェスチャは1本にまとめる。左スワイプ（非表示）と長押しは同じ pointer から
  // 分かれるので、片方だけ template に生えていると取り合いが見えなくなる。
  function onRowDown(e: TouchEvent, item: string): void { onRowTouchStart(e, item); onRowPressStart(e, item, e.currentTarget) }
  function onRowMove(e: TouchEvent): void { onRowTouchMove(e); onRowPressMove(e) }
  function onRowUp(e: TouchEvent): void { onRowTouchEnd(e); onRowPressEnd() }
  function onRowCancel(): void { onRowTouchCancel(); onRowPressEnd() }
  // 長押しは touch だけの操作。デスクトップと Android の context menu は
  // そのまま「分類先を選ぶ」に充てる（放っておくと長押しで選択メニューが出る）。
  function onRowContextMenu(e: MouseEvent, item: string): void {
    e.preventDefault()
    cancelLongPress()
    // Android は長押し 500ms 前後で自前の menu を出す。こちらは 250ms で開いているので、
    // 指を離す前に二度目が来る。開いているものを開き直すと焦点と位置だけが飛ぶ。
    if (pickItem.value === item) return
    openPick(item, e.currentTarget)
  }
  function onRowKeydown(e: KeyboardEvent, item: string): void {
    if (e.key === 'ContextMenu') { e.preventDefault(); openPick(item, e.currentTarget); return }
    if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return
    e.preventDefault()
    if (e.shiftKey) openPick(item, e.currentTarget)
    else toggle(item)
  }
  // 一覧がスクロールし始めたら長押しは成立させない（browser 側のスクロールに譲る）
  function onListScroll(): void {
    cancelLongPress()
    d.onListCommit()
  }

  return {
    toggle, swipe, pick,
    onRowDown, onRowMove, onRowUp, onRowCancel, onRowContextMenu, onRowKeydown, onListScroll,
  }
}

export type AxisRowActions = ReturnType<typeof useAxisRowActions>
