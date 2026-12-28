<script setup lang="ts">
import LineIcon from './LineIcon.vue'
// 品目の表の見出し行（写真・品目・数量・金額）。グループ表示のときは行を押すと全グループを開閉し、右端で表を最大化する。
// InventoryTable.vue から分けた（REF-001）
defineProps<{
  grouped: boolean
  allExpanded: boolean
  maxed: boolean
  hasImages?: boolean
  hasCodes?: boolean
  preview?: boolean
  qtyLabel: string
  orderMode?: boolean
  showAmount?: boolean
}>()
const emit = defineEmits<{ 'toggle-all': []; 'toggle-max': [] }>()
</script>

<template>
  <thead class="inv-head">
    <!-- グループ表示のときは、この行をタップで全グループを開閉する。
         記号はグループ行と同じ ▶/▼ で、開いているかどうかも兼ねて示す。
         列は分けたまま（数量・金額の見出しを元の位置に残す）。
         キーボード・読み上げは「品目」のボタンが受ける（行を button にすると中の拡大ボタンと入れ子になる → axe） -->
    <tr
      :class="{ 'thead-toggle': grouped }"
      @click="grouped && emit('toggle-all')"
    >
      <th v-if="hasImages" class="th-avatar" aria-label="写真"></th>
      <th v-if="hasCodes" class="th-code">商品コード</th>
      <th class="th-name">
        <span class="th-name-in">
          <button
            v-if="grouped" type="button" class="th-toggle"
            :aria-expanded="allExpanded"
            :aria-label="`品目をすべて${allExpanded ? '閉じる' : '開く'}`"
          ><span class="th-arrow" aria-hidden="true"><LineIcon :name="allExpanded ? 'down' : 'right'" /></span>品目</button>
          <span v-else>品目</span>
          <button
            v-if="!preview" type="button" class="th-max"
            :aria-label="maxed ? '表を元の大きさに戻す' : '表を画面いっぱいに広げる'"
            :title="maxed ? '元の大きさに戻す' : '画面いっぱいに広げる'"
            @click.stop="emit('toggle-max')" @keydown.enter.stop @keydown.space.stop
          >
            <svg v-if="!maxed" width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M15 3h6v6M9 21H3v-6M21 3l-7 7M3 21l7-7"/></svg>
            <svg v-else width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 14h6v6M20 10h-6V4M14 10l7-7M3 21l7-7"/></svg>
          </button>
        </span>
      </th>
      <th class="th-qty" :class="{ 'th-qty-order': orderMode }">{{ qtyLabel }}</th>
      <th v-if="showAmount" class="th-amount">金額</th>
    </tr>
  </thead>
</template>

<style scoped>
/* セレクタの強さは InventoryTable の .inv-table thead tr / .inv-table th と同じにする（.th-* より th が勝つ） */
.inv-head tr {
  background: var(--primary-deep);
  color: white;
}

.inv-head th {
  padding: 11px 14px;
  text-align: left;
  font-size: 12px;
  font-weight: 700;
  letter-spacing: 0.04em;
}

/* グループ表示のヘッダーは全開閉ボタンを兼ねる。行そのものが操作対象と分かるようにする */
.inv-head tr.thead-toggle { cursor: pointer; user-select: none; }
.inv-head tr.thead-toggle:hover { background: var(--primary); }
.th-toggle { background: none; border: 0; padding: 0; margin: 0; color: inherit; font: inherit; cursor: pointer; }
.th-toggle:focus-visible { outline: 2px solid #fff; outline-offset: 2px; }
.th-arrow { display: inline-block; width: 14px; font-size: 10px; }

.th-code   { width: 76px; white-space: nowrap; }
.th-qty    { text-align: center; width: 86px; }
.th-amount { text-align: right;  width: 76px; padding-right: 12px; }

.th-name-in { display: flex; align-items: center; justify-content: space-between; gap: 6px; }
.th-max {
  flex: none; display: inline-flex; align-items: center; justify-content: center;
  width: 28px; height: 24px; margin: -4px -2px -4px 0; border: none; border-radius: 6px;
  background: rgba(255, 255, 255, .16); color: inherit; cursor: pointer;
}
.th-max:active { background: rgba(255, 255, 255, .3); }
.th-max:focus-visible { outline: 2px solid #fff; outline-offset: 1px; }

.th-avatar { width: 44px; padding: 0; }
.th-qty-order { width: 130px; }
</style>
