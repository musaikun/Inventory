<script setup lang="ts">
// 振り分け済みの確認（中央カードの件数・分類先の管理の件数から開く）と、その中の品目の並び替え。
// REF-001 で AxisAssignFocus から分けた。並びの処理は composables/useAxisSheetOrder.ts。
import LineIcon from './LineIcon.vue'
import type { useAxisSheetOrder } from '../composables/useAxisSheetOrder.js'

const props = defineProps<{
  order: ReturnType<typeof useAxisSheetOrder>
  target: string
  /** 数えた順で並べ直した品目の印（↑前へ・↓後へ） */
  movedMarks: Record<string, 'up' | 'down'>
}>()
const emit = defineEmits<{ close: [], locate: [item: string] }>()
const {
  assignedItems, sheetListEl, sheetSorting, tapOrderOn, tapSeq, sheetDrag,
  enterSheetSorting, exitSheetSorting, enterTapOrder, exitTapOrder, tapOrderNo, tapOrderPick, applyTapOrder,
} = props.order
</script>

<template>
  <div class="af-modal" @click.self="emit('close')">
    <div class="af-sheet">
      <div class="af-sheet-head">
        <span class="af-sheet-title">{{ target }} の分けた品目 <b>{{ assignedItems.length }}</b></span>
        <template v-if="assignedItems.length > 1">
          <button v-if="sheetSorting" class="af-sheet-sort on" aria-pressed="true" @click="exitSheetSorting">並び替えを終える</button>
          <button v-else class="af-sheet-sort" aria-pressed="false" @click="enterSheetSorting"><LineIcon name="sort" tone /> 並び替え</button>
        </template>
        <button class="af-sheet-close" aria-label="閉じる" @click="emit('close')"><LineIcon name="close" /></button>
      </div>

      <!-- 並び替えの道は2つ。1件ずつ運ぶドラッグと、上から順にタップしていくだけの簡易。
           品目は分類先より数が多く、全部運ぶと時間がかかるので後者を用意している。 -->
      <div v-if="sheetSorting" class="af-sheet-sortbar">
        <button v-if="tapOrderOn" class="af-sheet-tap on" aria-pressed="true" @click="exitTapOrder">タップ順をやめる</button>
        <button v-else class="af-sheet-tap" aria-pressed="false" @click="enterTapOrder">① タップ順で並べる</button>
        <button v-if="tapOrderOn" class="af-sheet-apply" :disabled="!tapSeq.length" @click="applyTapOrder">
          この順で確定{{ tapSeq.length ? `（${tapSeq.length}）` : '' }}
        </button>
      </div>

      <div class="af-sheet-hint">
        <template v-if="tapOrderOn">上にしたい順にタップしてください。もう一度タップで外せます。</template>
        <template v-else-if="sheetSorting">カードを長押しして上下へ運ぶと、棚卸カードの並びが変わります。</template>
        <template v-else>タップすると一覧の該当品目へ移動します。</template>
      </div>

      <div
        ref="sheetListEl" class="af-sheet-list"
        :class="{ sorting: sheetSorting, tapping: tapOrderOn }"
        @pointerdown="sheetSorting && !tapOrderOn ? sheetDrag.onDown($event) : null"
        @pointermove="sheetDrag.onMove"
        @pointerup="sheetDrag.onUp"
        @pointercancel="sheetDrag.onUp"
        @lostpointercapture="sheetDrag.onUp"
        @touchmove="sheetDrag.onTouchMove"
        @contextmenu="sheetSorting ? $event.preventDefault() : null"
      >
        <div
          v-for="item in assignedItems" :key="item" :data-item="item"
          :class="['af-sheet-item', { picked: tapOrderNo(item) > 0 }]"
        >
          <span v-if="tapOrderOn" class="af-sheet-no">{{ tapOrderNo(item) || '–' }}</span>
          <button
            v-else-if="sheetSorting"
            type="button" class="af-sheet-handle" draggable="false"
            :aria-label="`${item} を並べ替え。現在 ${assignedItems.indexOf(item) + 1} 番目。上下矢印キーで移動`"
            @keydown="sheetDrag.onKeydown($event, item)"
          ><LineIcon name="grip" /></button>
          <button
            v-if="tapOrderOn"
            class="af-sheet-item-name" @click="tapOrderPick(item)"
          >{{ item }}</button>
          <button v-else-if="sheetSorting" class="af-sheet-item-name as-text">{{ item }}</button>
          <button v-else class="af-sheet-item-name" @click="emit('locate', item)">{{ item }}<span v-if="movedMarks[item]" :class="['af-item-moved', movedMarks[item]]"><LineIcon :name="movedMarks[item] === 'up' ? 'arrow-up' : 'arrow-down'" /></span></button>
          <template v-if="!sheetSorting">
            <button class="af-sheet-off" @click="order.unassign(item)">外す</button>
            <button class="af-sheet-item-go" @click="emit('locate', item)">確認 <LineIcon name="right" /></button>
          </template>
        </div>
        <div v-if="assignedItems.length === 0" class="af-empty">まだ分けた品目はありません。</div>
      </div>
    </div>
  </div>
</template>

<style scoped>
/* ── 振り分け済みシート ──────────────────────────────────────── */
.af-modal { position: fixed; inset: 0; z-index: 70; background: rgba(15, 23, 42, 0.45); display: flex; align-items: flex-end; justify-content: center; }
.af-sheet { width: 100%; max-width: 560px; max-height: 78vh; background: #fff; border-radius: 18px 18px 0 0; display: flex; flex-direction: column; box-shadow: 0 -8px 30px rgba(0,0,0,0.25); animation: af-sheet-up 0.24s cubic-bezier(0.22,0.8,0.28,1); }
@keyframes af-sheet-up { from { transform: translateY(100%); } to { transform: translateY(0); } }
.af-sheet-head { display: flex; align-items: center; gap: 10px; padding: 14px 16px 8px; }
.af-sheet-title { font-size: 15px; font-weight: 800; color: #12303a; }
.af-sheet-title b { color: var(--primary, #2f3130); }
.af-sheet-close { margin-left: auto; border: none; background: none; font-size: 18px; color: #587076; cursor: pointer; padding: 2px 6px; }
.af-sheet-hint { padding: 0 16px 8px; font-size: 12px; color: #587076; }
.af-sheet-list { flex: 1; overflow-y: auto; padding: 4px 12px 20px; -webkit-overflow-scrolling: touch; }
.af-sheet-item { display: flex; align-items: center; gap: 10px; background: #f6fafb; border: 1px solid #edf5f7; border-radius: 12px; padding: 8px 10px 8px 14px; margin-bottom: 8px; }
.af-sheet-item-name { flex: 1; min-width: 0; border: none; background: none; font-size: 15px; font-weight: 700; color: #12303a; text-align: left; cursor: pointer; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.af-sheet-off { flex-shrink: 0; border: 1px solid #fecaca; background: #fff; color: #dc2626; border-radius: 9px; font-size: 12px; font-weight: 800; padding: 8px 12px; cursor: pointer; }
.af-sheet-off:active { background: #fef2f2; }
.af-sheet-item-go { flex-shrink: 0; border: none; background: none; font-size: 12px; font-weight: 800; color: var(--primary, #2f3130); cursor: pointer; }
/* 振り分け済みシートの並び替え */
.af-sheet-sort { margin-left: auto; flex-shrink: 0; border: 1px solid var(--primary-border, #c5c9c7); background: #fff; color: var(--primary, #2f3130); border-radius: 9px; font-size: 12px; font-weight: 800; padding: 7px 11px; cursor: pointer; white-space: nowrap; }
.af-sheet-sort.on { background: var(--accent); color: var(--on-accent); border-color: var(--accent); }
.af-sheet-head .af-sheet-close { margin-left: 0; }
.af-sheet-sortbar { display: flex; gap: 8px; padding: 0 16px 8px; }
.af-sheet-tap { flex: 1; min-width: 0; border: 1px dashed var(--primary-border, #c5c9c7); background: #fff; color: var(--primary, #2f3130); border-radius: 9px; font-size: 12px; font-weight: 800; padding: 9px; cursor: pointer; }
.af-sheet-tap.on { border-style: solid; background: var(--primary-weak, #f3f4f3); }
.af-sheet-apply { flex-shrink: 0; border: none; background: var(--accent); color: var(--on-accent); border-radius: 9px; font-size: 12px; font-weight: 800; padding: 9px 14px; cursor: pointer; }
.af-sheet-apply:disabled { background: #bfd6dc; cursor: not-allowed; }
/* 並び替え中は、行を掴むまでの間もブラウザにスクロールさせる（touch-action を置かない） */
.af-sheet-list.sorting { user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
.af-sheet-list.sorting .af-sheet-item { cursor: grab; }
.af-sheet-item.drag { cursor: grabbing; box-shadow: 0 12px 28px rgba(15,23,42,0.22); border-color: var(--primary, #2f3130); position: relative; z-index: 5; }
.af-sheet-item.holding { border-color: var(--primary-border, #c5c9c7); background: #f8fbff; }
.af-sheet-list.dragging .af-sheet-item:not(.drag) { opacity: 0.55; }
.af-sheet-handle { flex-shrink: 0; width: 34px; height: 38px; padding: 0; border: 0; background: transparent; display: flex; align-items: center; justify-content: center; color: #587076; font-size: 16px; letter-spacing: -2px; cursor: grab; -webkit-tap-highlight-color: transparent; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
.af-sheet-handle:focus-visible { outline: 3px solid var(--primary-border, #c5c9c7); outline-offset: -3px; border-radius: 9px; }
.af-sheet-item-name.as-text { cursor: inherit; }
/* タップ順。押した順の番号がそのまま上からの並びになる */
.af-sheet-no { flex-shrink: 0; width: 30px; height: 30px; border-radius: 50%; display: flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 800; color: #bfd6dc; border: 1.5px solid #d6e6ea; background: #fff; }
.af-sheet-item.picked .af-sheet-no { background: var(--accent); color: var(--on-accent); border-color: var(--accent); }
.af-sheet-item.picked { background: var(--primary-weak, #f3f4f3); border-color: var(--primary-border, #c5c9c7); }
.af-item-moved { flex-shrink: 0; margin-left: 6px; font-size: 10.5px; font-weight: 900; padding: 1px 6px; border-radius: 999px; background: #fef3c7; color: #b45309; }
.af-empty { padding: 24px 16px; color: #587076; font-size: 13px; text-align: center; line-height: 1.6; }
@media (prefers-reduced-motion: reduce) {
  .af-sheet { animation: none; }
}
</style>
