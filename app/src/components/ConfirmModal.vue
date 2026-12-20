<script setup>
import LineIcon from './LineIcon.vue'
import { ref, computed } from 'vue'
import NumPad from './NumPad.vue'
import NoteField from './NoteField.vue'
import ConfirmNameBox from './ConfirmNameBox.vue'
import ItemHistoryList from './ItemHistoryList.vue'
import ConfirmActions from './ConfirmActions.vue'
import UnitSelect from './UnitSelect.vue'
import ItemEditFields from './ItemEditFields.vue'
import { useHorizontalSwipe } from '../composables/useSwipe.js'
import { useQtyPad, PRESETS, presetLabel } from '../composables/useQtyPad'
import { useUnitPick } from '../composables/useUnitPick'

const props = defineProps({
  ingredient:      { type: String,  required: true },
  initialQty:      { type: Number,  default: null },
  initialUnit:     { type: String,  default: '' },
  initialCategory: { type: String,  default: '' },  // 現在のジャンル
  existing:        { type: Object,  default: null }, // { qty, unit } | null
  prevMonth:       { type: String,  default: '' },   // 前月実績ヒント
  lotSize:         { type: String,  default: '' },   // 入数ヒント e.g. "24本"
  unitLocked:      { type: Boolean, default: false }, // インポート登録済み単位は変更不可
  categoryLocked:  { type: Boolean, default: false }, // 登録済みジャンルは変更不可
  existingCategories: { type: Array, default: () => [] }, // 既に使われているジャンル
  auditLog:        { type: Array,   default: () => [] },
  isFlagged:       { type: Boolean, default: false }, // 「あとで数える」フラグ状態
  typingUser:      { type: String,  default: null },  // 同一品目を入力中の他ユーザー名
  isNew:           { type: Boolean, default: false }, // リスト未登録＝「新規登録」ボタンで初めて登録
  isEdit:          { type: Boolean, default: false }, // 登録済み品目の編集モード
  initialPrice:    { type: [Number, String], default: '' }, // 編集時の単価
  axisNames:       { type: Array,  default: () => ['', ''] }, // 汎用2軸の名前
  initialTagA:     { type: String, default: '' },   // 軸1の現在値
  initialTagB:     { type: String, default: '' },   // 軸2の現在値
  existingTagsA:   { type: Array,  default: () => [] }, // 軸1の既存値（候補）
  existingTagsB:   { type: Array,  default: () => [] }, // 軸2の既存値（候補）
  canPrev:         { type: Boolean, default: false }, // 前の品目へ移動可能
  canNext:         { type: Boolean, default: false }, // 次の品目へ移動可能
  note:            { type: String,  default: '' },    // 品目の備考（このセッションの中だけ）
  slide:           { type: String,  default: '' },    // 前後の品目から来た（'next'|'prev'）。下から出さず横に入れ替える
})

const emit = defineEmits(['confirm', 'cancel', 'revert', 'toggle-flag', 'edit-save', 'navigate', 'note'])

// 編集モードでは単位のロックを解除して編集できる（編集が唯一の変更手段）。
// ジャンルは取込元由来のみ＝常に読み取り専用（ユーザー分類はユーザー軸で行う）。
const unitEditable = computed(() => props.isEdit || !props.unitLocked)

// 見出し。通常の数量入力だけは持たない（すぐ下に品目名が出るので重複する）。
// 見出しを持つのは編集と新規登録だけ。すぐ下に品目名が出るので重複する。
// 発注は別の画面（OrderSheet.vue・2026-10-17）。
const sheetTitle = computed(() => {
  if (props.isEdit) return '品目を編集'
  if (props.isNew)  return '新しい品目を登録'
  return ''
})

// 編集モード: 品目名・単価
const editName = ref(props.ingredient)
const price    = ref(props.initialPrice !== '' && props.initialPrice != null ? String(props.initialPrice) : '')

// 編集モード: 汎用2軸の値
const tagA = ref(props.initialTagA ?? '')
const tagB = ref(props.initialTagB ?? '')

const { qty, hasError, numpadDigit, numpadDot, numpadBack, numpadClear, addPreset } =
  useQtyPad(props.initialQty, { onEnter: () => onPrimary(), onEscape: () => emit('cancel') })
const { UNIT_OPTIONS, unit, unitCustom, unitCustomRef, unitSelectValue, onUnitChange, unitWarning } =
  useUnitPick(props.initialUnit, qty)

// ── ジャンル（取込元由来・表示のみ）─────────────────────────────────────────
const category = ref(props.initialCategory ?? '')

// ── 変更履歴 ───────────────────────────────────────────────────────────────────
const historyOpen = ref(false)

const itemHistory = computed(() =>
  props.auditLog.filter(e => e.ingredient === props.ingredient)
)

// 入力済みを未入力に戻す（1個前の値に戻す機能は廃止し「未入力に戻す」に統一）
const undoLabel = computed(() => hasDuplicate.value ? '↩ 未入力に戻す' : '')

function handleRevert() {
  emit('revert', null)   // null = 未入力に戻す
}

// ── 重複 ───────────────────────────────────────────────────────────────────────
const hasDuplicate = computed(() => props.existing !== null)

// 入力済みの数と、いま打った数は分けて扱う（User報告 2026-10-17: 開いただけで「10 を追加」に見えた）。
// 欄にはいまの数を薄く出し（User 2026-11-02）、打ち始めると打った数に置き換わる。
// 打ったら、上書き・足すそれぞれの「結果の数」を並べて選ばせる
const typedQty = computed(() => {
  const q = parseFloat(qty.value)
  return qty.value === '' || isNaN(q) ? null : q
})
const addedQty = computed(() => {
  if (!hasDuplicate.value || typedQty.value === null) return null
  return Math.round((props.existing.qty + typedQty.value) * 10000) / 10000
})
// 入力済みの品目で数を打った＝上書きか足すかを選ぶ段
const choosing = computed(() => hasDuplicate.value && !props.isEdit && typedQty.value !== null)

// ── 送信 ───────────────────────────────────────────────────────────────────────
function submit(isAdd) {
  const empty = qty.value === '' || qty.value == null
  // 既存品目で空 → 変更せず閉じる。新規は「新規登録」で名前だけ登録できる（数量は任意）
  if (empty && !props.isNew) {
    emit('cancel')
    return
  }
  const q = empty ? null : parseFloat(qty.value)
  if (q !== null && (isNaN(q) || q < 0)) {
    hasError.value = true
    return
  }
  hasError.value = false
  emit('confirm', {
    ingredient: props.ingredient,
    qty:        q,
    unit:       unit.value.trim(),
    category:   category.value.trim(),
    isAdd,
    isNew:      props.isNew,
  })
}


// アクションボタン/Enter の主送信（モードで分岐）
function onPrimary() {
  submit(false)
}

// 確定の文言。
const primaryLabel = computed(() => {
  if (props.isNew)       return '新規登録'
  if (hasDuplicate.value) return 'このまま'
  return '確定'
})

// 「後で」= いま数えられない。あとで数える印を付けて閉じる
// 前回のテストで「あとで数える」が使われなかったのは、抜ける瞬間（▶・キャンセル）に
// この道が無く、印が画面の上の飾りに見えていたため。決める場所と同じ行へ置く。
function deferItem() {
  if (!props.isFlagged) emit('toggle-flag', true)
  // 数を打ってあれば捨てない。「数えたが自信が無い」も同じ道で拾える
  if (qty.value === '') { emit('cancel'); return }
  submit(false)
}

// 前後の品目へ移動（現在の入力を保存してから移動先を開く。空欄=変更なしで移動）
function navigate(dir) {
  const empty = qty.value === '' || qty.value == null
  const q = empty ? null : parseFloat(qty.value)
  if (q !== null && (isNaN(q) || q < 0)) { hasError.value = true; return }
  hasError.value = false
  emit('navigate', {
    dir,
    ingredient: props.ingredient,
    qty:        q,
    unit:       unit.value.trim(),
    category:   category.value.trim(),
    isAdd:      false,
    isNew:      props.isNew,
  })
}

// ── スワイプで前後の品目へ移動（左=次 / 右=前）─────────────────────────────────
const dragX = ref(0)
const { onTouchStart, onTouchMove, onTouchEnd, onTouchCancel } = useHorizontalSwipe({
  onLeft:  () => { if (!props.isEdit && props.canNext) navigate('next') },
  onRight: () => { if (!props.isEdit && props.canPrev) navigate('prev') },
  onDrag:  dx => { dragX.value = props.isEdit ? 0 : Math.max(-32, Math.min(32, dx * 0.28)) },
})

// 編集モードの保存（品目名・数量・単位・ジャンル・単価をまとめて更新）
function saveEdit() {
  const name = editName.value.trim()
  if (!name) { hasError.value = true; return }
  const empty = qty.value === '' || qty.value == null
  const q = empty ? null : parseFloat(qty.value)
  if (q !== null && (isNaN(q) || q < 0)) { hasError.value = true; return }
  hasError.value = false
  emit('edit-save', {
    originalName: props.ingredient,
    name,
    qty:      q,
    unit:     unit.value.trim(),
    category: category.value.trim(),
    price:    price.value.trim(),
    tagA:     tagA.value.trim(),
    tagB:     tagB.value.trim(),
  })
}
</script>

<template>
  <div :class="['modal-overlay', { 'cf-swap': slide }]" :data-pt-swap="slide ? '' : undefined" @click.self="$emit('cancel')">
    <div
      :class="['modal-sheet', slide && `cf-from-${slide}`]"
      @touchstart.passive="onTouchStart"
      @touchmove.passive="onTouchMove"
      @touchend="onTouchEnd"
      @touchcancel="onTouchCancel"
    >
      <div class="sheet-handle"></div>
      <!-- 通常の数量入力では見出しを持たない。すぐ下に品目名が出ており、
           「数量を入力」は画面から自明。1行ぶんの高さはテンキーへ回す。 -->
      <div v-if="sheetTitle" class="sheet-title">{{ sheetTitle }}</div>

      <!-- 新規登録の注意（誤登録防止・何をしているかの明確化）-->
      <div v-if="isNew" class="new-item-notice">
        <LineIcon name="new" /> この品目を<strong>新しく追加</strong>します<br>
        <span class="new-item-sub">リストに無い品目です。下の「新規登録」で追加します</span>
      </div>

      <!-- 他メンバーの入力中インジケータ -->
      <div v-if="typingUser" class="typing-user-banner">
        <LineIcon name="pencil" /> {{ typingUser }}が入力中…
      </div>

      <!-- 品目名：編集モードは入力欄、それ以外は表示のみ -->
      <input
        v-if="isEdit"
        type="text"
        v-model="editName"
        maxlength="40"
        placeholder="品目名"
        class="edit-name-input"
      />
      <ConfirmNameBox
        v-else
        v-model:history-open="historyOpen"
        :ingredient="ingredient"
        :is-edit="isEdit"
        :is-flagged="isFlagged"
        :can-prev="canPrev"
        :can-next="canNext"
        :lot-size="lotSize"
        :prev-month="prevMonth"
        :category="category"
        :history-count="itemHistory.length"
        :drag-x="dragX"
        @navigate="navigate"
      />

      <!-- 重複警告 -->
      <div v-if="hasDuplicate && !isEdit" class="dup-warn">
        いまの数：<b>{{ existing.qty }}{{ existing.unit }}</b>
        <span v-if="existing.enteredBy" class="dup-entered-by">（{{ existing.enteredBy }}）</span>
        <small class="dup-hint">数を打つと「上書き」と「足す」の結果が出ます</small>
      </div>

      <!-- 変更履歴。開く操作はヒント行のチップが持つ -->
      <ItemHistoryList v-if="itemHistory.length > 0 && !isEdit" :entries="itemHistory" :open="historyOpen" />

      <NoteField v-if="!isEdit && !isNew" :note="note" @save="t => emit('note', t)" />

      <!-- 数量表示 + 単位 -->
      <div class="qty-row">
        <div :class="['qty-display', { error: hasError, filled: qty !== '', current: qty === '' && hasDuplicate && !isEdit }]">
          <template v-if="qty !== ''">{{ qty }}</template>
          <template v-else-if="hasDuplicate && !isEdit">{{ existing.qty }}<small class="qty-current-tag">いまの数</small></template>
          <template v-else>—</template>
        </div>
        <!-- 単位：インポートでロック済みはバッジ、編集モードや未ロックはドロップダウン -->
        <UnitSelect
          :editable="unitEditable"
          :unit="unit"
          :select-value="unitSelectValue"
          :options="UNIT_OPTIONS"
          @change="onUnitChange"
        />
      </div>

      <!-- 単位：その他（手入力）-->
      <input
        v-if="unitEditable && unitCustom"
        ref="unitCustomRef"
        type="text"
        v-model="unit"
        maxlength="6"
        placeholder="単位を入力"
        class="custom-input"
      />

      <!-- 単位警告 -->
      <div v-if="unitWarning" class="unit-warning"><LineIcon name="alert" /> {{ unitWarning }}</div>

      <!-- 単価・汎用軸（編集モードのみ） -->
      <ItemEditFields
        v-if="isEdit"
        v-model:price="price"
        v-model:tag-a="tagA"
        v-model:tag-b="tagB"
        :axis-names="axisNames"
        :existing-tags-a="existingTagsA"
        :existing-tags-b="existingTagsB"
      />

      <!-- プリセットボタン -->
      <div class="preset-row">
        <button
          v-for="n in PRESETS"
          :key="n"
          class="preset-btn"
          @click="addPreset(n)"
          type="button"
        >{{ presetLabel(n) }}</button>
      </div>

      <!-- 棚卸と同じ。1枚に収まるので貼り付けない。貼り付けると影の帯が常に出て、
           見出しのシートとテンキーのシートが重なって見える。 -->
      <div class="keypad-dock">
      <!-- テンキー -->
      <NumPad @digit="numpadDigit" @dot="numpadDot" @backspace="numpadBack" @clear="numpadClear" />

      <!-- アクションボタン -->
      <ConfirmActions
        :is-edit="isEdit"
        :choosing="choosing"
        :typed-qty="typedQty"
        :added-qty="addedQty"
        :unit="unit"
        :existing-qty="existing?.qty ?? null"
        :primary-label="primaryLabel"
        :show-undo="hasDuplicate && !isEdit"
        :undo-label="undoLabel"
        @cancel="$emit('cancel')"
        @save="saveEdit"
        @submit="submit"
        @defer="deferItem"
        @primary="onPrimary"
        @revert="handleRevert"
      />
      </div>
    </div>
  </div>
</template>

<style scoped>
/* テンキー・確定を、シートの下端に貼り付ける。
   シートがスクロールしても、打つ場所は動かない。 */
.keypad-dock {
  background: var(--surface);
  margin: 0 -20px -40px;
  padding: 8px 20px calc(40px + env(safe-area-inset-bottom));
}

.typing-user-banner {
  background: #fefce8;
  border: 1px solid #fde68a;
  border-radius: 8px;
  margin: 0 16px 8px;
  padding: 7px 12px;
  font-size: 12px;
  color: #92400e;
  font-style: italic;
  text-align: center;
}

.new-item-notice {
  background: #fffbeb;
  border: 1.5px solid #fcd34d;
  border-radius: 10px;
  margin: 0 16px 10px;
  padding: 10px 12px;
  font-size: 14px;
  font-weight: 700;
  color: #92400e;
  text-align: center;
  line-height: 1.6;
}
.new-item-notice strong { color: #b45309; }
.new-item-sub {
  font-size: 11px;
  font-weight: 600;
  color: #a16207;
}

/* NumPad が編集中の欄を示すバッジ・枠 */
.qty-display { transition: box-shadow 0.12s; }

.dup-warn {
  background: #fefce8;
  border: 1.5px solid #fde047;
  border-radius: 10px;
  padding: 8px 12px;
  font-size: 13px;
  color: #713f12;
  margin-bottom: 10px;
}

.dup-hint { display: block; font-size: 11.5px; font-weight: 600; color: #854d0e; margin-top: 2px; }
.dup-entered-by {
  font-weight: 700;
  color: var(--primary);
}

/* 数量表示エリア */
.qty-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.qty-display {
  flex: 1;
  border: 2px solid var(--border);
  border-radius: 10px;
  padding: 10px 12px;
  font-size: 32px;
  font-weight: 700;
  text-align: center;
  color: var(--text-muted);
  background: #f6fafb;
  min-height: 58px;
  display: flex;
  align-items: center;
  justify-content: center;
  letter-spacing: 0.02em;
}

.qty-display.filled {
  color: var(--text);
  border-color: var(--primary);
  background: white;
}

.qty-display.error {
  border-color: var(--danger);
  background: #fef2f2;
}
.custom-input {
  width: 100%;
  box-sizing: border-box;
  border: 2px solid var(--border);
  border-radius: 10px;
  padding: 9px 12px;
  font-size: 14px;
  font-weight: 600;
  outline: none;
  margin-bottom: 8px;
}
.custom-input:focus { border-color: var(--primary); }

/* 編集モード: 品目名・単価 */
.edit-name-input {
  width: 100%;
  box-sizing: border-box;
  border: 2px solid var(--primary);
  border-radius: 10px;
  padding: 11px 12px;
  font-size: 16px;
  font-weight: 700;
  color: var(--text);
  outline: none;
  margin-bottom: 12px;
}

.unit-warning {
  font-size: 12px;
  color: #92400e;
  background: #fefce8;
  border: 1.5px solid #fde047;
  border-radius: 8px;
  padding: 6px 12px;
  margin-bottom: 8px;
  line-height: 1.5;
}

/* プリセットボタン */
.preset-row {
  display: flex;
  gap: 6px;
  margin-bottom: 4px;
}

.preset-btn {
  flex: 1;
  padding: 8px 4px;
  font-size: 14px;
  font-weight: 700;
  border: 1.5px solid var(--primary);
  border-radius: 10px;
  background: var(--primary-weak);
  color: var(--primary);
  cursor: pointer;
  transition: background 0.1s, transform 0.08s;
  -webkit-tap-highlight-color: transparent;
}

.preset-btn:active {
  background: var(--primary-soft);
  transform: scale(0.96);
}
/* 入力済みの品目を開いた直後: いまの数を薄く出す（打ち始めると置き換わる） */
.qty-display.current { color: var(--text-muted); flex-direction: column; gap: 0; }
.qty-current-tag { font-size: 11px; font-weight: 600; letter-spacing: 0; }
/* 前後の品目への送り: 幕とシートは出し直さず、中身だけ横に入れ替える（品目・在庫のシートと同じ動き） */
.modal-overlay.cf-swap, .cf-swap .modal-sheet { animation: none; }
.cf-from-next > :not(.sheet-handle) { animation: cfFromNext .24s cubic-bezier(.2,.8,.2,1); }
.cf-from-prev > :not(.sheet-handle) { animation: cfFromPrev .24s cubic-bezier(.2,.8,.2,1); }
@keyframes cfFromNext { from { transform: translateX(28%); opacity: 0; } to { transform: none; opacity: 1; } }
@keyframes cfFromPrev { from { transform: translateX(-28%); opacity: 0; } to { transform: none; opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .cf-from-next > *, .cf-from-prev > * { animation: none; } }
</style>
