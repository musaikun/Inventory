<script setup>
import { useLayerWhile } from '../composables/useEscapeKey.js'
import { askConfirm } from '../composables/askConfirm.js'
import LineIcon from './LineIcon.vue'
import { ref, computed, watch, nextTick, onUnmounted } from 'vue'
import HelpTip from './HelpTip.vue'
import CountOrderSheet from './CountOrderSheet.vue'
import { useConfig, AXIS_NAME_MAX, ROUTE } from '../composables/useConfig.js'
import { useHistory } from '../composables/useHistory.js'
import { useRowHideSwipe, REVEAL_AT } from '../composables/useRowHideSwipe.js'
import { useGroupWheel } from '../composables/useGroupWheel.js'
import { useAxisAssignFeedback } from '../composables/useAxisAssignFeedback.js'
import { useAxisPoolFilter } from '../composables/useAxisPoolFilter.js'
import { useAxisPick } from '../composables/useAxisPick.js'
import { useAxisSheetOrder } from '../composables/useAxisSheetOrder.js'
import { useAxisCountOrder, REST_GROUP } from '../composables/useAxisCountOrder.js'
import { useAxisGroupEdit } from '../composables/useAxisGroupEdit.js'
import AxisAssignBars from './AxisAssignBars.vue'
import AxisAssignDialog from './AxisAssignDialog.vue'
import AxisAssignedSheet from './AxisAssignedSheet.vue'
import AxisGroupEditSheet from './AxisGroupEditSheet.vue'
import AxisPickMenu from './AxisPickMenu.vue'
import AxisRestSheet from './AxisRestSheet.vue'
import AxisRouteOrder from './AxisRouteOrder.vue'

const props = defineProps({
  initialAxis: { type: Number, default: 0 },
  startUnassigned: { type: Boolean, default: false },   // 「未振り分けのみ」で開く（導線に入っていない品目の知らせから）
})
const emit = defineEmits(['close', 'hide-item', 'unhide-item', 'hide-items', 'unhide-items'])

const {
  config, addAxisGroup, renameAxisGroup, removeAxisGroup, restoreAxisGroup,
  addItemToGroup, addItemsToGroup, removeItemFromGroup, setAxisGroupOrder, reorderAxisItems, axisItemSequence,
  setAxisName, clearAxis, setAxisItemOrder, axisLayoutSnapshot, restoreAxisLayout, applyCountPlaces,
  setRouteMore,
} = useConfig()
const { getSnapshots } = useHistory()

const reduceMotion = typeof matchMedia === 'function'
  && matchMedia('(prefers-reduced-motion: reduce)').matches

// ── 対象の軸（分類）─────────────────────────────────────────
// 棚卸の導線（initialAxis = ROUTE・User決定 2026-10-30）。並び替えとは別の枠で、この画面を紫で使う。
// 導線の名前は変えない・もう一方への切り替えも無い。場所の中の順番は「入れる｜順番」で見える所に出す
const isRoute = computed(() => props.initialAxis === ROUTE)
const G = computed(() => (isRoute.value ? '場所' : '分類先'))   // 画面の言葉
const namedAxes = computed(() => {
  if (isRoute.value) return [{ index: ROUTE, name: '導線' }]
  const names = config.axisNames ?? ['', '']
  const out = []
  if (names[0]) out.push({ index: 0, name: names[0] })
  if (names[1]) out.push({ index: 1, name: names[1] })
  return out
})
const activeAxis = ref(props.initialAxis ?? 0)
watch(namedAxes, arr => {
  if (!arr.some(a => a.index === activeAxis.value)) activeAxis.value = arr[0]?.index ?? 0
}, { immediate: true })

/**
 * グループ（保管場所・仕入先など）そのものの作成・名前の変更・削除。
 *
 * 以前はデータ管理の画面にあり、ここは未設定だと「管理画面で追加してください」と
 * 突き放すだけだった。**設定する場所と使う場所が離れている**と、作りに戻って、
 * また開き直して、の往復になる。作るのも使うのもここで完結させる。
 */
const axisPanel = ref(false)
const axisDraft = ref('')
const axisErr   = ref('')
const editingAxis = ref(-1)   // -1 = 追加中 / 0,1 = その番号の名前を変更中
const freeAxisSlot = computed(() => {
  const names = config.axisNames ?? []
  if (!(names[0] || '').trim()) return 0
  if (!(names[1] || '').trim()) return 1
  return -1
})
// ジャンルは取込元データ由来。並び順の選択肢としては同格だが、名前も中身も編集できない
const genreCount = computed(() =>
  new Set(Object.values(config.categories || {}).filter(Boolean)).size)

function openAxisPanel(idx = -1) {
  editingAxis.value = idx
  axisDraft.value = idx >= 0 ? (config.axisNames?.[idx] ?? '') : ''
  axisErr.value = ''
  axisPanel.value = true
}
function closeAxisPanel() { axisPanel.value = false; axisErr.value = ''; editingAxis.value = -1 }
useLayerWhile(() => axisPanel.value, closeAxisPanel)
function saveAxis() {
  const n = axisDraft.value.trim()
  if (!n) return
  const idx = editingAxis.value >= 0 ? editingAxis.value : freeAxisSlot.value
  if (idx < 0) { axisErr.value = 'グループは2つまでです'; return }
  if (!setAxisName(idx, n)) { axisErr.value = 'ほかのグループと同じ名前です'; return }
  activeAxis.value = idx
  closeAxisPanel()
}
async function dropAxis(idx) {
  const name = config.axisNames?.[idx]
  if (!await askConfirm({ title: `グループ「${name}」を削除しますか？`, body: '分類先も、品目を分けた先もすべて外れます。', ok: '削除する', danger: true })) return
  clearAxis(idx)
  closeAxisPanel()
}

// 見ている並び替えの名前と、もう一方（見出しの「⇄ 切り替える」。タブは外した・User決定 2026-10-10）
const axisName  = computed(() => namedAxes.value.find(a => a.index === activeAxis.value)?.name || '')
const otherAxis = computed(() => namedAxes.value.find(a => a.index !== activeAxis.value) || null)

const tagMap  = computed(() => activeAxis.value === ROUTE ? (config.tagsR ?? {}) : activeAxis.value === 0 ? (config.tagsA ?? {}) : (config.tagsB ?? {}))
const defined = computed(() => activeAxis.value === ROUTE ? (config.axisGroupsR ?? []) : activeAxis.value === 0 ? (config.axisGroupsA ?? []) : (config.axisGroupsB ?? []))
const groups  = computed(() => {
  const set = new Set(defined.value)
  for (const v of Object.values(tagMap.value)) for (const g of (v || [])) set.add(g)
  const extras = [...set].filter(g => !defined.value.includes(g))
  return [...defined.value, ...extras]
})
function itemGroups(item) { return tagMap.value[item] || [] }

// 非表示品目は振り分け対象外（進捗・プール・件数すべてから除外）
const hiddenSet = computed(() => new Set(config.hiddenItems))
const visibleOrder = computed(() => config.order.filter(i => !hiddenSet.value.has(i)))

const groupCount = computed(() => {
  const m = {}
  for (const g of groups.value) m[g] = 0
  for (const it of visibleOrder.value) for (const g of itemGroups(it)) m[g] = (m[g] || 0) + 1
  return m
})

// 画面下の一言（お知らせ・取り消し・導線の問い）と待ちのぐるぐる（composables/useAxisAssignFeedback.ts）
const {
  flash, flashItem, showFlash: _showFlash,
  undoState, offerUndo: _offerUndo, dismissUndo, runUndo,
  routeAsk, askRoute: _askRoute, clearRouteAsk,
  busy, withBusy, dispose: disposeFeedback,
} = useAxisAssignFeedback()

// ── 導線の「まだ他の場所にもある」（User決定 2026-10-30）───────────────
// 1か所目に入れたら済み。「まだ」の品目は場所があっても未振り分けに残し、進み具合にも数えない
const routeMoreSet = computed(() => new Set(isRoute.value ? (config.routeMore ?? []) : []))
const isMore = item => routeMoreSet.value.has(item) && itemGroups(item).length > 0
const moreCount = computed(() => visibleOrder.value.reduce((n, i) => n + (isMore(i) ? 1 : 0), 0))
function toggleMore(item) {
  const more = !isMore(item)
  setRouteMore(item, more)
  routeAsk.value = null
  _showFlash(more ? `「${item}」は、まだ他の場所にもある品目にしました` : `「${item}」は、これで全部の場所に入りました`, '')
}
// 入れた直後の一言（［他の場所にもある］・［これで全部］［まだある］）への答え
function answerRoute(more) {
  const a = routeAsk.value
  if (!a) return
  clearRouteAsk()
  setRouteMore(a.item, more)
  if (more) _showFlash(`「${a.item}」は、全部の場所に入れるまで「まだ」に残ります`, '')
}

// ── 進捗（非表示を除いた品目のうち、1つ以上のグループに入っている数）───────
const assignedCount = computed(() => visibleOrder.value.reduce((n, i) => n + (itemGroups(i).length && !isMore(i) ? 1 : 0), 0))
const total = computed(() => visibleOrder.value.length)
const progressPct = computed(() => total.value ? Math.round(assignedCount.value / total.value * 100) : 0)
const allDone = computed(() => total.value > 0 && assignedCount.value === total.value)

// ── 分類先ホイール（縦回転）────────────────────────────────────
// 位置・慣性・帯と開いた形・指の操作は composables/useGroupWheel.ts（REF-001）
const {
  PANEL_MS, RADIUS, pos, slotCount, target, wheelAriaLabel, wheelCards, banded, wheelH, setWheelState,
  clampPos, clampIndex, onWheelDown, onWheelMove, onWheelUp, onWheelCancel, onWheelClick, onWheelKeydown,
  freezeWheel, stopWheelAtNearest, onListPointerDown, onListCommit, noteCountOpened, isDragging, stopGlide, dispose: disposeWheel,
} = useGroupWheel({ groups, groupCount, reduceMotion, openAssigned, openAdd: opts => openAdd(opts) })
// 一覧がスクロールし始めたら長押しは成立させない（browser 側のスクロールに譲る）
function onListScroll() {
  cancelLongPress()
  onListCommit()
}
/**
 * 押した件数の分類先を中央に据えて、振り分け済みを開く。
 * 回さずに合わせるのは、開いた一覧と中央のカードが食い違わないようにするため。
 */
// 分類先管理（⚙）の件数チップから開く。件数を持っている場所が中身を開く入口、
// という約束をホイールと揃える。開いたシートの対象は中央のカードなので、
// 押した分類先をホイールの中央へ据えてから開く。
function openAssignedFor(name) {
  const at = groups.value.indexOf(name)
  if (at < 0) return
  openAssigned(at)
}
// 件数を pointerup で開いた後、同じ指の click が「開いたばかりのシート」の上に降ってくる。
// 背景に当たれば即閉じ、行に当たれば別の品目へ飛ぶ。どちらも「タップでは反応しない」に見える。
// 長押しだと端末が click を出さない（長押しは別ジェスチャ扱い）ので、そちらだけ動いていた。
//
// 食べるのは「その1回」だけ。時間の窓で塞ぐと、窓の間は本当の操作まで死ぬし、
// 端末やアニメーションの速さで当たり外れが出る。指が離れた後に来る click は多くて1回なので、
// 1回だけ食べて即座に戻す。click が来ないまま（長押しなど）のときのために保険の時限も置く。
const GHOST_CLICK_MS = 500
let _swallowNextClick = false
let _swallowT = null
function armGhostSwallow() {
  _swallowNextClick = true
  clearTimeout(_swallowT)
  _swallowT = setTimeout(() => { _swallowNextClick = false }, GHOST_CLICK_MS)
}
function disarmGhostSwallow() {
  _swallowNextClick = false
  clearTimeout(_swallowT)
  _swallowT = null
}
function swallowAssignedGhost(e) {
  if (!_swallowNextClick) return
  disarmGhostSwallow()
  e.stopPropagation()
  e.stopImmediatePropagation?.()
  e.preventDefault()
}
function closeAssigned() {
  disarmGhostSwallow()
  sheetDrag.cleanup()
  sheetSorting.value = false
  exitTapOrder()
  showAssigned.value = false
}
// fromPointer: 指のタップ（pointerup）で開いたとき。その指の click が後から降ってくる
function openAssigned(slot, { fromPointer = false } = {}) {
  noteCountOpened()
  if (fromPointer) armGhostSwallow(); else disarmGhostSwallow()
  freezeWheel()
  // 押した数字の分類先を中央に据える。回さずに合わせるのは、開いた一覧と
  // 中央のカードが食い違わないようにするため。
  if (Number.isFinite(slot) && slotCount.value > 1) pos.value = clampPos(slot)
  // 面積は変えない。帯に畳んで品目を入れている最中に開いても、
  // 閉じたときに一覧の位置がずれない（畳んだままでも開ける、の一部）。
  showAssigned.value = true
}
watch(activeAxis, () => {
  stopWheelAtNearest()
  pos.value = 0; search.value = ''; setWheelState('open')
  // 「直近に使った分類先」は軸ごとの話。持ち越すと別の軸の名前が推薦に混ざる
  closePick(); recentGroups.value = []
})

// ── 品目プール（検索・絞り込み・使う順・ジャンルの畳み。composables/useAxisPoolFilter.ts）──
const {
  search, searchEl, clearSearch,
  unassignedOnly, usedOnly, neverUsedOnly, newOnly, hiddenOnly,
  toggleUsedOnly, toggleNeverUsedOnly, toggleNewOnly, toggleHiddenOnly,
  hasUsage, lastSnapItems, isNew, isUnmeasured, filterNote, poolItems,
  openCat, toggleCat, listRows, revealItem,
} = useAxisPoolFilter({
  config, hiddenSet, itemGroups, isMore, isRoute, snapshots: getSnapshots,
  startUnassigned: props.startUnassigned, onOnlyChange: () => resetSwipe(),
})

// タップで所属トグル＋フィードバック
function toggle(item) {
  if (consumeClick()) return                                     // 直前がスワイプ操作
  if (consumeLongPress()) return                                 // 直前が長押し（分類先を選ぶを開いた）
  if (swipeItem.value === item && swipeDx.value < 0) { resetSwipe(); return }  // 開いている→タップで閉じる
  if (isDragging()) return
  // 非表示の品目は振り分けの対象外。入れようとしても進捗にも棚卸にも出ないので、戻し方を言う
  if (hiddenOnly.value) { _showFlash('非表示の品目です。左にスワイプすると一覧に戻せます', ''); return }
  stopWheelAtNearest()
  const destination = target.value
  setWheelState('band')
  if (!destination) { _showFlash(`先に${G.value}を作ってください`, ''); return }
  const placesBefore = itemGroups(item).length
  if (itemGroups(item).includes(destination)) {
    removeItemFromGroup(activeAxis.value, item, destination)
    _showFlash(`「${item}」を ${destination} から外しました`, '')
  } else {
    addItemToGroup(activeAxis.value, item, destination)
    rememberGroup(destination)
    _showFlash(`「${item}」を ${destination} に追加`, item)
    if (isRoute.value) {
      if (placesBefore === 0) _askRoute({ item, kind: 'first', msg: `「${item}」を${destination}に入れました` })
      else if (routeMoreSet.value.has(item)) _askRoute({ item, kind: 'more', msg: `「${item}」を${destination}にも入れました`, sub: `${itemGroups(item).join('・')}。ほかの場所にもありますか？` })
    }
  }
}

// ── 一覧から非表示にする（行の左スワイプ）──────────────────────
// 操作は棚卸の表とまったく同じ（useRowHideSwipe）。実際の hide/unhide は App 側の
// 既存の onHideItem / onUnhideItem へ渡す。D1 保存・同期・ゲスト側への反映を、
// 他の非表示導線とまったく同じ経路に乗せるため。
function hideFromPool(item) {
  if (hiddenOnly.value) { restoreToPool(item); return }
  swipeHinted.value = true
  emit('hide-item', item)
  _offerUndo(`「${item}」を一覧から非表示にしました`, '棚卸の一覧と進捗からも外れます', () => {
    emit('unhide-item', item)
    _showFlash(`「${item}」を一覧に戻しました`, '')
  })
}

// 「非表示のみ」で左スワイプしたとき。隠すのと対称に、取り消しも出す
function restoreToPool(item) {
  emit('unhide-item', item)
  _offerUndo(`「${item}」を一覧に戻しました`, '棚卸の一覧と進捗にも戻ります', () => {
    emit('hide-item', item)
    _showFlash(`「${item}」を非表示に戻しました`, '')
  })
}

const SWIPE_BLUE = [14, 116, 144]   // #0e7490 表示に戻す
const {
  swipeItem, swipeDx, swipeDragging, swipeFull, swipeActionW, swipeActionColor,
  hideDialogItem,
  onRowTouchStart, onRowTouchMove, onRowTouchEnd, onRowTouchCancel,
  openHideDialog, confirmHideDialog, cancelHideDialog, consumeClick, resetSwipe,
} = useRowHideSwipe({ onHide: hideFromPool, accent: () => (hiddenOnly.value ? SWIPE_BLUE : null) })

// ── 品目から分類先を選ぶ（行を長押し。composables/useAxisPick.ts）────────────
const swipeHinted = ref(false)   // 左スワイプで一度でも非表示にしたら案内を消す
const {
  pickItem, pickStyle, recentGroups, rememberGroup, pickOptions, pickHinted,
  openPick, closePick, choosePick, onPickBackdrop,
  pressing, onRowPressStart, onRowPressMove, onRowPressEnd, cancelLongPress, consumeLongPress,
} = useAxisPick({
  config, addItemToGroup, removeItemFromGroup, activeAxis, groups, groupCount, hiddenSet, hiddenOnly,
  itemGroups, G, showFlash: _showFlash, resetSwipe, stopWheelAtNearest,
})

// 行のジェスチャは1本にまとめる。左スワイプ（非表示）と長押しは同じ pointer から
// 分かれるので、片方だけ template に生えていると取り合いが見えなくなる。
function onRowDown(e, item) { onRowTouchStart(e, item); onRowPressStart(e, item, e.currentTarget) }
function onRowMove(e)       { onRowTouchMove(e); onRowPressMove(e) }
function onRowUp(e)         { onRowTouchEnd(e); onRowPressEnd() }
function onRowCancel(e)     { onRowTouchCancel(e); onRowPressEnd() }
// 長押しは touch だけの操作。デスクトップと Android の context menu は
// そのまま「分類先を選ぶ」に充てる（放っておくと長押しで選択メニューが出る）。
function onRowContextMenu(e, item) {
  e.preventDefault()
  cancelLongPress()
  // Android は長押し 500ms 前後で自前の menu を出す。こちらは 250ms で開いているので、
  // 指を離す前に二度目が来る。開いているものを開き直すと焦点と位置だけが飛ぶ。
  if (pickItem.value === item) return
  openPick(item, e.currentTarget)
}
function onRowKeydown(e, item) {
  if (e.key === 'ContextMenu') { e.preventDefault(); openPick(item, e.currentTarget); return }
  if (e.key !== 'Enter' && e.key !== ' ' && e.key !== 'Spacebar') return
  e.preventDefault()
  if (e.shiftKey) openPick(item, e.currentTarget)
  else toggle(item)
}

// ── 振り分け済みの確認（中央カードのカウントから開く）＋逆引き ─────────
// 件数を持っている場所が、そのまま中身を開く入口になる。
const listEl = ref(null)
const showAssigned = ref(false)

// ── 分類先の中の品目の並び（シートの並び替え・タップ順・導線の順番・外す。composables/useAxisSheetOrder.ts）──
// シート（AxisAssignedSheet）と導線の順番（AxisRouteOrder）には、まとめて渡す
const sheetOrder = useAxisSheetOrder({
  reorderAxisItems, axisItemSequence, addItemToGroup, removeItemFromGroup,
  activeAxis, target, hiddenSet, itemGroups, showFlash: _showFlash, offerUndo: _offerUndo,
  onRouteModeChange: () => { routeAsk.value = null; flash.value = '' },
})
const {
  sheetSorting, tapOrderOn, tapSeq, sheetDrag, exitTapOrder, routeMode, placeNo, setRouteMode, dispose: disposeSheetOrder,
} = sheetOrder

// 一覧のどこにあるかを見せる（シートの「確認」）
const locateName = ref('')
let _locateT = null
function locate(item) {
  showAssigned.value = false
  revealItem(item)
  locateName.value = item
  clearTimeout(_locateT)
  _locateT = setTimeout(() => { locateName.value = '' }, 1600)
  nextTick(() => {
    const sc = listEl.value
    if (!sc) return
    for (const el of sc.querySelectorAll('[data-item]')) {
      if (el.getAttribute('data-item') === item) { el.scrollIntoView({ block: 'center', behavior: 'smooth' }); break }
    }
  })
}
watch(activeAxis, dismissUndo)

// ── 前回の棚卸の数えた順で並べる・まだ分けていない品目をまとめる（composables/useAxisCountOrder.ts）──
const moreOpen = ref(false)   // 見出しの ⋯（振り分け済みの店では、数えた順の並べ直しをここへ下げる）
const {
  countSource, countMode, axisHasAssignments, openCountOrder, countPreview,
  movedMarks, applyCountOrder,
  restOpen, restItems, restUnused, restToOther,
} = useAxisCountOrder({
  config, axisItemSequence, setAxisItemOrder, axisLayoutSnapshot, restoreAxisLayout, applyCountPlaces,
  addAxisGroup, addItemsToGroup, snapshots: getSnapshots,
  activeAxis, groups, hiddenSet, visibleOrder, itemGroups, isUnmeasured, withBusy, offerUndo: _offerUndo,
  closeMore: () => { moreOpen.value = false },
  emitHideItems: list => emit('hide-items', list),
  emitUnhideItems: list => emit('unhide-items', list),
})
useLayerWhile(() => restOpen.value, () => { restOpen.value = false })

// この画面では文字を選ばせない（長押しで分類先を選ぶと、文字選択が始まってしまう・User報告 2026-10-10）。
// CSS の user-select だけでは Android Chrome が近くの文字を選びに行くので、選択の開始そのものを止める。
// 名前を打つ欄（検索・分類先の名前など）だけは選べるまま
function onSelectStart(e) {
  const t = e.target
  const el = t?.nodeType === 1 ? t : t?.parentElement
  if (el?.closest?.('input, textarea, [contenteditable="true"]')) return
  e.preventDefault()
}

// ── 分類先そのものの操作（足す・消す・⚙ でまとめて編集・名前の変更。composables/useAxisGroupEdit.ts）──
// 一括編集のシート（AxisGroupEditSheet）には、まとめて渡す
const groupEdit = useAxisGroupEdit({
  config, addAxisGroup, removeAxisGroup, restoreAxisGroup, renameAxisGroup, setAxisGroupOrder,
  activeAxis, groups, defined, target, itemGroups, G, pos, clampIndex,
  stopWheelAtNearest, stopGlide, setWheelState, armGhostSwallow, disarmGhostSwallow,
  showFlash: _showFlash, offerUndo: _offerUndo,
})
const {
  addOpen, newName, addError, openAdd, closeAdd, submitNew,
  delTarget, askDelete, cancelDelete, confirmDelete,
  editOpen, editTriggerEl, openEdit, closeEdit,
  renameTarget, renameText, renameError, closeRename, submitRename, groupDrag,
} = groupEdit

// 戻るは常に「ひとつ前」へ返す。この画面の中にも段があるので、上から順に1段だけ畳む。
//   開いているモーダル → 分類先を選ぶ → 振り分け済み → 一括編集 → 画面を閉じて元の画面（データ管理）へ
useLayerWhile(() => editOpen.value, () => closeEdit())
useLayerWhile(() => showAssigned.value, () => closeAssigned())
useLayerWhile(() => sheetSorting.value, () => { sheetSorting.value = false })
useLayerWhile(() => tapOrderOn.value, () => exitTapOrder())   // 並び替えの途中なら、まず並び替えを畳む
useLayerWhile(() => pickItem.value, () => closePick())
useLayerWhile(() => hideDialogItem.value, () => cancelHideDialog())
useLayerWhile(() => addOpen.value, () => closeAdd())
useLayerWhile(() => renameTarget.value, () => closeRename())
useLayerWhile(() => delTarget.value, () => cancelDelete())
useLayerWhile(() => countMode.value, () => { countMode.value = '' })
onUnmounted(() => {
  groupDrag.cleanup()
  disposeSheetOrder()
  cancelLongPress()
  disposeWheel()
  disposeFeedback()
  clearTimeout(_locateT); clearTimeout(_swallowT)
})
</script>

<template>
  <div :class="['af', 'pt-page', { route: isRoute }]" @selectstart="onSelectStart">
    <header class="af-head">
      <button class="af-back" @click="emit('close')">‹ 閉じる</button>
      <span class="af-title"><LineIcon v-if="isRoute" name="route" /> {{ isRoute ? '導線' : axisName ? `${axisName}で分ける` : '分ける' }}</span>
      <!-- 説明は「?」で開く（以前は ✕ で消せる説明を最初から出していた・UI-006 User 2026-12-03） -->
      <HelpTip :label="isRoute ? '導線の作り方' : '操作のしかた'">
        <template v-if="isRoute">
          <p><b>導線</b>は、棚卸で歩く順番です。</p>
          <p>1. 下の「＋ 場所を追加」で、冷蔵庫・冷凍庫などを<b>歩く順</b>に作ります<br>
          2. 場所を選んで、そこにある品目を押して入れます<br>
          3. 「順番」に切り替えて、棚の上から押すと番号が付きます<br>
          4. 2か所以上にある品目は「まだ」にすると、全部入れるまで「まだ」に残ります</p>
        </template>
        <p v-if="groups.length">品目を<b>長押し</b>すると、{{ G }}をその場で選べます。</p>
        <p>品目を<b>左にスワイプ</b>すると、非表示にします。</p>
      </HelpTip>
      <button v-if="axisName && !isRoute" class="af-title-edit" aria-label="分け方の名前を変える・消す" @click="openAxisPanel(activeAxis)">✎</button>
      <button
        v-if="axisName && countSource && axisHasAssignments" class="af-more" aria-label="その他の操作"
        :aria-expanded="moreOpen ? 'true' : 'false'" @click="moreOpen = !moreOpen"
      >⋯</button>
      <div v-if="moreOpen" class="af-more-back" @click="moreOpen = false"></div>
      <div v-if="moreOpen" class="af-more-menu" role="menu">
        <button type="button" role="menuitem" @click="openCountOrder"><LineIcon name="timer" /> 前回の数えた順に並べ直す…</button>
      </div>
    </header>

    <!-- 進捗バー -->
    <div class="af-progress">
      <div class="af-prog-text">
        <span class="af-prog-icon"><LineIcon :name="allDone ? 'party' : 'box'" /></span>
        <span>分けた品目 <b>{{ assignedCount }}</b> / {{ total }}</span>
        <span v-if="allDone" class="af-done">全部できました！</span>
        <span class="af-prog-pct">{{ progressPct }}%</span>
      </div>
      <div class="af-prog-bar"><div class="af-prog-fill" :class="{ done: allDone }" :style="{ width: progressPct + '%' }"></div></div>
      <div v-if="moreCount" class="af-prog-more">まだ他の場所にもある {{ moreCount }}品目（全部の場所に入れたら「済み」に）</div>
      <!-- 残りをまとめる・もう一方の分け方へ（タブは外した・User決定 2026-10-10）。導線には無い -->
      <div v-if="axisName && !isRoute" class="af-prog-acts">
        <button v-if="restItems.length && !allDone" type="button" class="af-rest-btn" @click="restOpen = true">
          残り{{ restItems.length }}品目を「{{ REST_GROUP }}」へ…
        </button>
        <button v-if="otherAxis" type="button" class="af-switch-btn" @click="activeAxis = otherAxis.index">⇄ {{ otherAxis.name }}に切り替える</button>
        <button v-else-if="freeAxisSlot >= 0" type="button" class="af-switch-btn add" @click="openAxisPanel(-1)">＋ 分け方を追加</button>
      </div>
    </div>

    <!-- グループが1つも無いとき。ここで作れる（管理画面へ往復させない） -->
    <div v-if="namedAxes.length === 0" class="af-empty">
      <div class="af-empty-t">まず、まとめ方を1つ決めます</div>
      <p class="af-empty-n">
        「保管場所」「仕入先」のように、<b>品目を何でまとめるか</b>の名前です。
        決めたら、その中に分類先（冷蔵庫・常温棚…）を作って品目を入れていきます。
      </p>
      <button class="af-empty-go" @click="openAxisPanel(-1)">＋ グループを作る</button>
      <p v-if="genreCount" class="af-empty-g">
        取込元データ由来の「分類別」（{{ genreCount }}種）は、作らなくてもそのまま並び順に使えます。
      </p>
    </div>

    <template v-else>
      <!-- 導線のはじめの説明（✕ で消すまで出す） -->
      <!-- 分け方のタブは外した（入口は在庫タブの並び替えカード）。もう一方へは小さな切り替えで -->
      <!-- まだ振り分けていない並び替えでは主役の入口。振り分け済みなら見出しの ⋯ の中へ下げる -->
      <button v-if="countSource && !axisHasAssignments" type="button" class="af-count-btn" @click="openCountOrder">
        <LineIcon name="timer" /> 前回の数えた順で場所を作る
      </button>

      <!-- 分類先ホイール。触った方へ面積を寄せる（回す＝広い／入れる＝帯） -->
      <div
        class="af-wheel"
        :class="{ band: banded, reduced: reduceMotion }"
        :style="{
          height: wheelH + 'px',
          transitionDuration: reduceMotion ? '0ms' : PANEL_MS + 'ms',
          '--af-panel-ms': PANEL_MS + 'ms',
        }"
      >
        <div
          class="af-stage"
          role="group"
          :tabindex="groups.length > 1 ? 0 : -1"
          :aria-label="wheelAriaLabel"
          @pointerdown="onWheelDown"
          @pointermove="onWheelMove"
          @pointerup="onWheelUp"
          @pointercancel="onWheelCancel"
          @lostpointercapture="onWheelCancel"
          @click="onWheelClick"
          @keydown="onWheelKeydown"
          @selectstart.prevent
          @dragstart.prevent
        >
          <div class="af-stage-inner" :style="{ transform: `translateZ(${-RADIUS}px)` }">
            <!-- 円筒ごと半径ぶん奥へ下げる。下げないと中央のカードが手前に出て、
                 遠近法で拡大され左右が見切れる -->
            <div
              v-for="c in wheelCards" :key="c.slot" :data-gidx="c.idx" :data-slot="c.slot" :data-group="c.name"
              class="af-gcard" :class="{ on: c.centre, add: c.add }" :style="c.style"
              :aria-hidden="c.centre ? undefined : 'true'"
            >
              <!-- 末尾の1枠。回した先に「次はここに足せる」が見えている -->
              <template v-if="c.add">
                <span class="af-gadd">＋ {{ G }}を追加</span>
              </template>
              <template v-else>
                <span class="af-gname">{{ c.name }}</span>
                <button
                  class="af-gcount"
                  :aria-label="c.centre ? `${c.name} の分けた品目を見る` : undefined"
                  :tabindex="c.centre ? 0 : -1"
                >{{ c.count }}</button>
              </template>
            </div>
          </div>
          <div class="af-marker"></div>
          <div class="af-fade t"></div>
          <div class="af-fade b"></div>
        </div>
        <div
          class="af-rail"
          :aria-hidden="banded ? 'true' : 'false'" :inert="banded ? '' : null"
        >
          <button ref="editTriggerEl" class="af-rail-btn gear" :aria-label="`${G}をまとめて編集`" @click="openEdit"><LineIcon name="settings" /></button>
          <button class="af-rail-btn del" :aria-label="`この${G}を消す`" :disabled="!target" @click="askDelete(target)"><LineIcon name="trash" /></button>
        </div>
      </div>

      <!-- 導線: 入れる｜順番 -->
      <div v-if="isRoute && groups.length" class="af-modes" role="radiogroup" aria-label="入れる・順番">
        <button type="button" role="radio" :aria-checked="routeMode === 'put'" :class="{ on: routeMode === 'put' }" @click="setRouteMode('put')">入れる</button>
        <button type="button" role="radio" :aria-checked="routeMode === 'order'" :class="{ on: routeMode === 'order' }" @click="setRouteMode('order')">順番</button>
      </div>

      <!-- 導線の順番: 今の場所の品目だけ。押した順に番号・⋮⋮ を長押しで運ぶ -->
      <AxisRouteOrder v-if="isRoute && routeMode === 'order'" :order="sheetOrder" :target="target" />

      <template v-else>
      <!-- 品目プール -->
      <div class="af-tools">
        <div class="af-search-wrap">
          <input ref="searchEl" v-model="search" class="af-search" type="text" placeholder="品目を検索" />
          <button v-if="search" class="af-search-x" aria-label="検索文字を消す" @click="clearSearch">✕</button>
        </div>
        <button :class="['af-chip-btn', { on: unassignedOnly }]" @click="unassignedOnly = !unassignedOnly">まだ分けていない品目だけ</button>
      </div>
      <!-- 互いに排他の「〜のみ」は1段に並べる（折り返すと段の高さが変わり、一覧が上下に動く） -->
      <div v-if="hasUsage || lastSnapItems || hiddenSet.size || hiddenOnly" class="af-only-row">
        <button v-if="hasUsage" :class="['af-chip-btn', { on: usedOnly }]" @click="toggleUsedOnly">前回入力のみ</button>
        <button v-if="hasUsage" :class="['af-chip-btn', { on: neverUsedOnly }]" @click="toggleNeverUsedOnly">未計測のみ</button>
        <button v-if="lastSnapItems" :class="['af-chip-btn', { on: newOnly }]" @click="toggleNewOnly">新規のみ</button>
        <button v-if="hiddenSet.size || hiddenOnly" :class="['af-chip-btn', { on: hiddenOnly }]" @click="toggleHiddenOnly">非表示のみ</button>
      </div>

      <!-- 絞り込みの意味は、押したときにその場で言う。チップの短い言葉だけでは
           「何が未計測なのか」「いつと比べた新規なのか」が読めない -->
      <p v-if="filterNote" class="af-filter-note">{{ filterNote }}</p>

      <!-- 長押し・左スワイプの導線。どちらも見えない操作なので、一度使うまでは出しておく -->

      <div
        class="af-list" ref="listEl"
        @pointerdown="onListPointerDown" @click="onListCommit" @scroll.passive="onListScroll"
        @selectstart.prevent
        @dragstart.prevent
      >
        <!-- ジャンルがあればアコーディオン（見出しと開いたジャンルの行を1列に）、無ければフラット -->
        <template v-for="{ head, count, item } in listRows" :key="head !== undefined ? `h:${head}` : `i:${item}`">
          <button v-if="head !== undefined" class="af-cat-head" @click="toggleCat(head)">
            <span class="af-cat-arrow">{{ openCat[head] ? '▼' : '▶' }}</span>
            <span class="af-cat-name">{{ head }}</span>
            <span class="af-cat-count">{{ count }}</span>
          </button>
          <div
            v-else :data-item="item"
            :class="['af-item', { in: itemGroups(item).includes(target), pop: flashItem === item, locate: locateName === item, 'swipe-dragging': swipeDragging && swipeItem === item, pressing: pressing === item }]"
            :style="swipeItem === item ? { transform: `translateX(${swipeDx}px)` } : null"
            role="button" tabindex="0"
            @click="toggle(item)" @keydown="onRowKeydown($event, item)"
            @contextmenu="onRowContextMenu($event, item)"
            @touchstart.passive="onRowDown($event, item)"
            @touchmove.passive="onRowMove"
            @touchend="onRowUp($event)"
            @touchcancel="onRowCancel($event)"
          >
            <span :class="['af-check', { no: isRoute && itemGroups(item).includes(target) }]">{{ itemGroups(item).includes(target) ? (isRoute ? placeNo.get(item) : '✓') : '＋' }}</span>
            <span class="af-item-name">{{ item }}</span>
            <span v-if="movedMarks[item]" :class="['af-item-moved', movedMarks[item]]">{{ movedMarks[item] === 'up' ? '↑ 前へ' : '↓ 後へ' }}</span>
            <span v-if="isNew(item)" class="af-item-new">新規</span>
            <span v-else-if="isUnmeasured(item)" class="af-item-unused"><i>直近3回</i>未計測</span>
            <span v-if="itemGroups(item).length" class="af-item-tags">
              <span v-for="g in itemGroups(item)" :key="g" class="af-item-tag" :class="{ cur: g === target }">{{ g }}</span>
            </span>
            <button
              v-if="isRoute && itemGroups(item).length" type="button" :class="['af-more-pill', { more: isMore(item) }]"
              :aria-pressed="isMore(item)" :aria-label="isMore(item) ? `${item}：まだ他の場所にもある。押すと済み` : `${item}：済み。押すと、まだ他の場所にもある`"
              @click.stop="toggleMore(item)" @pointerdown.stop @touchstart.stop
            >{{ isMore(item) ? 'まだ' : '✓ 済み' }}</button>
            <button
              v-if="swipeItem === item && -swipeDx >= REVEAL_AT"
              :class="['af-row-action', { full: swipeFull }]"
              :style="{ transform: `translateX(${-swipeDx}px)`, width: swipeActionW + 'px', background: swipeActionColor }"
              @click.stop="openHideDialog(item)"
            >{{ hiddenOnly ? (swipeFull ? '離すと表示' : '表示に戻す') : (swipeFull ? '離すと非表示' : '非表示') }}</button>
          </div>
        </template>
        <div v-if="poolItems.length === 0" class="af-empty">
          {{ unassignedOnly ? 'まだ分けていない品目はありません'
           : neverUsedOnly ? '直近3回とも数えていない品目はありません'
           : newOnly ? '前回の棚卸のあとに増えた品目はありません'
           : hiddenOnly ? '非表示の品目はありません'
           : '該当する品目がありません。' }}
        </div>
      </div>
      </template>
    </template>

    <!-- グループ（まとめ方）そのものの設定 -->
    <AxisAssignDialog
      v-if="axisPanel" v-model:text="axisDraft" dialog-class="af-axis-dialog" label="グループの設定"
      :title="editingAxis >= 0 ? 'グループの名前' : 'グループを作る'" sub="品目を何でまとめるかの名前です（例：保管場所・仕入先）。"
      input :maxlength="AXIS_NAME_MAX" placeholder="保管場所" :err="axisErr" err-alert
      cancel-label="やめる" :ok-label="editingAxis >= 0 ? '変える' : '作る'" :ok-disabled="!axisDraft.trim()"
      @input="axisErr = ''" @ok="saveAxis" @cancel="closeAxisPanel"
    >
      <button v-if="editingAxis >= 0" class="af-dialog-sub-act" @click="dropAxis(editingAxis)">
        このグループを削除
      </button>
    </AxisAssignDialog>

    <!-- 分類先の一括編集（追加・名前変更・削除・並べ替え）-->
    <AxisGroupEditSheet :edit="groupEdit" :groups="groups" :group-count="groupCount" :word="G" @open-assigned="openAssignedFor" />

    <!-- 浅いスワイプで出したアクションを押したときの確認（棚卸の表と同じ） -->
    <AxisAssignDialog
      v-if="hideDialogItem" dialog-class="af-hide-dialog"
      :title="hiddenOnly ? 'この品目を一覧に戻しますか？' : 'この品目を非表示にしますか？'" :name="hideDialogItem"
      cancel-label="キャンセル" :ok-label="hiddenOnly ? '一覧に戻す' : '非表示にする'" :danger="!hiddenOnly"
      @ok="confirmHideDialog" @cancel="cancelHideDialog"
    />

    <!-- 分類先を足す -->
    <AxisAssignDialog
      v-if="addOpen" v-model:text="newName" label="分類先を追加" :title="`${G}を追加`"
      input autofocus :maxlength="20" :placeholder="`${G}の名前（例：冷蔵庫）`" :err="addError"
      cancel-label="キャンセル" ok-label="追加" :ok-disabled="!newName.trim()"
      @click.capture="swallowAssignedGhost" @input="addError = ''" @ok="submitNew" @cancel="closeAdd"
    />

    <!-- 名前を変える -->
    <AxisAssignDialog
      v-if="renameTarget" v-model:text="renameText" label="分類先の名前を変える" :title="`${G}の名前を変える`"
      input autofocus :maxlength="20" :err="renameError"
      cancel-label="キャンセル" ok-label="変える" :ok-disabled="!renameText.trim()"
      @input="renameError = ''" @ok="submitRename" @cancel="closeRename"
    />

    <!-- 分類先を消す -->
    <AxisAssignDialog
      v-if="delTarget" :title="`「${delTarget}」を消しますか？`"
      :sub="groupCount[delTarget] ? `${groupCount[delTarget]}件の割り当ても外れます` : '割り当てはありません'"
      cancel-label="キャンセル" ok-label="削除する" danger
      @ok="confirmDelete" @cancel="cancelDelete"
    />

    <!-- 振り分け済みの確認（中央カードのカウントから開く）-->
    <AxisAssignedSheet
      v-if="showAssigned" :order="sheetOrder" :target="target" :moved-marks="movedMarks"
      @click.capture="swallowAssignedGhost" @close="closeAssigned" @locate="locate"
    />

    <!-- 品目から分類先を選ぶ（行の長押し）。押した行の近くへ出す -->
    <AxisPickMenu
      v-if="pickItem" :item="pickItem" :anchor="pickStyle" :options="pickOptions"
      @choose="choosePick" @backdrop="onPickBackdrop" @close="closePick"
    />

    <CountOrderSheet
      v-if="countMode && countSource"
      :mode="countMode" :seqs="countSource.seqs" :date="countSource.snap.date"
      :axis-name="axisName" :preview="countPreview"
      @close="countMode = ''" @apply="applyCountOrder" @switch-create="countMode = 'create'"
    />

    <!-- まだ分けていない品目をまとめる -->
    <AxisRestSheet
      v-if="restOpen" :count="restItems.length" :unused="restUnused.length" :busy="busy"
      :has-rest-group="groups.includes(REST_GROUP)"
      @apply="hideUnused => restToOther({ hideUnused })" @close="restOpen = false"
    />

    <!-- 待ち時間のぐるぐる。何百品目の一括操作の間は画面ごと押せなくする -->
    <div v-if="busy" class="af-busy" role="status" aria-live="polite">
      <div class="af-busy-box"><span class="af-spin" aria-hidden="true"></span>{{ busy }}</div>
    </div>

    <AxisAssignBars
      :undo-state="undoState" :flash="flash" :route-ask="routeAsk" :lifted="tapSeq.length > 0"
      @undo="runUndo" @dismiss="dismissUndo" @answer="answerRoute"
    />
  </div>
</template>

<style scoped>
.af { position: fixed; inset: 0; z-index: 60; background: #f6fafb; display: flex; flex-direction: column; overflow: hidden;
  user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
.af.route { --primary: #7c3aed; --primary-weak: #f5f3ff; --primary-border: #ddd6fe; }
.af.route .af-item.in { background: #f5f3ff; }
.af input, .af textarea { user-select: text; -webkit-user-select: text; -webkit-touch-callout: default; }
.af-head { display: flex; align-items: center; gap: 10px; padding: 12px 14px; background: #fff; border-bottom: 1px solid #d6e6ea; flex-shrink: 0; }
.af-back { border: none; background: none; color: var(--primary, #0e7490); font-size: 14px; font-weight: 700; cursor: pointer; }
.af-title { font-size: 16px; font-weight: 800; color: #12303a; }

.af-progress { padding: 10px 14px 8px; background: #fff; border-bottom: 1px solid #edf5f7; flex-shrink: 0; }
.af-prog-text { display: flex; align-items: center; gap: 6px; font-size: 13px; color: #1f3d45; margin-bottom: 6px; }
.af-prog-text b { color: var(--primary, #0e7490); font-size: 15px; }
.af-done { color: #16a34a; font-weight: 800; }
.af-prog-pct { margin-left: auto; font-weight: 800; color: #4c6a72; }
.af-prog-bar { height: 8px; background: #edf5f7; border-radius: 6px; overflow: hidden; }
.af-prog-fill { height: 100%; background: var(--primary, #0e7490); border-radius: 6px; transition: width 0.35s ease; }
.af-prog-fill.done { background: #16a34a; }

.af-empty { padding: 24px 16px; color: #587076; font-size: 13px; text-align: center; line-height: 1.6; }
/* 末尾の「＋ 分類先を追加」の枠。破線にして「まだ空いている枠」と分かるようにする。
   0件のときはこの1枚だけが座る（空の円筒を見せない） */
.af-gcard.add { border-style: dashed; background: #f6fafb; justify-content: center; }
.af-gadd { font-size: 15px; font-weight: 800; color: var(--primary, #0e7490); }
.af-head { position: relative; }
.af-title-edit { flex-shrink: 0; width: 30px; height: 30px; border: 1px solid #bfd6dc; background: #fff; color: var(--primary, #0e7490); border-radius: 8px; font-size: 13px; cursor: pointer; }
.af-more { margin-left: auto; flex-shrink: 0; width: 34px; height: 30px; border: 1px solid #bfd6dc; background: #fff; color: #3d5a62; border-radius: 8px; font-size: 16px; font-weight: 900; cursor: pointer; }
.af-more-back { position: fixed; inset: 0; z-index: 4; }
.af-more-menu { position: absolute; right: 12px; top: calc(100% + 4px); z-index: 5; background: #fff; border: 1px solid #d6e6ea; border-radius: 12px; box-shadow: 0 8px 24px rgba(0, 0, 0, .14); padding: 4px; }
.af-more-menu button { display: block; width: 100%; text-align: left; border: none; background: none; padding: 10px 12px; font-size: 13.5px; font-weight: 700; color: #12303a; border-radius: 8px; cursor: pointer; white-space: nowrap; }
.af-more-menu button:active { background: #edf5f7; }
.af-prog-acts { display: flex; gap: 8px; margin-top: 8px; }
.af-prog-acts:empty { display: none; }
.af-switch-btn { margin-left: auto; flex-shrink: 0; min-height: 36px; border: 1px solid #bfd6dc; background: #fff; color: var(--primary, #0e7490); border-radius: 999px; padding: 0 12px; font-size: 12.5px; font-weight: 800; cursor: pointer; }
.af-rest-btn { flex: 1; min-width: 0; min-height: 36px; border: 1.5px dashed var(--primary, #0e7490); background: #ecfeff; color: var(--primary, #0e7490); border-radius: 10px; font-size: 12.5px; font-weight: 800; cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; padding: 0 8px; }

.af-busy { position: fixed; inset: 0; z-index: 90; background: rgba(15, 23, 42, .25); display: grid; place-items: center; }
.af-busy-box { display: flex; align-items: center; gap: 10px; background: #fff; color: #12303a; border-radius: 14px; padding: 14px 18px; font-size: 14px; font-weight: 800; box-shadow: 0 10px 30px rgba(0, 0, 0, .2); }
.af-spin { width: 22px; height: 22px; border-radius: 50%; border: 3px solid #cde3e8; border-top-color: var(--primary, #0e7490); animation: af-spin .8s linear infinite; }
@keyframes af-spin { to { transform: rotate(360deg); } }

.af-item-moved { flex-shrink: 0; margin-left: 6px; font-size: 10.5px; font-weight: 900; padding: 1px 6px; border-radius: 999px; background: #fef3c7; color: #b45309; }

/* ── 分類先ホイール ─────────────────────────────────────────────
   横スワイプの取り合いを避けるため、指のジェスチャは touch-action で最初から
   この要素が引き取る。宣言しないと Android Chrome が同じ指の動きを
   「進む・戻る」のエッジ操作としても処理し、履歴を横取りする。 */
.af-wheel {
  flex-shrink: 0; position: relative; background: #fff;
  border-bottom: 1px solid #d6e6ea; overflow: hidden;
  transition-property: height;
  transition-timing-function: cubic-bezier(0.4,0,0.2,1);
}
.af-wheel.reduced { transition-duration: 0ms !important; }
.af-stage {
  position: absolute; inset: 0 64px 0 0;
  perspective: 460px; overflow: hidden;
  touch-action: none; -webkit-tap-highlight-color: transparent;
  transition: right var(--af-panel-ms, 350ms) cubic-bezier(0.4,0,0.2,1);
}
.af-stage, .af-stage * {
  user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
}
.af-stage:focus-visible { outline: 3px solid var(--primary-border, #a5f3fc); outline-offset: -3px; }
.af-wheel.band .af-stage { right: 0; }
/* 円筒ごと半径ぶん奥へ下げる。下げないと中央のカードが translateZ で手前に来て、
   遠近法で拡大され左右が見切れる。下げると中央が z=0 ＝原寸になる。 */
.af-stage-inner { position: absolute; inset: 0; transform-style: preserve-3d; }

.af-gcard {
  position: absolute; left: 16px; right: 16px; top: 50%;
  height: 56px; margin-top: -28px;
  display: flex; align-items: center; gap: 10px; padding: 0 14px;
  background: #fff; border: 1.5px solid #d6e6ea; border-radius: 12px;
  will-change: transform, opacity; backface-visibility: hidden;
}
.af-gcard.on { border-color: var(--primary, #0e7490); background: var(--primary-weak, #ecfeff); box-shadow: 0 6px 18px rgba(14, 116, 144,0.18); }
.af-gname { flex: 1; min-width: 0; font-size: 15px; font-weight: 800; color: #12303a; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.af-gcount {
  position: relative;
  flex-shrink: 0; min-width: 48px; min-height: 32px; border: none;
  background: #edf5f7; color: #4c6a72; border-radius: 14px; padding: 2px 12px;
  font-size: 14px; font-weight: 800; -webkit-tap-highlight-color: transparent;
}
/* 見た目は丸い数字のまま、指が触れる範囲だけカードの高さいっぱいに広げる。
   回っている最中に狙うと数ピクセル外してカード本体を踏み、「回る」だけになる。 */
.af-gcount::before { content: ''; position: absolute; inset: -9px -6px; }
/* 中央カードのカウントは押せる。ここから振り分け済みを開く */
.af-gcard.on .af-gcount { background: var(--primary, #0e7490); color: #fff; cursor: pointer; box-shadow: 0 0 0 3px rgba(14, 116, 144,0.18); }
.af-gcard.on .af-gcount:active { filter: brightness(0.9); }
/* 畳んでいる間、これが「振り分け済みを開く」唯一の入口になる。56pxの帯の中で
   カードのタップ（＝ホイールを開く）と押し分けられるよう、指の当たりを広げる。 */
.af-wheel.band .af-gcard.on .af-gcount { min-height: 44px; padding: 2px 14px; }

.af-marker { position: absolute; left: 0; right: 0; top: 50%; height: 58px; margin-top: -29px; pointer-events: none; border-top: 1px solid var(--primary-border, #a5f3fc); border-bottom: 1px solid var(--primary-border, #a5f3fc); opacity: 0.5; transition: opacity var(--af-panel-ms, 350ms) cubic-bezier(0.4,0,0.2,1), visibility 0s; }
.af-fade { position: absolute; left: 0; right: 0; height: 34px; pointer-events: none; z-index: 2; opacity: 1; transition: opacity var(--af-panel-ms, 350ms) cubic-bezier(0.4,0,0.2,1), visibility 0s; }
.af-fade.t { top: 0; background: linear-gradient(#fff, rgba(255,255,255,0)); }
.af-fade.b { bottom: 0; background: linear-gradient(rgba(255,255,255,0), #fff); }
.af-wheel.band .af-marker,
.af-wheel.band .af-fade {
  opacity: 0; visibility: hidden;
  transition: opacity var(--af-panel-ms, 350ms) cubic-bezier(0.4,0,0.2,1),
              visibility 0s linear var(--af-panel-ms, 350ms);
}

/* 操作は「今まん中にある1枚」に効く。足すと消すが隣り合わないよう間に ⚙ を置く */
.af-rail {
  position: absolute; top: 0; right: 0; bottom: 0; width: 64px;
  display: flex; flex-direction: column; align-items: center; justify-content: center; gap: 6px;
  border-left: 1px solid #edf5f7; background: linear-gradient(90deg, rgba(248,250,252,0), #f6fafb);
  transition: opacity var(--af-panel-ms, 350ms) cubic-bezier(0.4,0,0.2,1);
}
.af-wheel.band .af-rail { opacity: 0; pointer-events: none; }
.af-rail-btn {
  width: 46px; height: 44px; display: flex; align-items: center; justify-content: center;
  border: 1px solid #d6e6ea; background: #fff; border-radius: 10px;
  font-size: 16px; color: #4c6a72; cursor: pointer; -webkit-tap-highlight-color: transparent;
}
.af-rail-btn:active { background: #edf5f7; }
.af-rail-btn.gear { font-size: 18px; }
.af-rail-btn.del { border-color: #fecaca; color: #dc2626; }
.af-rail-btn.del:active { background: #fef2f2; }
.af-rail-btn:disabled { opacity: 0.4; }

/* ── 品目プール ─────────────────────────────────────────────── */
.af-tools { display: flex; gap: 8px; padding: 8px 14px; flex-shrink: 0; }
.af-only-row { display: flex; gap: 6px; padding: 0 14px 8px; flex-shrink: 0; }
.af-only-row .af-chip-btn { flex: 1 1 0; min-width: 0; min-height: 36px; padding: 0 2px; font-size: 11.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; letter-spacing: -0.02em; }
.af-search-wrap { position: relative; flex: 1; min-width: 120px; display: flex; }
.af-search { flex: 1; min-width: 0; border: 1px solid #d6e6ea; border-radius: 10px; padding: 10px 38px 10px 12px; font-size: 15px; }
/* 文字が入っているときだけ ✕ を出す（入力中に幅が動かないよう場所は常に取る）*/
.af-search-x {
  position: absolute; right: 4px; top: 50%; transform: translateY(-50%);
  width: 30px; height: 30px; display: flex; align-items: center; justify-content: center;
  border: none; background: #edf5f7; color: #4c6a72; border-radius: 50%;
  font-size: 11px; cursor: pointer; -webkit-tap-highlight-color: transparent;
}
.af-search-x:active { background: #d6e6ea; }
.af-chip-btn { border: 1px solid #d6e6ea; background: #fff; color: #4c6a72; border-radius: 10px; font-size: 12px; font-weight: 700; padding: 0 12px; cursor: pointer; }
.af-chip-btn.on { background: #fffbeb; color: #b45309; border-color: #fde68a; }

/* 行を左へ引くので overflow-x は塞ぐ（引いた分だけ横スクロールが生えるのを防ぐ）。
   横ジェスチャは touch-action で最初からこちらが引き取る。宣言しないと Android Chrome が
   同じ指の動きを「進む・戻る」のエッジ操作としても処理し、履歴を横取りする。
   このアプリは戻るを履歴の受け皿で捕まえているので、横取りされると受け皿が消える。 */
/* 行だけに user-select: none を置いても、Android Chrome は長押しで「近くの選べる文字」
   （ジャンルの見出しなど）を探して選択を始める。面ごと選ばせない。
   検索欄は .af-tools 側にあるのでここには含まれない。 */
.af-list { flex: 1; min-height: 0; overflow-y: auto; overflow-x: hidden; padding: 6px 14px 24px; -webkit-overflow-scrolling: touch; touch-action: pan-y; overscroll-behavior-x: contain; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
.af-cat-head { width: 100%; display: flex; align-items: center; gap: 8px; background: #edf5f7; border: none; border-radius: 8px; padding: 9px 12px; margin: 6px 0 4px; cursor: pointer; }
.af-cat-arrow { color: #587076; font-size: 11px; }
.af-cat-name { font-size: 13px; font-weight: 800; color: #3d5a62; }
.af-cat-count { margin-left: auto; font-size: 12px; font-weight: 700; color: #587076; }
.af-item {
  width: 100%; box-sizing: border-box; display: flex; align-items: center; gap: 10px;
  background: #fff; border: 1px solid #edf5f7; border-radius: 12px;
  padding: 9px 8px 9px 14px; margin-bottom: 8px; cursor: pointer; text-align: left;
  position: relative;
  transition: transform 0.22s cubic-bezier(0.22,0.61,0.36,1), background 0.12s, box-shadow 0.12s;
  -webkit-tap-highlight-color: transparent;
  /* 長押しで iOS の選択・コールアウトが割り込むと、そのままジェスチャを持って行かれる */
  user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
}
/* 長押しの判定中。待ち時間そのものは消せないので、掴めていることを先に見せる。
   transform は横スワイプの追従が使っているので触らない。 */
.af-item.pressing { background: #ecfeff; box-shadow: inset 0 0 0 2px #c7d2fe; }
.af-item.swipe-dragging { transition: none; }
.af-item:focus-visible { outline: 2px solid var(--primary, #0e7490); outline-offset: 2px; }
.af-item.in { background: #ecfeff; border-color: var(--primary-border, #a5f3fc); }
.af-item.pop { animation: af-pop 0.35s ease; }
@keyframes af-pop { 0% { transform: scale(1); } 40% { transform: scale(1.03); background: #cffafe; } 100% { transform: scale(1); } }
.af-item.locate { animation: af-locate 1.6s ease-out; }
@keyframes af-locate {
  0%   { box-shadow: 0 0 0 0 rgba(14, 116, 144, 0); }
  18%  { box-shadow: 0 0 16px 4px rgba(14, 116, 144, 0.55); border-color: var(--primary, #0e7490); }
  100% { box-shadow: 0 0 0 0 rgba(14, 116, 144, 0); }
}
.af-check { width: 28px; height: 28px; flex-shrink: 0; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 16px; font-weight: 800; color: #bfd6dc; border: 1.5px solid #d6e6ea; }
.af-item.in .af-check { background: var(--primary, #0e7490); color: #fff; border-color: var(--primary, #0e7490); }
.af-item-name { flex: 1; min-width: 0; font-size: 15px; font-weight: 600; color: #12303a; }
/* 数えていない理由は2つ。色で役割を分ける（新規＝これから／未計測＝ずっと無い）。
   窓（直近3回）を添えるのは、何と比べた話なのかがバッジだけでは読めないため */
.af-item-unused { flex-shrink: 0; font-size: 10px; font-weight: 800; color: #b45309; background: #fffbeb; border: 1px solid #fde68a; border-radius: 6px; padding: 2px 6px; }
.af-item-unused i { font-style: normal; font-weight: 700; opacity: .72; margin-right: 3px; }
.af-item-new { flex-shrink: 0; font-size: 10px; font-weight: 800; color: #155e75; background: #ecfeff; border: 1px solid #a5f3fc; border-radius: 6px; padding: 2px 6px; }
.af-filter-note { margin: -2px 14px 6px; font-size: 11px; line-height: 1.5; color: #4c6a72; }
.af-item-tags { display: flex; flex-wrap: wrap; gap: 4px; justify-content: flex-end; max-width: 34%; }
.af-item-tag { font-size: 10px; font-weight: 700; color: #4c6a72; background: #edf5f7; border-radius: 6px; padding: 2px 7px; }
.af-item-tag.cur { color: #fff; background: var(--primary, #0e7490); }
/* 左スワイプで現れる非表示アクション。色は引いた量に応じて灰→赤へ寄る */
.af-row-action {
  position: absolute; top: 0; bottom: 0; right: 0; width: 96px;
  border: none; background: #4c6a72; color: #fff;
  font-size: 13px; font-weight: 800; letter-spacing: 0.04em;
  border-radius: 12px; cursor: pointer; z-index: 3;
  -webkit-tap-highlight-color: transparent; transition: background-color 0.18s linear;
}
.af-item.swipe-dragging .af-row-action { transition: none; }
.af-row-action:active { filter: brightness(0.85); }
.af-row-action.full { box-shadow: inset 0 0 0 2px rgba(255, 255, 255, 0.4); }

/* ── 分類先の一括編集 ─────────────────────────────────────────
   つまみ（⋮⋮）を掴んでいる間だけ行が動く。行そのものを掴ませると縦スクロールと
   取り合いになり、並べ替えのつもりが画面ごと流れる。 */
.af-empty-t { font-size: 16px; font-weight: 800; color: #12303a; margin-bottom: 6px; }
.af-empty-n { font-size: 12.5px; line-height: 1.65; color: #4c6a72; margin: 0 0 14px; }
.af-empty-n b { color: #12303a; }
.af-empty-go { border: none; background: var(--primary, #0e7490); color: #fff; border-radius: 11px;
  padding: 12px 20px; font-size: 14px; font-weight: 800; cursor: pointer; }
.af-empty-g { font-size: 11px; line-height: 1.6; color: #587076; margin: 14px 0 0; }

/* ── 確認・入力のダイアログ ──────────────────────────────────── */
.af-count-btn {
  flex: none; margin: 8px 12px 6px; min-height: 40px; border: 1px solid var(--primary-border, #a5f3fc); border-radius: 10px;
  background: var(--primary-weak, #ecfeff); color: var(--primary, #0e7490); font-size: 13px; font-weight: 800; cursor: pointer;
}

/* ── 導線（User決定 2026-10-30）──────────────────────────────── */
.af-prog-more { margin-top: 4px; font-size: 11.5px; font-weight: 800; color: #b45309; }

.af-modes { flex: none; display: grid; grid-template-columns: 1fr 1fr; margin: 8px 12px 2px; border: 1.5px solid #ddd6fe; border-radius: 12px; overflow: hidden; }
.af-modes button { min-height: 40px; border: none; background: #fff; color: #7c3aed; font-size: 14px; font-weight: 900; cursor: pointer; }
.af-modes button.on { background: #7c3aed; color: #fff; }
.af-check.no { font-size: 12px; font-weight: 900; }
.af-more-pill { flex-shrink: 0; margin-left: 6px; min-width: 64px; min-height: 34px; border-radius: 999px; border: 1.5px solid #86efac; background: #f0fdf4; color: #15803d; font-size: 12px; font-weight: 900; cursor: pointer; padding: 0 10px; }
.af-more-pill.more { border-color: #fcd34d; background: #fffbeb; color: #b45309; }


@media (prefers-reduced-motion: reduce) {
  .af-wheel, .af-item { transition: none; }
  .af-stage, .af-rail, .af-marker, .af-fade { transition: none; }
  .af-item.pop, .af-item.locate { animation: none; }
}
</style>
