<script setup lang="ts">
/**
 * 品目・在庫（ホームの主役の1枚）。
 *
 * 一般的な在庫アプリは「品目の一覧」が主役で、そこに「＋」がある。pantopsでは品目は
 * データ管理の奥（設定済み品目一覧・確認専用）と、棚卸の画面の中にしか無く、1品目を
 * 足すにも棚卸を始める必要があった（User相談 2026-09-29・参考画面で合意）。
 *
 * - 一覧は棚卸・発注と同じ InventoryTable。数字は在庫＝理論在庫（直近の棚卸＋入庫−出庫・PROD-001 2026-11-25。v0.187.0 の「棚卸の数だけ」を置き換え）
 *   （仕入れの在庫タブと同じ計算＝composables/useStockView）。何を元にした数かを添える
 * - ここでは在庫数を書き換えない。数を変えるのは棚卸（実測）か入出庫の記録だけ
 *   （一覧で書き換えられると、見込みの根拠も発注の推奨も崩れる）
 * - 入庫の日付（期限・買った日）から、期限が近い・切れた品目を一覧に出す（User決定 2026-10-27）
 * - 右下の「＋」で1品目ずつ追加。行をタップすると品目シート（品目の情報・品目のカレンダー・入れる/減らすはテンキーへ）
 * - そのまま入出庫（User決定 2026-12-03）: 行の在庫の両側の＋−、数を押すとテンキー（StockQtySheet）。
 *   押しただけでは保存しない（下書き・端末に残す）。下の帯の「記録」で入庫・出庫として残す（services/stockAdjust.js）。
 *   入出庫の権限が無い人・棚卸の最中・要確認/非表示の絞り込みでは出さない
 */
import { registerRestorer } from '../composables/nav.js'
import { useLayerWhile } from '../composables/useEscapeKey.js'
import ModeTabs from './ModeTabs.vue'
import LineIcon from './LineIcon.vue'
import { ref, computed, onUnmounted } from 'vue'
import { can } from '../composables/useAuth.js'
import HelpTip from './HelpTip.vue'
import { useConfig } from '../composables/useConfig.js'
import { useStockView } from '../composables/useStockView.js'
import { completionBusy } from '../composables/useSession.js'
import InventoryTable from './InventoryTable.vue'
import ItemStockSheet from './ItemStockSheet.vue'
import { useMovements } from '../composables/useMovements.js'
import { saveMovementToD1 } from '../composables/useStore.js'
import ItemFormModal from './ItemFormModal.vue'
import DuplicateItemsSheet from './DuplicateItemsSheet.vue'
import { stockDatesOf, lastDateKind } from '../services/stockDates.js'
import StockQtySheet from './StockQtySheet.vue'
import { setQty, draftLabel } from '../services/stockAdjust.js'
import { packOf, breakdown } from '../services/packUnits.js'
import { reorderChoices } from '../services/reorderBulk.js'
import ReorderSheet from './ReorderSheet.vue'
import ReorderBulkSheet from './ReorderBulkSheet.vue'
import { useStockDraft } from '../composables/useStockDraft'
import { useStockFilter } from '../composables/useStockFilter'
import { useReorderMode } from '../composables/useReorderMode'
import { useItemFieldEdit } from '../composables/useItemFieldEdit'
import { useDuplicateMerge } from '../composables/useDuplicateMerge'
import { isRecord } from '../composables/configShape.js'

// embedded: ホーム（SessionListPage）の中に置くとき。見出しと戻るを出さず、上の段は #top スロットで差し込む
const props = withDefaults(defineProps<{
  embedded?: boolean
  stocktakeOpen?: boolean   // 棚卸の最中（中断中・まだ確かめられないときを含む）。品目シートの入出庫を止める
}>(), { embedded: false, stocktakeOpen: false })
const emit = defineEmits<{ back: [], openMaster: [], startSession: [] }>()

const { config, unhideItem, undoMerge, setItemPack, setReorderPoint, patchItem, updateConfigItem } = useConfig()
const {
  allItems, needsReorder, reorderCount, reorderSetCount, stockOf, remainForDatesOf, unitOf, basisLabel, baseShort, _snaps, _moves, dailyUseOf,
} = useStockView()
const { saveMovement, getAllMovements, voidMovement, restoreMovement, markMovementSynced } = useMovements()
// 品目シートの明細は、取り消した記録も「取り消し済み」として見せる
const allMoves = computed(() => getAllMovements())
async function _send(rec: unknown) {
  if (!isRecord(rec)) return
  if (await saveMovementToD1(rec)) markMovementSynced(rec.id)
}
// 取り消し・元に戻す（記録は消さずに印を付け外す。サーバーは保存と同じ経路で受け取る）
function onVoid(id: unknown) { if (!locked.value && !props.stocktakeOpen) _send(voidMovement(id)) }
function onRestore(id: unknown) { if (!locked.value && !props.stocktakeOpen) _send(restoreMovement(id)) }

// 完了の結果がサーバーで確定するまでは、品目・在庫の設定を変えない（User指示 2026-09-30）。
// 完了要求と端末の品目がずれた状態で確定させない＝完了は「確定するまで何も動かさない」
const locked = computed(() => completionBusy.value)

// ── 3つのモード（品目・在庫・User決定 2026-12-03・モック https://claude.ai/artifact/ERVVWA7oyY5iDQEtbYrzrT）──
// 在庫: 今の数（行を押すと品目の情報）／入出庫: ＋−・テンキー・下の帯で記録／発注点: 発注点のテンキー・まとめて。
// 表（分類の開け閉め・検索・絞り込み）はどのモードでも同じ。行の右に出すのはモードごとに1つ（横にはみ出さない）
const canMoveMode = computed(() => !locked.value && !props.stocktakeOpen && can('move'))
const canReorderMode = computed(() => !locked.value && can('orderSettings'))
const modes = computed(() => [
  { k: 'stock', label: '在庫' },
  ...(canMoveMode.value ? [{ k: 'move', label: '入出庫' }] : []),
  ...(canReorderMode.value ? [{ k: 'reorder', label: '発注点' }] : []),
])
// モードの色（入出庫は緑・発注点は橙。タブの線と文字）
const MODE_COLOR: Record<string, string> = { stock: '', move: '#15803d', reorder: '#b45309' }
const _mode = ref('stock')   // 開くといつも「在庫」（記録していない入出庫があれば「入出庫」）
const mode = computed({ get: () => (modes.value.some(m => m.k === _mode.value) ? _mode.value : 'stock'), set: v => { _mode.value = v } })
const canAdjust = computed(() => mode.value === 'move' && canMoveMode.value && activeFilter.value !== 'check')

const search = ref('')

// ── 絞り込み（要補充・期限・情報不足・重複かも）
// 重複の候補・統合（ITEM-001 I-5）。'' | 'list' | 品目名（その品目とまとめる相手を選ぶ）
const dupOpen = ref('')
const { filter, expiryMap, expiryText, chips, activeFilter, filterSel, itemFilter, checkLabel } = useStockFilter({
  config, allItems, moves: _moves, snaps: _snaps, remainForDatesOf, needsReorder, reorderCount, reorderSetCount,
  mode: () => mode.value, openDuplicates: () => { dupOpen.value = 'list' },
})

// ── そのまま入出庫（User決定 2026-12-03）
const {
  moveUnit, setMoveUnit, hasCaseItems, stepOfItem,
  draft, draftDate, draftNote, draftOrder, hasDraft, onStep, draftAfter, fmtDelta, deltaLabel, clearDraft,
  pendingOrder, importOrder, mdOf: _mdOf, flash, recMsg, recordDraft, undoRecord,
} = useStockDraft({
  config, allItems, moves: _moves, stockOf, unitOf, canMoveMode, canAdjust: () => canAdjust.value,
  toMoveMode: () => { mode.value = 'move' }, saveMovement, voidMovement, send: _send,
})
if (hasDraft.value) _mode.value = 'move'
const qtyOpen = ref<string | null>(null), qtyDir = ref('')   // テンキーを開いている品目・品目の情報の「入れる・減らす」から開いたときの向き
// 品目の情報の「入れる・減らす」: 情報を閉じて、その向きでテンキーを開く
function onAdjustFromSheet(dir: string) { const it = detailTarget.value; if (!it || !canMoveMode.value) return; detailTarget.value = null; mode.value = 'move'; qtyDir.value = dir; qtyOpen.value = it }
// ケース入数をその場で一度だけ決めた（D-050）
function onSetPack(p: Parameters<typeof setItemPack>[1]) { if (qtyOpen.value && can('item.edit')) setItemPack(qtyOpen.value, p) }
function onQtyConfirm(p: { qty: unknown, lotDate?: string, lotKind?: string }) { const item = qtyOpen.value; qtyOpen.value = null; qtyDir.value = ''; if (item) draft.value = setQty(draft.value, item, p.qty, p) }

// ── 重複をまとめたあと: 数秒「元に戻す」
const { mergeMsg, onMerged, undoMergeNow } = useDuplicateMerge({
  unhideItem, undoMerge, close: () => { dupOpen.value = ''; detailTarget.value = null },
})
function onMergeFrom(item: string) { form.value = null; dupOpen.value = item }
// 品目の詳細の前後（一覧に今見えている並び・InventoryTable が持つ）。User 2026-12-02
const tableRef = ref<{ getVisibleItems?: () => string[] } | null>(null)
const _visible = () => { void config.order.length; void search.value; void filter.value; return tableRef.value?.getVisibleItems?.() ?? [] }
function neighbor(item: string, d: number) {
  const list = _visible(), i = list.indexOf(item)
  return i < 0 ? null : (list[i + d] ?? null)
}
function positionOf(item: string) {
  const list = _visible(), i = list.indexOf(item)
  return i < 0 ? '' : `${i + 1} / ${list.length}`
}

// ── 発注点のモード
const { reorderOpen, reorderFromSheet, bulkOpen, reorderMsg, rpOf, onReorderSet, bulkGroups, onBulkApply } = useReorderMode({
  config, allItems, search, itemFilter, canReorder: canReorderMode, setReorderPoint, neighbor,
})

// サンプルの品目リスト（まだ自分のリストを持っていない）も「0件」として扱う。
// サンプルを在庫として並べると、自分の店の品目と区別がつかない
const isEmpty = computed(() => (config.order || []).length === 0 || !config.isCustom)
defineExpose({ reorderCount, importOrder, openAdd: () => openAdd(), showCheck: () => { filter.value = 'check' }, hasDraft: () => hasDraft.value, draftSize: () => Object.keys(draft.value).length, clearDraft,
  // 上に何か開いている（品目の情報・テンキーなど）
  hasOverlay: () => !!(detailTarget.value || qtyOpen.value || form.value || reorderOpen.value || bulkOpen.value || dupOpen.value) })

// ── シート ───────────────────────────────
const detailTarget = ref<string | null>(null)   // 品目シート
const form = ref<{ mode: string, item?: string | null } | null>(null)
function openAdd()  { if (!locked.value) form.value = { mode: 'add' } }
function openEdit() {
  if (locked.value) return
  form.value = { mode: 'edit', item: detailTarget.value }
}
function closeForm() { form.value = null }
const _blur = (e: Event) => { if (e.target instanceof HTMLElement) e.target.blur() }
const _numStr = (v: unknown) => (typeof v === 'number' || typeof v === 'string' ? v : null)   // 設定の値は外から来たので、数・文字だけ渡す
const { onField, originOf } = useItemFieldEdit({ config, detailTarget, locked, updateConfigItem, patchItem, say: msg => _flash(msg) })
function _flash(msg: string) {
  deletedMsg.value = msg
  clearTimeout(_delT); _delT = setTimeout(() => { deletedMsg.value = '' }, 2400)
}
// 品目を削除したら、シートも閉じて一言だけ知らせる
const deletedMsg = ref(''); let _delT: ReturnType<typeof setTimeout> | undefined
function onItemDeleted(name: string) {
  form.value = null; detailTarget.value = null
  deletedMsg.value = `「${name}」を削除しました`
  clearTimeout(_delT); _delT = setTimeout(() => { deletedMsg.value = '' }, 2600)
}
onUnmounted(() => clearTimeout(_delT))
// 端末の戻る操作は、ページを閉じる前に上のシートから閉じる（既存の段に乗せる）
useLayerWhile(() => detailTarget.value, () => { detailTarget.value = null }, { key: () => `item:${detailTarget.value}` })
onUnmounted(registerRestorer('item', name => { if (typeof name === 'string' && name && allItems.value.includes(name)) detailTarget.value = name }))
useLayerWhile(() => form.value, () => closeForm())
useLayerWhile(() => dupOpen.value, () => { dupOpen.value = '' })
useLayerWhile(() => qtyOpen.value, () => { qtyOpen.value = null })
useLayerWhile(() => reorderOpen.value, () => { reorderOpen.value = null })
useLayerWhile(() => bulkOpen.value, () => { bulkOpen.value = false })
</script>

<template>
  <div :class="['sp', `m-${mode}`, { embedded }]">
    <header v-if="!embedded" class="sp-header">
      <button class="sp-back" @click="emit('back')"><LineIcon name="left" /> 戻る</button>
      <span class="sp-title"><LineIcon name="box" tone /> 品目・在庫</span>
    </header>

    <slot name="top" :empty="isEmpty" />

    <div v-if="locked" class="sp-locked" role="status">
      <LineIcon name="hourglass" /> 棚卸・発注の完了をサーバーで確認しています。確定するまで品目の追加・変更はできません。
    </div>

    <!-- 品目が0件：一覧の代わりに、登録の入口を大きく出す -->
    <div v-if="isEmpty" class="sp-empty">
      <div class="sp-empty-ico"><LineIcon name="box" tone /></div>
      <div class="sp-empty-title">{{ can('item.add') || can('item.admin') ? '最初の品目を追加' : '品目はまだありません' }}</div>
      <p v-if="can('item.add') || can('item.admin')" class="sp-empty-sub">在庫を数える品目を登録します</p>
      <button v-if="can('item.add')" class="sp-btn pri" type="button" @click="openAdd"><LineIcon name="plus" /> 1つずつ追加</button>
      <!-- ファイルは押したその場でファイル選択を開く（管理へ移さない）。棚卸しながら登録も同じ大きさのカードに（2026-10-14） -->
      <button v-if="can('item.admin')" class="sp-btn sec" type="button" @click="emit('openMaster')"><LineIcon name="file" tone /> ファイルからまとめて取込</button>
      <button v-if="can('stock.start')" class="sp-btn sec" type="button" @click="emit('startSession')"><LineIcon name="users" tone /> 棚卸をしながら登録する</button>
    </div>

    <div v-else class="sp-body">
      <ModeTabs v-if="modes.length > 1" v-model="mode" :class="['sp-modes', mode]" label="モード" :tabs="modes" :color="MODE_COLOR[mode]" />
      <input v-model="search" type="text" class="sp-search" placeholder="品目名で絞り込み" enterkeyhint="search" @keydown.enter="_blur" />
      <!-- 絞り込みとモードごとの道具を1行に（高さ固定）。モードを替えても表の位置が動かない（User 2026-12-04） -->
      <div class="sp-tools">
        <select v-model="filterSel" :class="['sp-filter', { on: !!activeFilter }]" aria-label="絞り込み">
          <option value="">すべての品目（{{ allItems.length }}）</option>
          <option v-for="c in chips" :key="c.key" :value="c.key">{{ c.key === 'dup' ? `${c.label}（${c.n}組）を見る` : `${c.label}（${c.n}）` }}</option>
        </select>
        <div v-if="mode === 'move' && hasCaseItems" class="sp-unit" role="group" aria-label="＋−で動く数">
          <button type="button" :class="{ on: moveUnit === 'unit' }" :aria-pressed="moveUnit === 'unit'" @click="setMoveUnit('unit')">1つずつ</button>
          <button type="button" :class="{ on: moveUnit === 'case' }" :aria-pressed="moveUnit === 'case'" @click="setMoveUnit('case')">ケースずつ</button>
        </div>
        <button v-else-if="mode === 'reorder'" type="button" class="sp-bulk" @click="bulkOpen = true">まとめて</button>
        <!-- 説明は「?」で開く（UI-006）。絞り込み中はその説明 -->
        <HelpTip class="sp-help" label="この数字とは">
          <template v-if="mode === 'reorder'">在庫がこの数を下回ると「要補充」になります。「確定して次へ」で続けて入れられ、「まとめて」で分類ごとに同じ数・使う量の◯日分を入れられます。</template>
          <template v-else-if="mode === 'move'">＋−は押しただけでは保存しません。下の「記録」で入庫・出庫として残ります。「ケースずつ」にすると、ケース入数のある品目は＋−が1ケースずつ動きます（青）。</template>
          <template v-else-if="activeFilter === 'low'">発注点を設定した {{ reorderSetCount }}品目のうち、在庫が発注点以下の品目です。</template>
          <template v-else-if="activeFilter === 'exp'">入庫のときに入れた期限が3日以内・切れた品目です。残りは古い入庫から使ったとみなして出しています。</template>
          <template v-else-if="activeFilter === 'check'">空欄のある品目・しばらく数えていない品目です。行を押して品目シートの「直す」で埋めると、一覧から外れます。</template>
          <template v-else>数字は<b>棚卸の数に入庫・出庫を足し引きした数</b>です。使った分は出庫で減らします。</template>
        </HelpTip>
      </div>

      <!-- 発注から入庫（まだ入庫していない発注・D-050） -->
      <button v-if="pendingOrder" type="button" class="sp-ord" @click="importOrder(pendingOrder)">
        <span>{{ _mdOf(pendingOrder.date) }} の発注{{ pendingOrder.supplier ? `（${pendingOrder.supplier}）` : '' }}を入庫にする</span><b>入れる <LineIcon name="right" /></b>
      </button>
      <p v-if="draftOrder && hasDraft" class="sp-ordon">{{ draftOrder.label }} の発注から入れています（記録すると入庫済みになります）</p>

      <InventoryTable
        ref="tableRef"
        :inventory="{}"
        :filled-count="0"
        :search-term="search"
        :item-filter="itemFilter"
        :can-manage-list="false"
        :hidden-items="config.hiddenItems ?? []"
        hide-amount
        hide-header
        hide-progress
        fill-height
        @tap="item => (mode === 'reorder' ? (reorderOpen = item) : (detailTarget = item))"
      >
        <template #qty="{ row }">
          <!-- 数の箱は3つのモードで同じ大きさ・同じ位置（User 2026-12-05）。
               左右の − ＋ の場所は入出庫でないときも空けておく（モードを替えても箱が動かない） -->
          <div :class="['sp-adj', { on: canAdjust }]">
          <template v-if="mode === 'reorder' && activeFilter !== 'check'">
            <span class="sp-pm ph" aria-hidden="true"></span>
            <!-- 発注点のモード: 上に今の数、下に発注点（未設定は点線）。押すとテンキー -->
            <button type="button" :class="['sp-cell', 'rp', { none: rpOf(row.item) == null, low: needsReorder(row.item) }]" :aria-label="`${row.item}の発注点`" @click.stop="reorderOpen = row.item">
              <span class="sp-cell-basis">{{ stockOf(row.item) != null ? `今 ${stockOf(row.item)}` : '発注点' }}</span>
              <span class="sp-cell-val">{{ rpOf(row.item) ?? '—' }}</span>
            </button>
            <span class="sp-pm ph" aria-hidden="true"></span>
          </template>
          <template v-else-if="activeFilter === 'check'">
            <span class="sp-pm ph" aria-hidden="true"></span>
            <div class="sp-cell chk"><span class="sp-cell-why">{{ checkLabel(row.item) }}</span></div>
            <span class="sp-pm ph" aria-hidden="true"></span>
          </template>
          <template v-else>
            <span v-if="!canAdjust" class="sp-pm ph" aria-hidden="true"></span>
            <button v-if="canAdjust" type="button" :class="['sp-pm', 'm', { case: stepOfItem(row.item) > 1 }]" :aria-label="`${row.item}を${stepOfItem(row.item)}減らす`" @click.stop="onStep(row.item, -1)"><LineIcon name="minus" /></button>
            <component
              :is="canAdjust ? 'button' : 'div'" :type="canAdjust ? 'button' : undefined"
              :aria-label="canAdjust ? `${row.item}の数を入れる` : undefined"
              :class="['sp-cell', { low: needsReorder(row.item), none: stockOf(row.item) == null && !draft[row.item], [`exp-${expiryMap.get(row.item)?.level}`]: expiryMap.has(row.item),
                         'd-in': (draft[row.item]?.qty ?? 0) > 0, 'd-out': (draft[row.item]?.qty ?? 0) < 0, 'f-in': flash[row.item] === 'in', 'f-out': flash[row.item] === 'out' }]"
              @click.stop="canAdjust ? (qtyOpen = row.item) : (detailTarget = row.item)"
            >
              <span v-if="draft[row.item]" class="sp-cell-basis d">{{ deltaLabel(row.item, draft[row.item]?.qty ?? 0) }}<template v-if="draft[row.item]?.lotKind === 'exp'"> ・ 期限 {{ draft[row.item]?.lotDate?.slice(5).replace('-', '/') }}</template></span>
              <span v-else class="sp-cell-basis">{{ expiryMap.has(row.item) ? expiryText(row.item) : needsReorder(row.item) ? `要補充 ・ 発注点 ${config.reorderPoints?.[row.item]}` : (breakdown(stockOf(row.item), packOf(row.item, config)) || baseShort(row.item) || '棚卸なし') }}</span>
              <span class="sp-cell-val">
                <template v-if="draft[row.item] && draftAfter(row.item) != null">{{ draftAfter(row.item) }}<span class="qty-unit">{{ unitOf(row.item) }}</span></template>
                <template v-else-if="draft[row.item]">{{ fmtDelta(draft[row.item]?.qty ?? 0) }}<span class="qty-unit">{{ unitOf(row.item) }}</span></template>
                <template v-else-if="stockOf(row.item) != null">{{ stockOf(row.item) }}<span class="qty-unit">{{ unitOf(row.item) }}</span></template>
                <template v-else>—</template>
              </span>
            </component>
            <button v-if="canAdjust" type="button" :class="['sp-pm', 'p', { case: stepOfItem(row.item) > 1 }]" :aria-label="`${row.item}を${stepOfItem(row.item)}入れる`" @click.stop="onStep(row.item, 1)"><LineIcon name="plus" /></button>
            <span v-else class="sp-pm ph" aria-hidden="true"></span>
          </template>
          </div>
        </template>
        <template #filters><span></span></template>
      </InventoryTable>

      <button v-if="!locked && !hasDraft && can('item.add')" class="app-fab sp-fab" type="button" aria-label="品目を追加" @click="openAdd"><LineIcon name="plus" size="28" stroke="2.4" /></button>

      <!-- そのまま入出庫の帯: 記録するまで保存しない（User決定 2026-12-03） -->
      <div v-if="hasDraft && canMoveMode" class="sp-bar" role="region" aria-label="入出庫の記録">
        <div class="sp-bar-r">
          <input v-model="draftDate" type="date" class="sp-bar-in date" aria-label="日付" />
          <input v-model="draftNote" type="text" maxlength="60" class="sp-bar-in" placeholder="メモ（任意）例: 火曜の納品分" aria-label="メモ" />
        </div>
        <div class="sp-bar-r">
          <button type="button" class="sp-bar-x" @click="clearDraft">やめる</button>
          <button type="button" class="sp-bar-go" @click="recordDraft">記録（{{ draftLabel(draft) }}）</button>
        </div>
      </div>
      <div v-if="reorderMsg" class="sp-rec" role="status"><span>{{ reorderMsg }}</span></div>
      <div v-if="recMsg" class="sp-rec" role="status"><span>{{ recMsg.text }}</span><button type="button" @click="undoRecord">元に戻す</button></div>
    </div>

    <ReorderSheet
      v-if="reorderOpen"
      :item="reorderOpen" :unit="unitOf(reorderOpen)" :stock="stockOf(reorderOpen)" :current="rpOf(reorderOpen)"
      :choices="reorderChoices(dailyUseOf(reorderOpen) ?? 0, packOf(reorderOpen, config).caseSize)" :daily="dailyUseOf(reorderOpen)"
      :next="reorderFromSheet ? '' : (neighbor(reorderOpen, 1) ?? '')"
      @set="onReorderSet" @close="reorderOpen = null; reorderFromSheet = false"
    />
    <ReorderBulkSheet
      v-if="bulkOpen && bulkGroups.length"
      :groups="bulkGroups" :current="Object.fromEntries(Object.entries(config.reorderPoints ?? {}).map(([k, v]) => [k, typeof v === 'number' ? v : null]))" :daily-of="dailyUseOf" :unit-of="unitOf"
      @apply="onBulkApply" @close="bulkOpen = false"
    />
    <StockQtySheet
      v-if="qtyOpen"
      :item="qtyOpen" :unit="unitOf(qtyOpen)" :stock="stockOf(qtyOpen)" :current="draft[qtyOpen] ?? null"
      :pack="packOf(qtyOpen, config)" :can-set-pack="can('item.edit')" :date-kind="lastDateKind(qtyOpen, _moves)"
      :initial-dir="qtyDir"
      @confirm="onQtyConfirm" @cancel="qtyOpen = null; qtyDir = ''" @set-pack="onSetPack"
    />

    <ItemStockSheet
      v-if="detailTarget && !form"
      :item="detailTarget"
      :unit="unitOf(detailTarget)"
      :counted="stockOf(detailTarget)"
      :basis="basisLabel(detailTarget)"
      :lot="_numStr(config.lotSizes?.[detailTarget])"
      :price="_numStr(config.prices?.[detailTarget])"
      :category="String(config.categories?.[detailTarget] ?? '')"
      :code="String(config.codes?.[detailTarget] ?? '')"
      :image-ref="String(config.images?.[detailTarget] ?? '')"
      :movements="allMoves"
      :snapshots="_snaps"
      :editable="!locked && can('item.edit')"
      :stocktake-open="stocktakeOpen"
      :origin="originOf(detailTarget)"
      :dates="stockDatesOf(detailTarget, _moves, remainForDatesOf(detailTarget))"
      :can-prev="!!neighbor(detailTarget, -1)"
      :can-next="!!neighbor(detailTarget, 1)"
      :position="positionOf(detailTarget)"
      :date-kind="lastDateKind(detailTarget, _moves)"
      :can-move="canMoveMode"
      :reorder="rpOf(detailTarget)"
      :can-reorder="canReorderMode"
      @prev="detailTarget = neighbor(detailTarget, -1) || detailTarget"
      @next="detailTarget = neighbor(detailTarget, 1) || detailTarget"
      @reorder="reorderFromSheet = true; reorderOpen = detailTarget"
      @adjust="onAdjustFromSheet"
      @void="onVoid"
      @restore="onRestore"
      @edit="openEdit"
      @field="onField"
      @close="detailTarget = null"
    />


    <ItemFormModal
      v-if="form"
      :mode="form.mode"
      :item="form.item || ''"
      @saved="closeForm"
      @close="closeForm"
      @deleted="onItemDeleted"
      @merge="onMergeFrom"
    />
    <DuplicateItemsSheet
      v-if="dupOpen"
      :start="dupOpen === 'list' ? '' : dupOpen"
      :stock-of="stockOf" :base-short="baseShort" :unit-of="unitOf" :snaps="_snaps" :moves="_moves"
      @close="dupOpen = ''"
      @merged="onMerged"
    />
    <Teleport to="body">
      <Transition name="toast">
        <div v-if="deletedMsg" class="toast" data-type="success" role="status">{{ deletedMsg }}</div>
      </Transition>
      <Transition name="toast">
        <div v-if="mergeMsg" class="toast sp-merge-toast" data-type="success" role="status">
          <span>{{ mergeMsg.text }}</span><button type="button" @click="undoMergeNow">元に戻す</button>
        </div>
      </Transition>
    </Teleport>
  </div>
</template>

<style scoped>
/* ホームでは枠（.home-panels）の高さいっぱい。上の段・検索・チップは固定で、表だけが枠の中でスクロール */
.sp.embedded { min-height: 0; padding-bottom: 0; height: 100%; flex: 1 1 auto !important; display: flex; flex-direction: column; }
.sp.embedded > .sp-body { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow-y: auto; }
/* ホームでは下部ナビの上に出す */
.sp-locked { margin: 0 12px 8px; padding: 9px 12px; border-radius: 10px; background: #fff7ed; border: 1px solid #fed7aa; color: #9a3412; font-size: 12.5px; font-weight: 700; line-height: 1.5; }

.sp { min-height: 100vh; background: var(--bg, #edf5f7); padding-bottom: 96px; }
.sp-header {
  position: sticky; top: 0; z-index: 2; display: flex; align-items: center; gap: 10px;
  padding: 12px 14px; background: #fff; border-bottom: 1px solid #d6e6ea;
}
.sp-back { border: none; background: none; color: var(--primary, #2f3130); font-size: 14px; font-weight: 700; cursor: pointer; padding: 4px 2px; }
.sp-title { font-size: 16px; font-weight: 800; color: #12303a; }
.sp-body { padding: 12px 0 0; }
.sp-body > .sp-search { margin-left: 12px; margin-right: 12px; width: calc(100% - 24px); }
/* 表の左右の余白は InventoryTable 側（6px） */
.sp-search { width: 100%; box-sizing: border-box; border: 1.5px solid #d6e6ea; border-radius: 10px; padding: 10px 12px; font-size: 14px; margin-bottom: 6px; background: #fff; }
.sp-search:focus { outline: none; border-color: #587076; }

.sp-help { margin-left: auto; align-self: center; padding-left: 2px; color: #64748b; }
.sp-cell.chk { border-color: #fcd34d; background: #fffbeb; justify-content: center; }
.sp-cell-why { font-size: 10.5px; font-weight: 700; color: #a16207; line-height: 1.25; text-align: center; white-space: normal; overflow: hidden; display: -webkit-box; -webkit-line-clamp: 2; -webkit-box-orient: vertical; }

/* 数量セル：数字に「何を元にした数か」を添える（素の数字だと実測か見込みか分からない） */
.sp-cell {
  /* 大きさは固定（中身で伸び縮みしない）。一番長い添え書き（要補充・期限）に合わせた幅 */
  flex: none; box-sizing: border-box; width: 88px; height: 42px;
  display: inline-flex; flex-direction: column; align-items: center; justify-content: center;
  border: 1.5px solid var(--border, #d6e6ea); border-radius: 8px; padding: 2px 4px; background: #f6fafb;
}
.sp-cell-basis { max-width: 100%; overflow: hidden; text-overflow: ellipsis; font-size: 9.5px; font-weight: 700; color: #587076; line-height: 1.2; white-space: nowrap; }
.sp-cell-val { max-width: 100%; overflow: hidden; text-overflow: ellipsis; font-size: 16px; font-weight: 800; color: #1f3d45; white-space: nowrap; font-variant-numeric: tabular-nums; }
.sp-cell.rp { border-color: #f59e0b; background: #fffbeb; font: inherit; cursor: pointer; }
.sp-cell.rp .sp-cell-val { color: #b45309; font-weight: 900; }
.sp-cell.rp.none { border-style: dashed; border-color: #cbd5e1; background: #fff; }
.sp-cell.rp.none .sp-cell-val { color: #cbd5e1; }
.sp-cell.rp.low { border-color: #fdba74; background: #fff7ed; }
.sp-cell.rp.low .sp-cell-val { color: #c2410c; }
.sp-pm.ph { visibility: hidden; pointer-events: none; }
.sp-cell.low { border-color: #fdba74; background: #fff7ed; }
.sp-cell.low .sp-cell-basis, .sp-cell.low .sp-cell-val { color: #c2410c; }
.sp-cell.none .sp-cell-val { color: #bfd6dc; }
/* 3つのモード（品目・在庫・User決定 2026-12-03） */
.sp-tools { display: flex; align-items: center; gap: 6px; min-height: 40px; margin: 0 12px 6px; }
.sp-filter { flex: 1; min-width: 0; max-width: 220px; min-height: 36px; border: 1.5px solid #d6e6ea; border-radius: 10px; padding: 0 8px; font: inherit; font-size: 13px; font-weight: 800; color: #4c6a72; background: #fff; }
.sp-filter.on { border-color: #2f3130; color: #2f3130; background: #f3f4f3; }
.sp-tools .sp-help { margin-left: auto; }
.sp-unit { flex: none; display: flex; gap: 2px; padding: 2px; border-radius: 9px; background: #eef4f6; }
.sp-pm.case { background: #dbeafe; color: #1d4ed8; }
.sp-unit button { border: none; background: none; border-radius: 7px; padding: 6px 9px; font: inherit; font-size: 12px; font-weight: 800; color: #4c6a72; cursor: pointer; white-space: nowrap; }
.sp-unit button.on { background: #fff; color: var(--primary); box-shadow: 0 1px 2px rgba(0,0,0,.1); }
.sp-bulk { flex: none; border: 1.5px solid #f59e0b; background: #fff; color: #b45309; border-radius: 999px; padding: 4px 12px; font: inherit; font-size: 12px; font-weight: 900; cursor: pointer; }
/* 入出庫のモードは行の右に ＋ 数 − が並ぶ。狭いスマホ（375px）ではみ出さないよう、数の枠と余白を詰める */
.sp :deep(.td-qty) { padding-left: 4px; padding-right: 6px; }
/* そのまま入出庫（User決定 2026-12-03） */
.sp-adj { display: flex; align-items: center; justify-content: flex-end; gap: 3px; }
.sp-adj > button.sp-cell { font: inherit; cursor: pointer; }
.sp-pm { flex: none; width: 28px; height: 30px; border-radius: 9px; border: none; background: #eef4f6; color: #587076; font: inherit; font-size: 17px; font-weight: 900; line-height: 1; cursor: pointer; padding: 0; -webkit-tap-highlight-color: transparent; }
.sp-pm:active { transform: scale(.94); }
.sp-pm.p:active, .sp-adj:has(.d-in) .sp-pm.p { background: #dcfce7; color: #15803d; }
.sp-pm.m:active, .sp-adj:has(.d-out) .sp-pm.m { background: #fee2e2; color: #b91c1c; }
.sp-cell.d-in { border-color: #16a34a; background: #f0fdf4; }
.sp-cell.d-in .sp-cell-basis, .sp-cell.d-in .sp-cell-val { color: #15803d; }
.sp-cell.d-out { border-color: #dc2626; background: #fef2f2; }
.sp-cell.d-out .sp-cell-basis, .sp-cell.d-out .sp-cell-val { color: #b91c1c; }
.sp-cell-basis.d { font-weight: 900; }
.sp-cell.f-in { background: #dcfce7; transition: background .6s; }
.sp-cell.f-out { background: #fee2e2; transition: background .6s; }
.sp-ord { display: flex; align-items: center; gap: 8px; width: 100%; margin: 6px 0 2px; padding: 10px 12px; border: 1.5px dashed #86efac; border-radius: 12px; background: #f0fdf4; color: #166534; font: inherit; font-size: 13px; font-weight: 800; text-align: left; cursor: pointer; }
.sp-ord span { flex: 1; min-width: 0; }
.sp-ord b { flex: none; color: #15803d; }
.sp-ordon { margin: 6px 2px 0; font-size: 12px; font-weight: 700; color: #166534; }
.sp-bar { position: fixed; left: 0; right: auto; width: 100vw; max-width: 100vw; box-sizing: border-box; bottom: 0; z-index: 30; display: grid; gap: 6px; padding: 8px 12px calc(10px + env(safe-area-inset-bottom, 0px)); background: #fff; border-top: 1px solid #d6e6ea; box-shadow: 0 -6px 18px rgba(6,34,43,.08); }
.sp-bar { grid-template-columns: minmax(0, 1fr); }
.sp-bar-r { display: flex; gap: 6px; min-width: 0; }
.sp-bar-r > * { min-width: 0; }
.sp-bar-in { flex: 1; min-width: 0; min-height: 38px; border: 1.5px solid #d6e6ea; border-radius: 10px; padding: 0 10px; font: inherit; font-size: 14px; background: #f6fafb; color: #12303a; }
.sp-bar-in.date { flex: none; width: 132px; min-width: 0; padding: 0 6px; }
.sp-bar-x { flex: none; min-height: 44px; border: 1.5px solid #d6e6ea; border-radius: 11px; background: #fff; padding: 0 14px; font: inherit; font-weight: 800; color: #4c6a72; cursor: pointer; }
.sp-bar-go { flex: 1; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; min-height: 44px; border: none; border-radius: 11px; background: var(--accent); color: var(--on-accent); font: inherit; font-size: 15px; font-weight: 900; cursor: pointer; }
.sp-rec { position: fixed; left: 50%; bottom: calc(24px + env(safe-area-inset-bottom, 0px)); transform: translateX(-50%); z-index: 31; display: flex; align-items: center; gap: 12px; width: max-content; max-width: calc(100vw - 24px); padding: 10px 10px 10px 16px; border-radius: 14px; background: var(--primary); color: #fff; font-size: 13.5px; font-weight: 700; box-shadow: 0 8px 24px rgba(0,0,0,.25); }
.sp-rec button { flex: none; border: none; border-radius: 9px; padding: 7px 12px; background: #fff; color: #2f3130; font: inherit; font-weight: 800; cursor: pointer; }
.sp-cell.exp-soon { border-color: #fcd34d; background: #fffbeb; }
.sp-cell.exp-soon .sp-cell-basis { color: #b45309; }
.sp-cell.exp-over { border-color: #fca5a5; background: #fef2f2; }
.sp-cell.exp-over .sp-cell-basis { color: #dc2626; }

.sp:not(.embedded) .app-fab { bottom: calc(20px + env(safe-area-inset-bottom)); }   /* 下のメニューの無い単独の画面 */

.sp-empty { text-align: center; padding: 64px 20px 0; }
.sp-empty-ico { font-size: 64px; }
.sp-empty-title { font-size: 19px; font-weight: 800; color: #12303a; margin-top: 8px; }
.sp-empty-sub { font-size: 13px; color: #4c6a72; margin: 4px 0 20px; }
.sp-btn { display: block; width: 100%; max-width: 360px; margin: 0 auto 10px; border-radius: 12px; padding: 14px; font-size: 15px; font-weight: 800; cursor: pointer; }
.sp-btn.pri { border: none; background: var(--btn-bg); color: var(--btn-fg); }
.sp-btn.sec { border: 1.5px solid #bfd6dc; background: #fff; color: #1f3d45; }

.sp-merge-toast { display: flex; align-items: center; gap: 10px; pointer-events: auto; }   /* お知らせは普段押せない（style.css）。元に戻すだけ押せるように */
.sp-merge-toast span { flex: 1; }
.sp-merge-toast button { border: none; background: none; font: inherit; font-weight: 800; color: #c5c9c7; cursor: pointer; padding: 4px 2px; }
</style>
