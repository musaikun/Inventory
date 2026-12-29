<script setup lang="ts">
// 品目の表の1行（InventoryTable から分けた → REF-001）。
// 行そのもの（tr）の印・タップ・キー・払う・長押しは親が付ける（class と on… はそのまま tr に付く）。
// ここは行の中身: 写真・名前と印・備考・削除の確かめ・入力中／競合中・ヒント・数・金額。
import { isRecord } from '../composables/configShape.js'
import { fmtYen } from '../composables/useTableMoney.js'
import type { ItemRow } from '../composables/useInventoryRows.js'
import LineIcon from './LineIcon.vue'
import OrderQtyBox from './OrderQtyBox.vue'

defineProps<{
  row: ItemRow
  preview: boolean
  readOnly: boolean
  orderMode: boolean
  hasImages: boolean
  /** 写真の小さい絵の URL（写真が無ければ null） */
  imageUrl: string | null
  hasCodes: boolean
  showAmount: boolean
  /** 小計（単価か数が無ければ null） */
  subtotal: number | null
  /** この行を払っている途中で、後ろの帯を出す */
  swiping: boolean
  swipeSide: string | null
  swipeReady: boolean
  swipeLabel: string
  /** 非表示にした品目（プレビューで印を出す） */
  hidden: boolean
  /** あとで数える */
  recount: boolean
  /** 手で足した品目（編集・削除できる） */
  manual: boolean
  /** 備考（1行） */
  note: string | null
  confirmingDelete: boolean
  conflict: boolean
  /** 入力中の人 { name }（いなければ null） */
  typing: unknown
  /** 呼び出し元が渡す補足（入出庫の理論在庫など） */
  hint: unknown
  /** 今の並べ方で入っているグループ（プレビュー） */
  groups: string[]
  // 発注の枠（OrderQtyBox.vue）
  order: unknown
  carried: unknown
  orderedZero: boolean
  orderUnit: string
  showOrderBy: boolean
}>()
const emit = defineEmits<{
  'view-image': []
  'edit-item': []
  'request-delete': []
  'confirm-delete': []
  'cancel-delete': []
}>()
defineSlots<{ qty?: (p: { row: ItemRow }) => unknown }>()

const _of = (v: unknown, k: string): unknown => (isRecord(v) ? v[k] : undefined)
</script>

<template>
  <tr>
    <td v-if="hasImages" class="td-avatar">
      <button v-if="imageUrl" type="button" class="row-avatar" :aria-label="`${row.item}の写真を見る`" @click.stop="emit('view-image')">
        <img :src="imageUrl" alt="" loading="lazy" decoding="async" />
      </button>
      <span v-else class="row-avatar row-noimg" aria-hidden="true">no<br>image</span>
    </td>
    <td v-if="hasCodes" class="td-code">{{ row.code ?? '' }}</td>
    <td class="td-name">
      <!-- 払った側の後ろから出る帯（右へ＝左端に「あとで」、左へ＝右端に「0」） -->
      <span
        v-if="swiping"
        :class="['row-action', swipeSide, { ready: swipeReady }]"
        aria-hidden="true"
      >{{ swipeLabel }}</span>
      <div class="name-main">
        {{ row.item }}
        <span v-if="row.custom" class="badge">追加</span>
        <span v-if="preview && hidden" class="badge badge-hidden">非表示</span>
        <span
          v-if="recount"
          class="recount-flag-badge"
          title="あとで数えるフラグが立っています"
        ><LineIcon name="bookmark" /></span>
        <span v-if="!readOnly && manual" class="manual-actions" @click.stop>
          <button class="manual-btn-edit" @click="emit('edit-item')">編集</button>
          <button class="manual-btn-delete" @click="emit('request-delete')">削除</button>
        </span>
      </div>
      <div v-if="note" class="item-note" :title="note"><LineIcon name="note" tone /> {{ note }}</div>
      <div v-if="confirmingDelete" class="delete-confirm" @click.stop>
        <span class="delete-confirm-msg">「{{ row.item }}」を削除しますか？</span>
        <button class="delete-confirm-yes" @click="emit('confirm-delete')">削除</button>
        <button class="delete-confirm-no"  @click="emit('cancel-delete')">キャンセル</button>
      </div>
      <div v-else-if="conflict" class="conflict-indicator">
        <LineIcon name="zap" /> 競合中 — まとめ役が解決中
      </div>
      <div v-else-if="typing" class="typing-indicator">
        <LineIcon name="pencil" /> {{ _of(typing, 'name') }}が入力中…
      </div>
      <div v-else-if="(preview && $slots.qty) || row.lotSize || row.prevMonth || hint" class="hints-row">
        <template v-if="preview && $slots.qty">
          <span v-for="g in groups" :key="g" class="prev-hint group-hint">{{ g }}</span>
          <span v-if="groups.length === 0" class="prev-hint">まだ</span>
        </template>
        <span v-if="hint" class="prev-hint note-hint">{{ hint }}</span>
        <span v-if="row.lotSize"   class="prev-hint lot-hint">ケース入数: {{ row.lotSize }}</span>
        <span v-if="row.prevMonth" class="prev-hint">前月: {{ row.prevMonth }}</span>
      </div>
    </td>
    <td class="td-qty" :class="{ 'td-qty-order': orderMode }">
      <!-- 発注セッション: 発注数と在庫を1つの枠に（OrderQtyBox.vue） -->
      <OrderQtyBox
        v-if="orderMode && !preview"
        :order="order" :entry="row.entry" :carried="carried"
        :zero="orderedZero" :unit="orderUnit" :show-by="showOrderBy"
      />
      <div v-else-if="preview && !$slots.qty" class="preview-groups">
        <span v-for="g in groups" :key="g" class="preview-group-chip">{{ g }}</span>
        <span v-if="groups.length === 0" class="preview-group-none">まだ</span>
      </div>
      <!-- 数量セル。画面ごとに出す値が違う（棚卸=入力値、在庫=理論在庫）ので親が差し替える -->
      <slot v-else name="qty" :row="row">
        <div :class="['qty-display', { filled: row.entry !== null }]">
          <template v-if="row.entry !== null">
            {{ _of(row.entry, 'qty') }}<span v-if="_of(row.entry, 'unit')" class="qty-unit">{{ _of(row.entry, 'unit') }}</span>
          </template>
          <template v-else>—</template>
        </div>
      </slot>
    </td>
    <td v-if="showAmount" class="td-amount">
      <span v-if="subtotal != null" class="amount-value">
        {{ fmtYen(subtotal) }}
      </span>
      <span v-else class="amount-na">—</span>
    </td>
  </tr>
</template>

<style scoped>
.item-note { font-size: 11.5px; font-weight: 600; color: #92400e; margin-top: 2px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
/* 選ぶ丸は ::before（名前の文字ノードを先頭に保つ） */
.item-row.bulk-on .name-main::before { content: ''; display: inline-block; box-sizing: border-box; width: 20px; height: 20px; margin-right: 6px; border-radius: 50%; border: 2px solid #9fb6bc; vertical-align: -3px; }
.item-row.bulk-on.picked .name-main::before { border: none; background: var(--accent-ink); -webkit-mask: var(--ic-check) center/13px no-repeat, linear-gradient(#000 0 0); -webkit-mask-composite: xor; mask: var(--ic-check) center/13px no-repeat exclude, linear-gradient(#000 0 0); }

/* 払った側の後ろから出る帯。幅＝払った量。色は灰から操作の色へ（決まる位置で濃くなる） */
.row-action {
  position: absolute; top: 0; bottom: 0; z-index: 3; display: flex; align-items: center; overflow: hidden; white-space: nowrap;
  color: #fff; font-size: 13px; font-weight: 800; letter-spacing: 0.02em; pointer-events: none;
}
.row-action.left  { right: 0; justify-content: flex-start; padding-left: 14px; }
.row-action.right { left: 0; justify-content: flex-end; padding-right: 14px; }
.row-action { transform: translateX(calc(var(--sdx, 0px) * -1)); width: var(--sw, 0px); background: var(--sc, rgb(148, 163, 168)); }
.row-action.ready { box-shadow: inset 0 0 0 2px rgba(255, 255, 255, 0.4); }
.item-row.typing .td-name    { border-left: 2px solid #f59e0b; }
.item-row.highlight .td-name { border-left: 2px solid #fb923c; }
.item-row.conflict .td-name  { border-left: 2px solid #ef4444; }

.typing-indicator {
  font-size: 10px;
  color: #92400e;
  margin-top: 2px;
  font-style: italic;
}

.conflict-indicator {
  font-size: 10px;
  color: #dc2626;
  margin-top: 2px;
  font-style: italic;
}

/* ── 品目セル ── */
.td-name {
  padding: 9px 14px;
  font-size: 13px;
  line-height: 1.4;
  word-break: keep-all;
  overflow-wrap: break-word;
}

.name-main {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 4px;
}

.hints-row {
  display: flex;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 2px;
}

.prev-hint {
  font-size: 11px;
  color: var(--text-muted);
}

.lot-hint {
  color: #7c3aed;  /* 紫: 入数は前月と区別 */
}

/* 呼び出し元が渡す補足（入出庫の理論在庫など）。入数・前月より先に出す */
.note-hint {
  color: #323332;
  font-weight: 700;
}

.badge {
  font-size: 10px;
  background: var(--primary-soft);
  color: var(--primary);
  border-radius: 4px;
  padding: 1px 5px;
  vertical-align: middle;
}
.badge-hidden { background: #fef2f2; color: #dc2626; }
.td-avatar { width: 44px; padding: 6px 0 6px 8px; vertical-align: middle; }
.row-avatar {
  width: 36px; height: 36px; border-radius: 50%; overflow: hidden; display: flex;
  align-items: center; justify-content: center; border: 1px solid #d6e6ea; background: #edf5f7; padding: 0;
}
button.row-avatar { cursor: zoom-in; }
.row-avatar img { width: 100%; height: 100%; object-fit: cover; display: block; }
.row-noimg { font-size: 7.5px; line-height: 1.05; font-weight: 700; color: #587076; text-align: center; }
.td-code {
  padding: 11px 8px 11px 14px;
  font-size: 11px;
  font-family: monospace;
  color: var(--text-muted);
  white-space: nowrap;
  vertical-align: middle;
}

/* ── 数量セル ── */
.td-qty {
  padding: 7px 10px;
  text-align: center;
  white-space: nowrap;
}

.qty-display {
  display: inline-flex;
  align-items: baseline;
  gap: 2px;
  min-width: 54px;
  border: 1.5px solid var(--border);
  border-radius: 8px;
  padding: 6px 8px;
  font-size: 16px;
  font-weight: 700;
  color: var(--text-muted);
  background: #f6fafb;
  justify-content: center;
}

/* 入力済みの欄は、行の淡い緑より一段濃くして、欄そのものが色で分かるように（User 2026-10-17） */
.qty-display.filled {
  color: #047857;
  border-color: #22c55e;
  background: #dcfce7;
}

.qty-unit {
  font-size: 11px;
  font-weight: 500;
  color: var(--text-muted);
  margin-left: 1px;
}
.inv-preview .td-qty { text-align: left; padding: 7px 8px; }
.preview-groups { display: flex; flex-wrap: wrap; gap: 4px; }
.preview-group-chip {
  font-size: 10px; font-weight: 700; color: var(--primary);
  background: var(--primary-weak); border: 1px solid var(--primary-border);
  border-radius: 6px; padding: 2px 7px; white-space: nowrap;
}
.preview-group-none { font-size: 11px; color: var(--text-muted); }
/* 数量欄を親へ明け渡したときの振り分け先（品目名の下のヒント欄に出る） */
.group-hint { color: var(--primary, #2f3130); background: var(--primary-weak, #f3f4f3); }

/* ── 金額セル ── */
.td-amount {
  padding: 7px 12px 7px 4px;
  text-align: right;
  white-space: nowrap;
}

.amount-value {
  font-size: 12px;
  font-weight: 700;
  color: var(--text);
}

.amount-na {
  font-size: 12px;
  color: var(--text-muted);
}

.recount-flag-badge {
  font-size: 12px;
  flex-shrink: 0;
}

/* 発注セッション: 発注数を在庫の欄の左に、数字として置く。
   上から下へ「いくつ発注したか」を1列として読めるようにする。 */
.td-qty-order { display: flex; align-items: center; justify-content: flex-end; gap: 8px; }


/* ── 手動品目 編集・削除ボタン ── */
.manual-actions {
  margin-left: auto;
  display: flex;
  gap: 2px;
  flex-shrink: 0;
}

.manual-btn-edit,
.manual-btn-delete {
  padding: 2px 7px;
  border: 1px solid;
  cursor: pointer;
  font-size: 11px;
  font-weight: 600;
  border-radius: 4px;
  line-height: 1.6;
  white-space: nowrap;
}

.manual-btn-edit {
  background: var(--primary-weak);
  color: var(--primary);
  border-color: var(--primary-border);
}

.manual-btn-delete {
  background: #fef2f2;
  color: #dc2626;
  border-color: #fecaca;
}

.manual-btn-edit:active   { background: var(--primary-soft); }
.manual-btn-delete:active { background: #fee2e2; }

/* ── 削除インライン確認 ── */
.delete-confirm {
  display: flex;
  align-items: center;
  flex-wrap: wrap;
  gap: 6px;
  margin-top: 6px;
  padding: 6px 8px;
  background: #fff7ed;
  border: 1px solid #fed7aa;
  border-radius: 6px;
  font-size: 12px;
}

.delete-confirm-msg { flex: 1; color: #92400e; font-weight: 500; min-width: 0; }

.delete-confirm-yes {
  padding: 4px 10px;
  background: #dc2626;
  color: white;
  border: none;
  border-radius: 5px;
  font-size: 12px;
  font-weight: 700;
  cursor: pointer;
  flex-shrink: 0;
}

.delete-confirm-no {
  padding: 4px 10px;
  background: #edf5f7;
  color: #3d5a62;
  border: none;
  border-radius: 5px;
  font-size: 12px;
  font-weight: 600;
  cursor: pointer;
  flex-shrink: 0;
}
</style>
