<script setup>
import { useEscapeKey, useLayerWhile } from '../composables/useEscapeKey.js'
import { notify, askText } from '../composables/askConfirm.js'
import { ref, computed } from 'vue'
import { useConfig, ROUTE } from '../composables/useConfig.js'
import { useRowSwipeActions } from '../composables/useRowSwipeActions.js'
import { useInventoryRows } from '../composables/useInventoryRows.js'
import { useGroupOpen } from '../composables/useGroupOpen.js'
import { useStuckBand } from '../composables/useStuckBand.js'
import { useTableKeyNav } from '../composables/useTableKeyNav.js'
import { useBulkPick } from '../composables/useBulkPick.js'
import { useTableMoney, fmtYen } from '../composables/useTableMoney.js'
import BulkPickSheet from './BulkPickSheet.vue'
import TableItemRow from './TableItemRow.vue'
import GroupBand from './GroupBand.vue'
import TableToolbar from './TableToolbar.vue'
import { showAxisAssign, axisAssignInitial } from '../composables/appMenuState.js'
import { itemImageUrl } from '../services/itemImages.js'
import ItemImageViewer from './ItemImageViewer.vue'
import SwipeDemo from './SwipeDemo.vue'

const { config: liveConfig, setAxisName } = useConfig()

const props = defineProps({
  inventory:        { type: Object,  required: true },
  filledCount:      { type: Number,  required: true },
  readOnly:         { type: Boolean, default: false },
  recountFlags:     { type: Object,  default: null },
  // 目立たせたい品目 { 品目名: true }。履歴で「複数人が変更した品目」を示すのに使う。
  // 入力の可否には影響しない（表示だけ）。
  highlightItems:   { type: Object,  default: null },
  categoryScope:    { type: String,  default: 'all' },
  typingMap:        { type: [Object, null], default: null },
  conflictLocked:   { type: [Set, null], default: null },   // 同時入力でロック中の品目（useSync の lockedIngredients）
  configSource:     { type: Object,  default: null },
  manualItems:      { type: Array,   default: () => [] },
  hiddenItems:      { type: Array,   default: () => [] }, // 手動で非表示にした品目名
  canManageList:    { type: Boolean, default: true },  // 並び替え/非表示/絞り込みの操作可否（ゲストは false）
  preview:          { type: Boolean, default: false }, // 品目マスタ確認用: 数量欄に振り分け先を表示・入力/進捗なし
  orderMap:         { type: [Object, null], default: null },  // 発注セッション: { 品目: { orderQty, by } } を行に表示
  orderNone:        { type: [Array, null], default: null },  // 発注セッション: 「発注なしで確定」した品目（0 と出す・入力済みに数える）
  orderMode:        { type: Boolean, default: false }, // 発注セッションか（発注チップ表示の切替）
  itemNotes:        { type: Object,  default: null },  // 品目の備考 { [item]: { text } }。品目名の下に1行出す
  carriedStock:     { type: [Object, null], default: null },  // 発注: 参考に持ち込んだ前回の棚卸 { [item]: { qty, unit } }（確認済みには数えない）
  // ── 入出庫（棚卸・発注と同じ一覧を使うための調整。既定はすべて従来動作 ──
  noteMap:          { type: Object,  default: null },  // { 品目: 補足文字列 } を行のヒント欄へ出す（理論在庫など）
  hideAmount:       { type: Boolean, default: false }, // 金額列を出さない（在庫金額ではない画面用）
  searchTerm:       { type: String,  default: '' },    // 品目名の絞り込み（空=絞り込みなし）
  // 親が持つ絞り込み条件（filters スロットと対で使う）。null = 内蔵フィルターを使う
  itemFilter:       { type: Function, default: null },
  // 棚卸の行を左右に払う（D-067）: 右＝あとで数える（swipe-later）・左＝0 を入れる（swipe-zero）。
  // 長押しでまとめて（先に操作を選び、品目を選んで bulk を出す・User 2026-12-05）も同じ条件。
  // 非表示は行の操作から外した（品目整理の「非表示」でまとめて扱う）
  swipeActions:     { type: Boolean, default: false },
  // 連続入力・進捗のヘッダー行を出さない（ホームの在庫。件数はチップで出す・User決定 2026-10-04）
  hideHeader:       { type: Boolean, default: false },
  // 表を親の高さいっぱいに広げ、枠の中だけでスクロールする（ホームの在庫。見出し行は上に残る・User 2026-10-04）
  fillHeight:       { type: Boolean, default: false },
  // 「N / M 件入力済み」を押せるようにする（ひとりの棚卸で自分の変更履歴を開く。☰ から移した）
  progressTappable: { type: Boolean, default: false },
  // グループの帯に「入力済み/件数」と進捗バーを出さず、件数だけにする（在庫タブ。
  // 数える画面ではないので、0/3 と出ると「数えていない」と読める・User 2026-11-13）
  hideProgress:     { type: Boolean, default: false },
  // グループの開閉を、同じタブの再読み込みをまたいで覚える鍵（棚卸・発注のセッションID）。
  // 数えている途中で読み込み直すと全部畳まれ、どこまで見ていたかを失っていた（User 2026-11-14）
  openStateKey:     { type: String,  default: '' },
})

const emit = defineEmits(['update', 'remove', 'tap', 'edit-item', 'delete-item', 'swipe-zero', 'swipe-later', 'bulk', 'progress-tap'])

const manualSet = computed(() => new Set(props.manualItems))
// リスト操作（並び替え・非表示・絞り込み）ができるか。ゲスト/読み取り専用は不可。
const canManage = computed(() => props.canManageList && !props.readOnly)

// 完了済み詳細では凍結スナップショットの config を使い、通常はライブ config を使う
const config = computed(() => props.configSource ?? liveConfig)


// ── 並べ替え / フィルター ─────────────────────────────────────────────────────
// 'route'（棚卸の導線・User決定 2026-10-30）| 'category' | 'axisA' | 'axisB'（名前の無い軸は 'order' に倒す）
// 導線があれば最初は導線の順（作った導線を使う側。無ければ今までどおりジャンル）
const hasRoute     = computed(() => (config.value.axisGroupsR ?? []).length > 0)
const sortMode     = ref(hasRoute.value ? 'route' : 'category')
const filterMode   = ref('all')       // 'all' | 'filled' | 'empty'

// 並べ替え軸の選択肢（軸名が設定されている汎用軸のみ追加）
const sortOpts = computed(() => {
  const opts = [
    ...(hasRoute.value ? [{ value: 'route', label: '導線' }] : []),
    { value: 'category', label: '分類' },
  ]
  const names = config.value.axisNames ?? ['', '']
  if (names[0]) opts.push({ value: 'axisA', label: names[0] })
  if (names[1]) opts.push({ value: 'axisB', label: names[1] })
  return opts
})

// 「並び替えを追加」ボタン（空きスロットがあり、編集可能なときだけ）
const canAddAxis = computed(() => {
  if (props.readOnly) return false
  const names = config.value.axisNames ?? ['', '']
  return !names[0] || !names[1]
})
async function onAddAxis() {
  const names = config.value.axisNames ?? ['', '']
  const idx = !names[0] ? 0 : (!names[1] ? 1 : -1)
  if (idx < 0) return
  const other = (names[idx === 0 ? 1 : 0] || '').trim()
  const name = await askText({
    title: '並び替えの名前', placeholder: '例：場所・仕入先', ok: '追加する',
    validate: v => (v === other ? 'その名前は既に使われています' : ''),
  })
  if (!name) return
  // もう一方の並び替えと同じ名前は付けられない（タブが見分けられなくなる）
  if (!setAxisName(idx, name)) { notify('その名前は既に使われています'); return }
  sortMode.value = idx === 0 ? 'axisA' : 'axisB'  // 追加した並び替えに切替
  axisAssignInitial.value = idx
  showAxisAssign.value = true                      // 振り分けページへ
}
// アクティブな自作並び替えタブの ✎ から振り分けページへ
function openAxisEdit(value) {
  axisAssignInitial.value = value === 'route' ? ROUTE : value === 'axisA' ? 0 : 1
  showAxisAssign.value = true
}

function selectSort(v) { sortMode.value = v }

// 未設定の軸を選んだ状態でも壊れないよう、実効モードにフォールバック
const _effectiveSort = computed(() => {
  const m = sortMode.value
  const names = config.value.axisNames ?? ['', '']
  if (m === 'axisA' && !names[0]) return 'order'
  if (m === 'axisB' && !names[1]) return 'order'
  if (m === 'route' && !hasRoute.value) return 'category'
  return m
})
const _isGroupedMode = computed(() => ['route', 'category', 'axisA', 'axisB'].includes(_effectiveSort.value))

// 行の組み立てと件数（composables/useInventoryRows.ts）
const {
  rows, visibleItemCount, scopedTotal, scopedFilled, hiddenSet,
  isSupply: _isSupply, isFilled: _isFilled, orderedZero: _orderedZero,
} = useInventoryRows(props, config, _effectiveSort, filterMode)

// グループの開閉（composables/useGroupOpen.ts）
const {
  toggleGroup, isGroupExpanded, revealItem, toggleAllGroups, hasAllExpanded, isRowVisible: _isRowVisible,
} = useGroupOpen({
  openStateKey: () => props.openStateKey, itemFilter: () => props.itemFilter,
  sortMode: _effectiveSort, grouped: _isGroupedMode, rows,
})

const filterOpts = computed(() => props.orderMode
  ? [
      { value: 'all',    label: 'すべて' },
      { value: 'filled', label: '確認済み' },
      { value: 'empty',  label: '未確認' },
    ]
  : [
      { value: 'all',    label: 'すべて' },
      { value: 'filled', label: '入力済み' },
      { value: 'empty',  label: '未入力' },
    ])

// ── 表の最大化（PCのブラウザのタブのように・User 2026-10-06）────────────────
// 見出し行の右端のボタンで、表だけを画面いっぱいに広げる／元に戻す。戻る操作・Esc でも戻る
const maxed = ref(false)
useLayerWhile(() => maxed.value, () => { maxed.value = false })
function onMaxKey(e) { if (e.key === 'Escape' && maxed.value) { e.stopPropagation(); maxed.value = false } }

// 開いているグループの帯を上に固定（composables/useStuckBand.ts）
const { scrollRef, theadH, stuck, onScrollStick, closeStuck } = useStuckBand({
  active: () => (props.fillHeight || maxed.value) && !props.preview && _isGroupedMode.value,
  rows, isGroupExpanded, toggleGroup,
})

// ── 価格・金額（composables/useTableMoney.ts）──────────────────────────────────
const { showAmount, showOrderBy, grandTotal, subtotal, orderUnit: _orderUnit } =
  useTableMoney(props, computed(() => config.value.prices), item => _isSupply(item))

// 商品コードは棚卸・発注どちらでも一覧に表示しない（視覚ノイズ）。
// データ自体は保持（バーコード照合／将来の発注送信で商品コードが必要になるため）。
const hasCodes = computed(() => false)

// 品目の画像（LINE のアイコンのような丸）。写真が1枚も無くても最初から「no image」の丸を出す
// （User 2026-10-03：写真を付けられることが一覧から分かるように）。画像はタップで大きく見る。
// 写真の割り当てを持たない一覧（完了済みの詳細・閲覧用・取込の確認）と preview では出さない。
const hasImages = computed(() => {
  if (props.preview) return false
  const m = config.value.images
  return !!m && typeof m === 'object' && !Array.isArray(m)
})
const imageUrlOf = (item, v = 't') => itemImageUrl(config.value.images?.[item], v)
const viewImage = ref(null)   // 大きく見ている品目

// 列数（[画像列 +] 商品コード列 + 品目列 + 数量列 [+ 金額列]）
const totalCols = computed(() => {
  let n = 2 // 品目 + 数量
  if (hasImages.value)  n++
  if (hasCodes.value)   n++
  if (showAmount.value) n++
  return n
})

// preview: 現在の並び替え軸で、その品目が振り分けられているグループ名（多ロケーションは複数）
function previewGroups(row) {
  const m = _effectiveSort.value
  if (m === 'route') return Array.isArray(row.tagR) ? row.tagR : []
  if (m === 'axisA') return Array.isArray(row.tagA) ? row.tagA : []
  if (m === 'axisB') return Array.isArray(row.tagB) ? row.tagB : []
  if (m === 'category') return row.category ? [row.category] : []
  return []
}

function rowClick(item) {
  if (props.preview) return
  if (consumeLongPressClick()) return                                     // 長押しの指を離したときの click
  if (consumeClick()) return                                                    // 直前がスワイプ操作
  if (bulk.value) { toggleBulk(item); return }                                   // まとめて選んでいる間は選ぶ・外す
  if (props.conflictLocked?.has(item)) return
  emit('tap', item)
}

// ── キーボードナビゲーション（composables/useTableKeyNav.ts）──
const { getVisibleItems, getNextVisibleItem, getPrevVisibleItem, onRowKeydown } = useTableKeyNav({
  rows, isRowVisible: _isRowVisible, activate: item => rowClick(item),
})

defineExpose({ getNextVisibleItem, getPrevVisibleItem, revealItem, getVisibleItems })


const pendingDelete = ref(null)  // 削除確認中の品目名

function requestDelete(item) { pendingDelete.value = item }
function cancelDelete()      { pendingDelete.value = null }
function confirmDelete(item) {
  pendingDelete.value = null
  emit('delete-item', item)
}

// ── 長押しでまとめて（棚卸だけ・User 2026-12-05・composables/useBulkPick.ts）──
const {
  bulkMenu, bulk, bulkVerb, lpStart: _lpStart, lpMove: _lpMove, lpEnd: _lpEnd, consumeLongPressClick,
  onRowContext, pickBulk, toggleBulk, runBulk,
} = useBulkPick({
  enabled: swipeEnabled,
  resetSwipe: () => resetSwipe(),
  run: payload => emit('bulk', payload),
})
// ── 行を左右に払う（棚卸だけ・D-067）──────────────────────────────────────────
const {
  swipeItem, swipeDragging, swipeSide, swipeShown, swipeReady,
  onRowTouchStart, onRowTouchMove, onRowTouchEnd, onRowTouchCancel, consumeClick, resetSwipe,
} = useRowSwipeActions({
  enabled: () => swipeEnabled() && !bulk.value,
  onLeft:  item => emit('swipe-zero', item),
  onRight: item => emit('swipe-later', item),
})
// 払う・長押しが使えるか
function swipeEnabled() { return props.swipeActions && !props.readOnly && !props.preview }   // 発注でも払える（左＝発注数 0・User 2026-12-07）

const swipeLabel = computed(() => {
  if (swipeSide.value === 'left') { const z = props.orderMode ? '発注 0' : '0'; return swipeReady.value ? `離すと ${z}` : z }
  const on = !!props.recountFlags?.[swipeItem.value]
  const t = on ? 'あとで を外す' : props.orderMode ? 'あとで' : 'あとで数える'
  return swipeReady.value ? `離すと${t}` : t
})


</script>

<template>
  <section
    class="inventory-section" :class="{ 'inv-preview': preview, fill: fillHeight || maxed, maxed }"
    :role="maxed ? 'dialog' : undefined" :aria-label="maxed ? '品目の表（最大化）' : undefined"
    @keydown="onMaxKey"
  >
    <!-- ヘッダー行（連続入力も進捗も出さない画面＝ホームの在庫では行ごと出さない） -->
    <div v-if="!hideHeader" class="section-header">
      <!-- 連続入力は常にON（User決定 2026-10-17・トグルは外した） -->
      <div></div>
      <div class="header-right">
        <!-- 進捗。入力画面以外（在庫の閲覧など）は親が差し替える -->
        <slot name="progress" :filled="scopedFilled" :total="scopedTotal">
          <button v-if="!preview && progressTappable" type="button" class="progress progress-tap" title="自分の変更履歴を見る" @click="emit('progress-tap')">
            <strong>{{ scopedFilled }}</strong> / {{ scopedTotal }} 件{{ orderMode ? '確認済み' : '入力済み' }}<span class="progress-more" aria-hidden="true">›</span>
          </button>
          <span v-else-if="!preview" class="progress">
            <strong>{{ scopedFilled }}</strong> / {{ scopedTotal }} 件{{ orderMode ? '確認済み' : '入力済み' }}
          </span>
        </slot>
      </div>
    </div>

    <!-- 並べ替え / フィルター ツールバー（TableToolbar.vue） -->
    <TableToolbar
      v-model:filter-mode="filterMode"
      :sort-opts="sortOpts" :sort-mode="sortMode" :can-edit="canManage" :can-add="canAddAxis && canManage"
      :filter-opts="filterOpts" :show-filters="!preview"
      @select-sort="selectSort" @edit-axis="openAxisEdit" @add-axis="onAddAxis"
    >
      <template v-if="$slots.filters" #filters><slot name="filters" /></template>
    </TableToolbar>

    <!-- テーブル（fillHeight のときはこの枠の中だけでスクロール） -->
    <div ref="scrollRef" class="inv-scroll" @scroll.passive="onScrollStick">
    <!-- 開いているジャンルの帯を、表の見出しのすぐ下に固定する（User決定 2026-10-17）。
         いま見ている（見出しの下へ隠れた）開いたグループの帯だけ。次の開いた帯が来たら押し上げて入れ替わる。
         押すとそのグループを閉じ、閉じた帯の位置へ戻る。枠の中でスクロールするとき（棚卸・発注）だけ -->
    <div v-if="stuck" class="stuck-wrap" :style="{ top: theadH + 'px' }">
      <div class="stuck-band" :style="{ transform: `translateY(${stuck.push}px)` }" role="button" tabindex="0"
        :aria-label="`${stuck.row.label}を閉じる`" @click="closeStuck" @keydown.enter.prevent="closeStuck">
        <GroupBand
          :label="stuck.row.label" :count="stuck.row.count" :filled="stuck.row.filled" expanded
          :count-only="hideProgress" :show-track="!hideProgress"
        />
      </div>
    </div>
    <table :class="['inv-table', { 'swipe-rows': swipeEnabled() }]">
      <thead>
        <!-- グループ表示のときは、この行をタップで全グループを開閉する。
             記号はグループ行と同じ ▶/▼ で、開いているかどうかも兼ねて示す。
             列は分けたまま（数量・金額の見出しを元の位置に残す）。
             キーボード・読み上げは「品目」のボタンが受ける（行を button にすると中の拡大ボタンと入れ子になる → axe） -->
        <tr
          :class="{ 'thead-toggle': _isGroupedMode }"
          @click="_isGroupedMode && toggleAllGroups()"
        >
          <th v-if="hasImages" class="th-avatar" aria-label="写真"></th>
          <th v-if="hasCodes" class="th-code">商品コード</th>
          <th class="th-name">
            <span class="th-name-in">
              <button
                v-if="_isGroupedMode" type="button" class="th-toggle"
                :aria-expanded="String(hasAllExpanded)"
                :aria-label="`品目をすべて${hasAllExpanded ? '閉じる' : '開く'}`"
              ><span class="th-arrow" aria-hidden="true">{{ hasAllExpanded ? '▼' : '▶' }}</span>品目</button>
              <span v-else>品目</span>
              <button
                v-if="!preview" type="button" class="th-max"
                :aria-label="maxed ? '表を元の大きさに戻す' : '表を画面いっぱいに広げる'"
                :title="maxed ? '元の大きさに戻す' : '画面いっぱいに広げる'"
                @click.stop="maxed = !maxed" @keydown.enter.stop @keydown.space.stop
              >
                <svg v-if="!maxed" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>
                <svg v-else width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/></svg>
              </button>
            </span>
          </th>
          <th class="th-qty" :class="{ 'th-qty-order': orderMode }">{{
            preview ? ($slots.qty ? '設定' : '分け先') : '数量' }}</th>
          <th v-if="showAmount" class="th-amount">金額</th>
        </tr>
      </thead>
      <tbody>
        <template v-for="(row, rowIdx) in rows" :key="row.type === 'group-header' ? `__g__${row.label}` : `${rowIdx}_${row.item}`">

          <!-- グループヘッダー行（クリックでアコーディオン開閉・ジャンル/五十音共通） -->
          <tr v-if="row.type === 'group-header'" class="group-header-row" :data-glabel="row.label" @click="toggleGroup(row)">
            <td :colspan="totalCols" class="group-header-cell">
              <GroupBand
                :label="row.label" :count="row.count" :filled="row.filled" :expanded="isGroupExpanded(row)"
                :count-only="preview || hideProgress" :show-track="!preview && !hideProgress"
              />
            </td>
          </tr>

          <!-- 品目行（展開中のみ表示・TableItemRow.vue。行の印と操作はここで付ける） -->
          <TableItemRow v-else
              v-show="_isRowVisible(row)"
              :class="{ filled: orderMode ? _isFilled(row.item) : row.entry !== null, 'read-only': readOnly, typing: typingMap?.[row.item], conflict: conflictLocked?.has(row.item), highlight: highlightItems?.[row.item], 'swipe-dragging': swipeDragging && swipeItem === row.item, 'swipe-on': swipeItem === row.item, 'bulk-on': !!bulk, picked: bulk?.picked.has(row.item) }"
              :tabindex="0"
              :data-item="row.item"
              class="item-row"
              @click="rowClick(row.item)"
              @keydown="onRowKeydown($event, row.item)"
              @touchstart.passive="onRowTouchStart($event, row.item); _lpStart($event, row.item)"
              @touchmove.passive="onRowTouchMove($event); _lpMove($event)"
              @touchend="onRowTouchEnd($event); _lpEnd()"
              @touchcancel="onRowTouchCancel(); _lpEnd()"
              @contextmenu="onRowContext($event, row.item)"
              :row="row" :preview="preview" :read-only="readOnly" :order-mode="orderMode"
              :has-images="hasImages" :image-url="hasImages ? imageUrlOf(row.item) : null" :has-codes="hasCodes"
              :show-amount="showAmount" :subtotal="showAmount ? subtotal(row) : null"
              :swiping="swipeItem === row.item && swipeShown" :swipe-side="swipeSide" :swipe-ready="swipeReady" :swipe-label="swipeLabel"
              :hidden="hiddenSet.has(row.item)" :recount="!!recountFlags?.[row.item]" :manual="manualSet.has(row.item)"
              :note="itemNotes?.[row.item]?.text || null" :confirming-delete="pendingDelete === row.item"
              :conflict="!!conflictLocked?.has(row.item)" :typing="typingMap?.[row.item] ?? null" :hint="noteMap?.[row.item]"
              :groups="preview ? previewGroups(row) : []"
              :order="orderMap?.[row.item]" :carried="carriedStock?.[row.item]"
              :ordered-zero="orderMode && !preview && _orderedZero(row.item)" :order-unit="orderMode && !preview ? _orderUnit(row) : ''" :show-order-by="showOrderBy"
              @view-image="viewImage = row.item" @edit-item="emit('edit-item', row.item)"
              @request-delete="requestDelete(row.item)" @confirm-delete="confirmDelete(row.item)" @cancel-delete="cancelDelete"
            >
              <template v-if="$slots.qty" #qty="{ row: r }"><slot name="qty" :row="r" /></template>
            </TableItemRow>

        </template>

        <!-- フィルター結果が0件のとき -->
        <tr v-if="visibleItemCount === 0" class="empty-row">
          <td :colspan="totalCols" class="empty-cell">
            <template v-if="config.order.length === 0">上のフォームから品目を追加してください</template>
            <template v-else-if="filterMode === 'filled'">{{ orderMode ? '確認済みの品目がありません' : '入力済みの品目がありません' }}</template>
            <template v-else-if="filterMode === 'empty'">{{ orderMode ? 'すべての品目を確認しました' : 'すべての品目が入力済みです' }}</template>
            <template v-else>品目がありません</template>
          </td>
        </tr>
      </tbody>

      <!-- 合計行（価格設定済みかつ在庫あり） -->
      <tfoot v-if="grandTotal != null">
        <tr class="total-row">
          <td :colspan="totalCols - 1" class="td-total-label">在庫合計</td>
          <td class="td-total-value">{{ fmtYen(grandTotal) }}</td>
        </tr>
      </tfoot>
    </table>
    </div>

    <!-- 長押しでまとめて: 先に何をするか選ぶ → 品目を押して選ぶ → 下の帯で決める -->
    <BulkPickSheet
      :menu-item="bulkMenu" :picking="bulk" :verb="bulkVerb"
      @pick="pickBulk" @close-menu="bulkMenu = null" @cancel="bulk = null" @run="runBulk"
    />

    <!-- 払う操作のお手本（端末ごとに1回・見せるだけ・User 2026-12-07） -->
    <SwipeDemo v-if="swipeEnabled() && rows.length" :key="orderMode ? 'o' : 'c'" :order="orderMode" />

    <!-- 写真を大きく見る -->
    <ItemImageViewer v-if="viewImage && config.images?.[viewImage]" :item="viewImage" :image-ref="config.images[viewImage]" @close="viewImage = null" />
  </section>
</template>

<style scoped>
/* 表は横いっぱいに（棚卸・発注・ホームで同じ・User 2026-10-01）。左右の余白は 6px だけ */
.inventory-section { padding: 0 6px; overflow-x: clip; }
.progress-tap { border: none; background: none; font: inherit; color: inherit; cursor: pointer; padding: 4px 2px; }
.progress-more { margin-left: 4px; color: var(--primary); font-weight: 800; }
/* 親の高さいっぱい：表の見出し行だけを上に残し、行は枠の中でスクロール */
.inventory-section.fill { flex: 1; min-height: 240px; display: flex; flex-direction: column; }
.inventory-section.fill .inv-scroll {
  flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain;
  /* 横には動かさない。払った行がはみ出すと横にスクロールできてしまい、ブラウザが指を取って払いが取り消され、表ごと横にずれた（User 2026-12-08 動画） */
  overflow-x: hidden; touch-action: pan-y;
  border-radius: 14px; background: var(--surface); box-shadow: var(--shadow); margin-bottom: 8px;
}
.inventory-section.fill .inv-table { overflow: visible; overflow-x: clip; box-shadow: none; border-radius: 0; }
.inventory-section.fill .inv-table thead th { position: sticky; top: 0; z-index: 2; background: var(--primary-deep); }
.inventory-section.inv-preview { padding: 0; }
/* 開いているジャンルの帯を見出しの下に固定（高さ0の箱を貼り付け、帯はその上に重ねる＝行を押し下げない） */
/* 帯の高さぶんの窓を貼り付け、行の上に重ねる（下の負の余白で行を押し下げない）。
   押し上げられた帯は窓の上端＝表の見出しの下端で切る（表の見出しの上へは出さない） */
.stuck-wrap { position: sticky; z-index: 3; height: 38px; margin-bottom: -38px; overflow: hidden; pointer-events: none; }
.stuck-wrap .stuck-band { pointer-events: auto; }
.stuck-band {
  position: absolute; left: 0; right: 0; top: 0;
  background: #f6fafb; border-left: 3px solid var(--primary); padding: 8px 14px 0;
  box-shadow: 0 2px 6px rgba(15, 23, 42, 0.12); cursor: pointer; user-select: none;
}
/* 最大化：表だけを画面いっぱいに（モーダル z-index:100 より下・ヘッダーやナビより上） */
.inventory-section.maxed {
  position: fixed; inset: 0; z-index: 90; background: var(--bg); min-height: 0;
  padding: calc(6px + env(safe-area-inset-top, 0px)) 6px calc(6px + env(safe-area-inset-bottom, 0px));
}
.inventory-section.maxed .inv-scroll { margin-bottom: 0; }
.th-name-in { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.th-max {
  flex: none; display: inline-flex; align-items: center; justify-content: center;
  width: 28px; height: 24px; margin: -4px -2px -4px 0; border: none; border-radius: 6px;
  background: rgba(255, 255, 255, .16); color: inherit; cursor: pointer;
}
.th-max:active { background: rgba(255, 255, 255, .3); }
.th-max:focus-visible { outline: 2px solid #fff; outline-offset: 1px; }

/* ── セクションヘッダー ── */
.section-header {
  display: flex;
  justify-content: space-between;
  align-items: center;
  padding: 14px 4px 10px;
}

.header-right {
  display: flex;
  align-items: center;
  gap: 12px;
}

.progress {
  font-size: 12px;
  color: var(--text-muted);
}

.progress strong {
  color: var(--primary);
  font-weight: 700;
}

/* ── テーブル ── */
.inv-table {
  width: 100%;
  border-collapse: collapse;
  background: var(--surface);
  border-radius: 14px;
  overflow: hidden;
  box-shadow: var(--shadow);
}

.inv-table thead tr {
  background: var(--primary-deep);
  color: white;
}

.inv-table th {
  padding: 11px 14px;
  text-align: left;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.04em;
}

/* グループ表示のヘッダーは全開閉ボタンを兼ねる。行そのものが操作対象と分かるようにする */
.inv-table thead tr.thead-toggle { cursor: pointer; user-select: none; }
.inv-table thead tr.thead-toggle:hover { background: var(--primary); }
.th-toggle { background: none; border: 0; padding: 0; margin: 0; color: inherit; font: inherit; cursor: pointer; }
.th-toggle:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
.th-arrow { display: inline-block; width: 14px; font-size: 10px; }

.th-code   { width: 76px; white-space: nowrap; }
.th-qty    { text-align: center; width: 86px; }
.th-amount { text-align: right;  width: 76px; padding-right: 12px; }

.inv-table tbody tr {
  border-bottom: 1px solid var(--border);
  transition: background 0.15s;
}

.inv-table tbody tr:last-child { border-bottom: none; }
.inv-table tbody tr.filled     { background: #f0fdf4; }

/* ── ジャンルヘッダー行 ── */
.group-header-row {
  background: #f6fafb !important;
  cursor: pointer;
  user-select: none;
}
.group-header-row:hover { background: var(--primary-weak) !important; }

.group-header-cell {
  padding: 8px 14px 0;
  border-left: 3px solid var(--primary);
}

/* ── 品目行タップ ── */
.item-row {
  cursor: pointer;
  -webkit-tap-highlight-color: rgba(59,130,246,0.1);
  position: relative;
  transition: transform 0.28s cubic-bezier(0.22, 0.61, 0.36, 1);
}
.item-row.swipe-dragging { transition: none; }   /* ドラッグ中は指に即追従 */
/* 位置は CSS 変数で（指が動くたびに表を描き直さない・User 2026-12-07「カクつく」） */
.item-row.swipe-on { transform: translateX(var(--sdx, 0px)); will-change: transform; }
/* 払える行では、ブラウザに横の動きを渡さない（表ごと横に動かない・User 2026-12-07） */
.inv-table.swipe-rows .item-row { touch-action: pan-y; }

/* 長押しでまとめて */
.item-row { -webkit-touch-callout: none; }
.item-row.bulk-on { cursor: pointer; }
.item-row.picked { background: #e3f2f6 !important; }
.item-row:active             { background: var(--primary-weak) !important; }
.item-row:focus              { outline: 2px solid var(--primary); outline-offset: -2px; background: var(--primary-weak) !important; }
.item-row:focus:not(:focus-visible) { outline: none; }
.item-row.read-only          { cursor: default; }
.item-row.read-only:active   { background: inherit !important; }
.item-row.typing             { background: #fefce8 !important; }
/* 複数人が変更した品目（履歴の調査用）。入力の可否には関係しないので色だけ変える */
.item-row.highlight          { background: #fff7ed; }
.item-row.conflict           { background: #fef2f2 !important; cursor: default; }

/* ── 商品コードセル ── */
.th-avatar { width: 44px; padding: 0; }

/* ── preview: 数量欄に振り分け先グループを表示 ── */
.inv-preview .th-qty { width: 168px; text-align: left; padding-left: 10px; }

.empty-row { background: white !important; }

.empty-cell {
  padding: 28px 20px;
  text-align: center;
  font-size: 14px;
  color: var(--text-muted);
}

/* ── 合計行 ── */
.total-row {
  background: #f0fdf4;
  border-top: 2px solid #86efac;
}

.td-total-label {
  padding: 10px 14px;
  font-size: 13px;
  font-weight: 700;
  color: var(--text-muted);
}

.td-total-value {
  padding: 10px 12px;
  font-size: 14px;
  font-weight: 700;
  color: var(--success);
  text-align: right;
}
.th-qty-order { width: 130px; }
.order-qty {
  display: inline-flex;
  flex-direction: column;
  align-items: flex-end;
  line-height: 1.2;
  min-width: 34px;
  flex-shrink: 0;
}
</style>
