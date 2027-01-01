<script setup lang="ts">
// 導線の「順番」: 今の場所の品目だけを並べ、棚の上から押すと 1, 2, 3…。⋮⋮ を長押しで運ぶ。
// REF-001 で AxisAssignFocus から分けた。処理は composables/useAxisSheetOrder.ts。
import LineIcon from './LineIcon.vue'
import type { useAxisSheetOrder } from '../composables/useAxisSheetOrder.js'

const props = defineProps<{
  order: ReturnType<typeof useAxisSheetOrder>
  target: string
}>()
const {
  assignedItems, tapSeq, tapOrderNo, tapOrderPick, exitTapOrder, applyTapOrder, ordListEl, ordDrag, onOrdDown,
} = props.order
</script>

<template>
  <div class="af-ord">
    <p class="af-ord-hint">{{ target ? `${target}の中を、棚の上から数える順に押してください。もう一度押すと外れます。⋮⋮ を長押しすると運べます。` : '先に場所を作ってください' }}</p>
    <div
      ref="ordListEl" class="af-ord-list"
      @pointerdown="onOrdDown" @pointermove="ordDrag.onMove" @pointerup="ordDrag.onUp"
      @pointercancel="ordDrag.onUp" @lostpointercapture="ordDrag.onUp" @touchmove="ordDrag.onTouchMove"
      @contextmenu.prevent
    >
      <div v-for="(item, i) in assignedItems" :key="item" :data-item="item" :class="['af-ord-row', { picked: tapOrderNo(item) > 0 }]">
        <button type="button" class="af-ord-pick" @click="tapOrderPick(item)">
          <span :class="['af-ord-no', { wait: tapSeq.length && !tapOrderNo(item) }]">{{ tapSeq.length ? (tapOrderNo(item) || '–') : i + 1 }}</span>
          <span class="af-ord-name">{{ item }}</span>
        </button>
        <button type="button" class="af-ord-handle" :aria-label="`${item} を運ぶ。現在 ${i + 1} 番目。上下矢印キーで移動`" @keydown="ordDrag.onKeydown($event, item)"><LineIcon name="grip" /></button>
      </div>
      <div v-if="target && !assignedItems.length" class="af-empty">{{ target }}にはまだ品目がありません。「入れる」で入れてください。</div>
    </div>
    <div v-if="tapSeq.length" class="af-ord-bar">
      <span>この順にする<small>{{ tapSeq.length }}品目に番号{{ assignedItems.length > tapSeq.length ? `・残り${assignedItems.length - tapSeq.length}は後ろへ` : '' }}</small></span>
      <button type="button" class="af-ord-cancel" @click="exitTapOrder">やめる</button>
      <button type="button" class="af-ord-ok" @click="applyTapOrder">確定</button>
    </div>
  </div>
</template>

<style scoped>
.af-ord { flex: 1; min-height: 0; display: flex; flex-direction: column; }
.af-ord-hint { flex: none; margin: 6px 12px 4px; font-size: 12px; color: var(--accent-ink); background: #eff3fa; border-radius: 10px; padding: 7px 10px; line-height: 1.6; }
.af-ord-list { flex: 1; min-height: 0; overflow-y: auto; padding: 4px 12px 96px; display: flex; flex-direction: column; gap: 6px; }
.af-ord-row { display: flex; align-items: center; gap: 6px; background: #eff3fa; border: 1.5px solid #c8d3ea; border-radius: 12px; }
.af-ord-row.holding { border-color: var(--accent); }
.af-ord-pick { flex: 1; min-width: 0; display: flex; align-items: center; gap: 10px; min-height: 46px; border: none; background: none; padding: 0 10px; font-size: 14.5px; font-weight: 800; color: #12303a; text-align: left; cursor: pointer; }
.af-ord-no { flex: none; width: 28px; height: 28px; border-radius: 50%; background: var(--accent); color: #fff; display: flex; align-items: center; justify-content: center; font-size: 13px; font-weight: 900; }
.af-ord-no.wait { background: #fff; border: 1.5px dashed #a9b9dc; color: #6680b8; }
.af-ord-name { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.af-ord-handle { flex: none; width: 44px; min-height: 46px; border: none; background: none; color: #6680b8; font-size: 16px; letter-spacing: -3px; cursor: grab; touch-action: none; }
.af-ord-bar { position: fixed; left: 50%; bottom: 20px; transform: translateX(-50%); width: calc(100% - 28px); max-width: 520px; box-sizing: border-box; display: flex; align-items: center; gap: 8px; background: var(--accent); color: #fff; border-radius: 14px; padding: 10px 12px; z-index: 61; box-shadow: 0 8px 22px rgba(76,29,149,.35); font-size: 14px; font-weight: 900; }
.af-ord-bar > span { flex: 1; min-width: 0; }
.af-ord-bar small { display: block; font-size: 11.5px; font-weight: 600; opacity: .9; }
.af-ord-ok { min-height: 40px; border: none; border-radius: 10px; background: #fff; color: var(--accent); font-size: 14px; font-weight: 900; padding: 0 16px; cursor: pointer; }
.af-ord-cancel { min-height: 40px; border: none; background: none; color: #eff3fa; font-size: 13px; font-weight: 800; cursor: pointer; }
.af-empty { padding: 24px 16px; color: #587076; font-size: 13px; text-align: center; line-height: 1.6; }
</style>
