// 振り分け画面（AxisAssignFocus）の「品目から分類先を選ぶ」（行を長押し）。REF-001 で画面から分けた。
//
// ここまでの振り分けは「分類先を決めて品目を連打する」向き。同じ分類先が続く限りは
// それが最速なので置き換えない。長押しは、分類先がばらばらな品目が続くときに
// ホイールを回し直す往復だけを消すための逆向きの入口。
//
// 掴んで運ぶ形（ドラッグ）にしなかったのは速さのため。接触時間が長いうえ、
// 運んでいる最中に分類先を作り直す（ホイール→カード）ことになり、指の下で
// 落とし先が生まれる。20件近い分類先はどのみち1画面に並ばないので、
// ドラッグ中のスクロールまで要る。長押し＋タップならどれも要らない。
// 選択肢・ジャンルの推測・出す位置の計算は services/axisPick.ts（REF-001）
import { ref, computed, nextTick } from 'vue'
import type { Ref, ComputedRef } from 'vue'
import { pickOptionsFor, pickAnchorStyle } from '../services/axisPick.js'
import { useLongPressPick } from './useLongPressPick.js'
import type { useConfig } from './useConfig.js'

type ConfigApi = ReturnType<typeof useConfig>

export interface AxisPickDeps extends Pick<ConfigApi, 'config' | 'addItemToGroup' | 'removeItemFromGroup'> {
  activeAxis: Ref<number>
  groups: ComputedRef<string[]>
  groupCount: ComputedRef<Record<string, number>>
  hiddenSet: ComputedRef<Set<string>>
  hiddenOnly: Ref<boolean>
  itemGroups: (item: string) => string[]
  /** 画面の言葉（分類先／場所） */
  G: ComputedRef<string>
  showFlash: (msg: string, item: string) => void
  resetSwipe: () => void
  stopWheelAtNearest: () => void
}

export const PICK_RECENT_MAX = 5    // 直近に使った分類先を何件覚えるか
// 複数所属が日常になったら true にする（1タップで閉じる → 開いたまま連続で入れる）
const PICK_KEEP_OPEN = false

export function useAxisPick(d: AxisPickDeps) {
  const pickItem = ref('')
  const pickStyle = ref<ReturnType<typeof pickAnchorStyle>>(null)
  const pickEl = ref<HTMLElement | null>(null)

  // 直近に使った分類先。この画面を開いている間だけ覚える。永続させると config →
  // 同期・D1 まで巻き込むが、速さに効くのは「いまの作業での直近」なので持ち出さない。
  const recentGroups = ref<string[]>([])
  function rememberGroup(g: string): void {
    if (!g) return
    recentGroups.value = [g, ...recentGroups.value.filter(x => x !== g)].slice(0, PICK_RECENT_MAX)
  }

  const pickOptions = computed(() => pickOptionsFor(pickItem.value, {
    categories: d.config.categories, order: d.config.order, hidden: d.hiddenSet.value, groupsOf: d.itemGroups,
    groups: d.groups.value, groupCount: d.groupCount.value, recent: recentGroups.value,
  }))

  // 長押しは見えない操作なので、一度使うまでは一覧の上に一行だけ出す
  const pickHinted = ref(false)
  function openPick(item: string, row: EventTarget | null): void {
    if (d.hiddenOnly.value) return   // 非表示の品目は振り分けない（長押しでも開かない）
    if (!d.groups.value.length) { d.showFlash(`先に${d.G.value}を作ってください`, ''); return }
    pickHinted.value = true
    d.resetSwipe()
    d.stopWheelAtNearest()
    pickStyle.value = pickAnchorStyle(row instanceof Element ? row : null)
    try { window.getSelection?.()?.removeAllRanges() } catch (_) { /* 選択が無い環境 */ }   // 長押しで始まりかけた文字選択を消す
    pickItem.value = item
    nextTick(() => pickEl.value?.querySelector<HTMLElement>('.af-pick-opt')?.focus())
  }
  function closePick(): void { pickItem.value = ''; pickStyle.value = null }

  const {
    pressing, onRowPressStart, onRowPressMove, onRowPressEnd,
    cancelLongPress, consumeLongPress, pickGuarded,
  } = useLongPressPick({ onPick: openPick })

  function choosePick(g: string): void {
    // 長押しで開いた直後に降ってくる click を、選択として拾わない
    if (pickGuarded()) return
    const item = pickItem.value
    if (!item || !g) return
    if (d.itemGroups(item).includes(g)) {
      d.removeItemFromGroup(d.activeAxis.value, item, g)
      d.showFlash(`「${item}」を ${g} から外しました`, '')
    } else {
      d.addItemToGroup(d.activeAxis.value, item, g)
      rememberGroup(g)
      d.showFlash(`「${item}」を ${g} に追加`, item)
    }
    if (!PICK_KEEP_OPEN) closePick()
  }
  function onPickBackdrop(): void {
    if (pickGuarded()) return
    closePick()
  }
  function trapPickFocus(e: KeyboardEvent): void {
    if (!pickItem.value || e.key !== 'Tab') return
    const focusable = [...(pickEl.value?.querySelectorAll<HTMLElement>('button:not(:disabled)') ?? [])]
    const first = focusable[0], last = focusable[focusable.length - 1]
    if (!first || !last) return
    if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus() }
    else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus() }
  }

  return {
    pickItem, pickStyle, pickEl, recentGroups, rememberGroup, pickOptions, pickHinted,
    openPick, closePick, choosePick, onPickBackdrop, trapPickFocus,
    pressing, onRowPressStart, onRowPressMove, onRowPressEnd, cancelLongPress, consumeLongPress, pickGuarded,
  }
}
