<script setup lang="ts">
import { useLayerWhile } from '../composables/useEscapeKey.js'
import LineIcon from './LineIcon.vue'
import { ref, watch, nextTick, onUnmounted } from 'vue'
import CountOrderSheet from './CountOrderSheet.vue'
import { useConfig, AXIS_NAME_MAX } from '../composables/useConfig.js'
import { useHistory } from '../composables/useHistory.js'
import { useGroupWheel } from '../composables/useGroupWheel.js'
import { useAxisAssignFeedback } from '../composables/useAxisAssignFeedback.js'
import { useAxisChoice } from '../composables/useAxisChoice.js'
import { useAxisProgress } from '../composables/useAxisProgress.js'
import { useGhostClick } from '../composables/useGhostClick.js'
import { useAxisPoolFilter } from '../composables/useAxisPoolFilter.js'
import { useAxisRowActions } from '../composables/useAxisRowActions.js'
import { useAxisSheetOrder } from '../composables/useAxisSheetOrder.js'
import { useAxisCountOrder, REST_GROUP } from '../composables/useAxisCountOrder.js'
import { useAxisGroupEdit } from '../composables/useAxisGroupEdit.js'
import AxisAssignHead from './AxisAssignHead.vue'
import AxisAssignProgress from './AxisAssignProgress.vue'
import AxisGroupWheel from './AxisGroupWheel.vue'
import AxisItemPool from './AxisItemPool.vue'
import AxisAssignBars from './AxisAssignBars.vue'
import AxisAssignDialog from './AxisAssignDialog.vue'
import AxisAssignedSheet from './AxisAssignedSheet.vue'
import AxisGroupEditSheet from './AxisGroupEditSheet.vue'
import AxisPickMenu from './AxisPickMenu.vue'
import AxisRestSheet from './AxisRestSheet.vue'
import AxisRouteOrder from './AxisRouteOrder.vue'

const props = withDefaults(defineProps<{
  initialAxis?: number
  /** 「未振り分けのみ」で開く（導線に入っていない品目の知らせから） */
  startUnassigned?: boolean
}>(), { initialAxis: 0, startUnassigned: false })
const emit = defineEmits<{
  close: []
  'hide-item': [item: string]
  'unhide-item': [item: string]
  'hide-items': [items: string[]]
  'unhide-items': [items: string[]]
}>()

const {
  config, addAxisGroup, renameAxisGroup, removeAxisGroup, restoreAxisGroup,
  addItemToGroup, addItemsToGroup, removeItemFromGroup, setAxisGroupOrder, reorderAxisItems, axisItemSequence,
  setAxisName, clearAxis, setAxisItemOrder, axisLayoutSnapshot, restoreAxisLayout, applyCountPlaces,
  setRouteMore,
} = useConfig()
const { getSnapshots } = useHistory()

const reduceMotion = typeof matchMedia === 'function'
  && matchMedia('(prefers-reduced-motion: reduce)').matches

// ── 見ている分け方（導線・並び替え）とその中身、グループそのものの設定の欄（composables/useAxisChoice.ts）──
const {
  isRoute, G, namedAxes, activeAxis,
  axisPanel, axisDraft, axisErr, editingAxis, freeAxisSlot, genreCount,
  openAxisPanel, closeAxisPanel, saveAxis, dropAxis,
  axisName, otherAxis, defined, groups, itemGroups, hiddenSet, visibleOrder, groupCount,
} = useAxisChoice({ config, setAxisName, clearAxis, initialAxis: () => props.initialAxis })

// 画面下の一言（お知らせ・取り消し・導線の問い）と待ちのぐるぐる（composables/useAxisAssignFeedback.ts）
const {
  flash, flashItem, showFlash: _showFlash,
  undoState, offerUndo: _offerUndo, dismissUndo, runUndo,
  routeAsk, askRoute: _askRoute, clearRouteAsk,
  busy, withBusy, dispose: disposeFeedback,
} = useAxisAssignFeedback()

// 進み具合と、導線の「まだ他の場所にもある」（composables/useAxisProgress.ts）
const {
  routeMoreSet, isMore, moreCount, toggleMore, answerRoute, assignedCount, total, progressPct, allDone,
} = useAxisProgress({ config, setRouteMore, isRoute, itemGroups, visibleOrder, routeAsk, clearRouteAsk, showFlash: _showFlash })

// ── 分類先ホイール（縦回転）────────────────────────────────────
// 位置・慣性・帯と開いた形・指の操作は composables/useGroupWheel.ts、画面は AxisGroupWheel（REF-001）
const wheel = useGroupWheel({ groups, groupCount, reduceMotion, openAssigned, openAdd: opts => openAdd(opts) })
const {
  pos, slotCount, target, setWheelState, clampPos, clampIndex,
  freezeWheel, stopWheelAtNearest, onListPointerDown, onListCommit, noteCountOpened, isDragging, stopGlide, dispose: disposeWheel,
} = wheel
// 件数・＋追加を指で開いた直後に降ってくる click を1回だけ食べる（composables/useGhostClick.ts）
const { armGhostSwallow, disarmGhostSwallow, swallowGhostClick: swallowAssignedGhost, dispose: disposeGhost } = useGhostClick()
/**
 * 押した件数の分類先を中央に据えて、振り分け済みを開く。
 * 回さずに合わせるのは、開いた一覧と中央のカードが食い違わないようにするため。
 */
// 分類先管理（⚙）の件数チップから開く。件数を持っている場所が中身を開く入口、
// という約束をホイールと揃える。開いたシートの対象は中央のカードなので、
// 押した分類先をホイールの中央へ据えてから開く。
function openAssignedFor(name: string): void {
  const at = groups.value.indexOf(name)
  if (at < 0) return
  openAssigned(at)
}
function closeAssigned(): void {
  disarmGhostSwallow()
  sheetDrag.cleanup()
  sheetSorting.value = false
  exitTapOrder()
  showAssigned.value = false
}
// fromPointer: 指のタップ（pointerup）で開いたとき。その指の click が後から降ってくる
function openAssigned(slot: number | null, { fromPointer = false }: { fromPointer?: boolean } = {}): void {
  noteCountOpened()
  if (fromPointer) armGhostSwallow(); else disarmGhostSwallow()
  freezeWheel()
  // 押した数字の分類先を中央に据える。回さずに合わせるのは、開いた一覧と
  // 中央のカードが食い違わないようにするため。
  if (typeof slot === 'number' && Number.isFinite(slot) && slotCount.value > 1) pos.value = clampPos(slot)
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
// 画面（AxisItemPool）には、まとめて渡す
const pool = useAxisPoolFilter({
  config, hiddenSet, itemGroups, isMore, isRoute, snapshots: getSnapshots,
  startUnassigned: props.startUnassigned, onOnlyChange: () => resetSwipe(),
})
const { search, hiddenOnly, isUnmeasured, revealItem } = pool

// ── 品目の行の操作（タップで入れる・左スワイプで非表示・長押しで分類先を選ぶ。composables/useAxisRowActions.ts）──
const rows = useAxisRowActions({
  config, addItemToGroup, removeItemFromGroup, activeAxis, groups, groupCount, hiddenSet, hiddenOnly,
  itemGroups, G, isRoute, routeMoreSet, target, stopWheelAtNearest, setWheelState, isDragging, onListCommit,
  showFlash: _showFlash, offerUndo: _offerUndo, askRoute: _askRoute,
  emitHide: item => emit('hide-item', item), emitUnhide: item => emit('unhide-item', item),
})
const { hideDialogItem, confirmHideDialog, cancelHideDialog, resetSwipe } = rows.swipe
const { pickItem, pickStyle, recentGroups, pickOptions, closePick, choosePick, onPickBackdrop, cancelLongPress } = rows.pick

// ── 振り分け済みの確認（中央カードのカウントから開く）＋逆引き ─────────
// 件数を持っている場所が、そのまま中身を開く入口になる。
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
const poolEl = ref<InstanceType<typeof AxisItemPool> | null>(null)
const locateName = ref('')
let _locateT: ReturnType<typeof setTimeout> | undefined
function locate(item: string): void {
  showAssigned.value = false
  revealItem(item)
  locateName.value = item
  clearTimeout(_locateT)
  _locateT = setTimeout(() => { locateName.value = '' }, 1600)
  nextTick(() => poolEl.value?.scrollToItem(item))
}
watch(activeAxis, dismissUndo)

// ── 前回の棚卸の数えた順で並べる・まだ分けていない品目をまとめる（composables/useAxisCountOrder.ts）──
const moreOpen = ref(false)   // 見出しの ⋯（振り分け済みの店では、数えた順の並べ直しをここへ下げる）
const {
  countSource, countDate, countMode, axisHasAssignments, openCountOrder, countPreview,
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
function onSelectStart(e: Event): void {
  const t = e.target
  const el = t instanceof Element ? t : t instanceof Node ? t.parentElement : null
  if (el?.closest('input, textarea, [contenteditable="true"]')) return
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
  delTarget, cancelDelete, confirmDelete,
  editOpen, closeEdit,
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
  disposeGhost()
  clearTimeout(_locateT)
})
</script>

<template>
  <div :class="['af', 'pt-page', { route: isRoute }]" @selectstart="onSelectStart">
    <AxisAssignHead
      v-model:more-open="moreOpen" :is-route="isRoute" :axis-name="axisName" :word="G" :has-groups="groups.length > 0"
      :can-more="!!(axisName && countSource && axisHasAssignments)"
      @close="emit('close')" @edit-axis="openAxisPanel(activeAxis)" @count-order="openCountOrder"
    />

    <!-- 進捗バー -->
    <AxisAssignProgress
      :assigned="assignedCount" :total="total" :pct="progressPct" :all-done="allDone" :more-count="moreCount"
      :show-acts="!!axisName && !isRoute" :rest-count="restItems.length" :other-axis="otherAxis" :can-add-axis="freeAxisSlot >= 0"
      @open-rest="restOpen = true" @switch-axis="activeAxis = $event" @add-axis="openAxisPanel(-1)"
    />

    <!-- グループが1つも無いとき。ここで作れる（管理画面へ往復させない） -->
    <div v-if="namedAxes.length === 0" class="af-empty">
      <div class="af-empty-t">まず、まとめ方を1つ決めます</div>
      <p class="af-empty-n">
        「保管場所」「仕入先」のように、<b>品目を何でまとめるか</b>の名前です。
        決めたら、その中に分類先（冷蔵庫・常温棚…）を作って品目を入れていきます。
      </p>
      <button class="af-empty-go" @click="openAxisPanel(-1)"><LineIcon name="plus" /> グループを作る</button>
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
      <AxisGroupWheel :wheel="wheel" :edit="groupEdit" :groups="groups" :word="G" :reduce-motion="reduceMotion" />

      <!-- 導線: 入れる｜順番 -->
      <div v-if="isRoute && groups.length" class="af-modes" role="radiogroup" aria-label="入れる・順番">
        <button type="button" role="radio" :aria-checked="routeMode === 'put'" :class="{ on: routeMode === 'put' }" @click="setRouteMode('put')">入れる</button>
        <button type="button" role="radio" :aria-checked="routeMode === 'order'" :class="{ on: routeMode === 'order' }" @click="setRouteMode('order')">順番</button>
      </div>

      <!-- 導線の順番: 今の場所の品目だけ。押した順に番号・⋮⋮ を長押しで運ぶ -->
      <AxisRouteOrder v-if="isRoute && routeMode === 'order'" :order="sheetOrder" :target="target" />

      <template v-else>
      <!-- 品目プール（検索・絞り込み・一覧） -->
      <AxisItemPool
        ref="poolEl" :pool="pool" :rows="rows" :hidden-set="hiddenSet" :item-groups="itemGroups" :is-more="isMore"
        :target="target" :is-route="isRoute" :place-no="placeNo" :moved-marks="movedMarks" :flash-item="flashItem" :locate-name="locateName"
        @toggle-more="toggleMore" @list-down="onListPointerDown" @list-commit="onListCommit"
      />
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
      :mode="countMode" :seqs="countSource.seqs" :date="countDate"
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
.af.route { --primary: var(--accent); --primary-weak: #eff3fa; --primary-border: #c8d3ea; }
.af input, .af textarea { user-select: text; -webkit-user-select: text; -webkit-touch-callout: default; }

.af-empty { padding: 24px 16px; color: #587076; font-size: 13px; text-align: center; line-height: 1.6; }

.af-busy { position: fixed; inset: 0; z-index: 90; background: rgba(15, 23, 42, .25); display: grid; place-items: center; }
.af-busy-box { display: flex; align-items: center; gap: 10px; background: #fff; color: #12303a; border-radius: 14px; padding: 14px 18px; font-size: 14px; font-weight: 800; box-shadow: 0 10px 30px rgba(0, 0, 0, .2); }
.af-spin { width: 22px; height: 22px; border-radius: 50%; border: 3px solid #cde3e8; border-top-color: var(--primary, #2f3130); animation: af-spin .8s linear infinite; }
@keyframes af-spin { to { transform: rotate(360deg); } }

/* ── 分類先の一括編集 ─────────────────────────────────────────
   つまみ（⋮⋮）を掴んでいる間だけ行が動く。行そのものを掴ませると縦スクロールと
   取り合いになり、並べ替えのつもりが画面ごと流れる。 */
.af-empty-t { font-size: 16px; font-weight: 800; color: #12303a; margin-bottom: 6px; }
.af-empty-n { font-size: 12.5px; line-height: 1.65; color: #4c6a72; margin: 0 0 14px; }
.af-empty-n b { color: #12303a; }
.af-empty-go { border: none; background: var(--accent); color: var(--on-accent); border-radius: 11px;
  padding: 12px 20px; font-size: 14px; font-weight: 800; cursor: pointer; }
.af-empty-g { font-size: 11px; line-height: 1.6; color: #587076; margin: 14px 0 0; }

/* ── 確認・入力のダイアログ ──────────────────────────────────── */
.af-count-btn {
  flex: none; margin: 8px 12px 6px; min-height: 40px; border: 1px solid var(--primary-border, #c5c9c7); border-radius: 10px;
  background: var(--primary-weak, #f3f4f3); color: var(--primary, #2f3130); font-size: 13px; font-weight: 800; cursor: pointer;
}

/* ── 導線（User決定 2026-10-30）──────────────────────────────── */
.af-modes { flex: none; display: grid; grid-template-columns: 1fr 1fr; margin: 8px 12px 2px; border: 1.5px solid #c8d3ea; border-radius: 12px; overflow: hidden; }
.af-modes button { min-height: 40px; border: none; background: #fff; color: var(--accent); font-size: 14px; font-weight: 900; cursor: pointer; }
.af-modes button.on { background: var(--accent); color: #fff; }
</style>
