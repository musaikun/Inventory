<script setup lang="ts">
// 発注の一覧の数量の枠（InventoryTable から分けた → REF-001）。
// 発注数と在庫を1つの枠に、それぞれ名前を付けて並べる。
// 数字だけを2か所に置くと、どちらが発注でどちらが在庫か一瞬読めなかった（User報告 2026-09-29）。
import { computed } from 'vue'
import { isRecord } from '../composables/configShape.js'

const props = defineProps<{
  /** この発注での発注数 { orderQty, by }（まだ無ければ undefined） */
  order?: unknown
  /** 棚卸の数 { qty, unit }（まだ数えていなければ null） */
  entry: unknown
  /** 前回の棚卸から持ち込んだ数 { qty, unit }（確認済みには数えない） */
  carried?: unknown
  /** 「発注なし」で確定した */
  zero: boolean
  /** 発注数の単位（入数が2以上なら「口」） */
  unit: string
  /** 発注した人の名前を出す（2人以上が発注しているときだけ） */
  showBy: boolean
}>()

const _of = (v: unknown, k: string): unknown => (isRecord(v) ? v[k] : undefined)
const qty = computed(() => _of(props.order, 'orderQty'))
const ordered = computed(() => Number(qty.value) > 0)
const by = computed(() => _of(props.order, 'by'))
</script>

<template>
  <div
    :class="['oq-box', { filled: ordered, zero }]"
    :title="by ? `${by} が発注` : undefined"
  >
    <span :class="['oq-cell', 'oq-order', { on: ordered, zero }]">
      <span class="oq-label">発注</span>
      <span class="oq-val">
        <template v-if="ordered">{{ qty }}<span class="qty-unit">{{ unit }}</span></template>
        <template v-else-if="zero">0<span class="qty-unit">{{ unit }}</span></template>
        <template v-else>—</template>
      </span>
      <span v-if="showBy && by" class="order-qty-by">{{ by }}</span>
    </span>
    <span class="oq-sep" aria-hidden="true"></span>
    <span :class="['oq-cell', 'oq-stock', { on: entry !== null }]">
      <span class="oq-label">在庫</span>
      <span class="oq-val">
        <template v-if="entry !== null">{{ _of(entry, 'qty') }}<span v-if="_of(entry, 'unit')" class="qty-unit">{{ _of(entry, 'unit') }}</span></template>
        <span v-else-if="carried" class="oq-carried" title="前回の棚卸の数（この発注ではまだ数えていない）">前回 {{ _of(carried, 'qty') }}<span v-if="_of(carried, 'unit')" class="qty-unit">{{ _of(carried, 'unit') }}</span></span>
        <template v-else>—</template>
      </span>
    </span>
  </div>
</template>

<style scoped>
.qty-unit {
  font-size: 11px;
  font-weight: 500;
  color: var(--text-muted);
  margin-left: 1px;
}
.oq-carried { color: var(--text-muted); font-weight: 500; font-size: 0.85em; white-space: nowrap; }
.order-qty-by {
  font-size: 9.5px;
  font-weight: 700;
  color: #059669;
  opacity: 0.8;
  max-width: 54px;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}
/* 発注と在庫を1つの枠に。発注が主（大きく・緑）、在庫は参考（小さく・灰） */
.oq-box {
  display: inline-flex; align-items: stretch;
  border: 1.5px solid var(--border); border-radius: 8px; background: #fff;
  padding: 3px 0; min-width: 112px;
}
.oq-box.filled { border-color: #22c55e; }
/* 入れた欄だけ色を付ける（発注＝緑・在庫＝水色・発注なし＝灰）。行の淡い緑と見分けられる濃さに（User 2026-10-17） */
.oq-cell.on, .oq-cell.zero { border-radius: 6px; margin: 0 3px; }
.oq-order.on { background: #dcfce7; }
.oq-order.zero { background: #e2e8f0; }
.oq-order.zero .oq-val { color: #475569; }
.oq-stock.on { background: #e0f2fe; }
.oq-stock.on .oq-val { color: #0369a1; }
.oq-cell { flex: 1; display: flex; flex-direction: column; align-items: center; padding: 0 8px; min-width: 48px; }
.oq-label { font-size: 9.5px; font-weight: 700; color: var(--text-muted); line-height: 1.2; }
.oq-val { font-size: 16px; font-weight: 800; color: var(--text-muted); font-variant-numeric: tabular-nums; white-space: nowrap; }
.oq-box.filled .oq-order .oq-val { color: #047857; }
.oq-stock .oq-val { font-size: 14px; font-weight: 700; }
.oq-sep { width: 1px; background: var(--border); margin: 2px 0; }
</style>
