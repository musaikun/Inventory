<script setup lang="ts">
import LineIcon from './LineIcon.vue'
// 数量シートの下のボタン（編集: キャンセル・保存 ／ 数量: キャンセル・後で・確定、
// 入力済みで数を打ったら上書き・足すの結果を並べる ／ 未入力に戻す）
defineProps<{
  isEdit: boolean
  choosing: boolean
  typedQty: number | null
  addedQty: number | null
  unit: string
  existingQty: number | null
  primaryLabel: string
  showUndo: boolean
  undoLabel: string
}>()
const emit = defineEmits<{
  cancel: []
  save: []
  submit: [isAdd: boolean]
  defer: []
  primary: []
  revert: []
}>()
</script>

<template>
  <div v-if="isEdit" class="actions">
    <button class="btn btn-secondary" @click="emit('cancel')">キャンセル</button>
    <button class="btn btn-success" @click="emit('save')">保存</button>
  </div>
  <!-- 「後で」を確定の隣に、同じ大きさで置く。
       数えられない／決められない品目から抜ける道は、ここにしか無い。 -->
  <template v-else>
    <!-- 既に誰かが入れている時の「足す」。確定の仲間なので確定の側へ寄せ、
         キャンセル・後で・確定の3つ並びは崩さない。 -->
    <div v-if="choosing" class="choose-row">
      <button class="choose-btn choose-over" type="button" @click="emit('submit', false)">
        <span class="choose-kind">上書き</span>
        <span class="choose-result">{{ typedQty }}<small>{{ unit }}</small></span>
        <span class="choose-sub">{{ existingQty }} → {{ typedQty }}</span>
      </button>
      <button class="choose-btn choose-add" type="button" @click="emit('submit', true)">
        <span class="choose-kind">足す</span>
        <span class="choose-result">{{ addedQty }}<small>{{ unit }}</small></span>
        <span class="choose-sub">{{ existingQty }} ＋ {{ typedQty }}</span>
      </button>
    </div>
    <div v-if="choosing" class="actions">
      <button class="btn btn-secondary" type="button" @click="emit('cancel')">キャンセル</button>
      <button class="btn btn-later" type="button" title="いま数えられない。あとで数える一覧に入れる" @click="emit('defer')">後で</button>
    </div>
    <div v-else class="actions three-col">
      <button class="btn btn-secondary" type="button" @click="emit('cancel')">キャンセル</button>
      <button
        class="btn btn-later"
        type="button"
        title="いま数えられない。あとで数える一覧に入れる"
        @click="emit('defer')"
      >後で</button>
      <button class="btn btn-success" type="button" @click="emit('primary')">{{ primaryLabel }}</button>
    </div>
  </template>

  <!-- ひとつ前の状態に戻す（入力済みの場合のみ） -->
  <button
    v-if="showUndo"
    class="btn-undo-entry"
    type="button"
    @click="emit('revert')"
  ><LineIcon v-if="undoLabel" name="undo" /> {{ undoLabel }}</button>
</template>

<style scoped>
/* アクション */
.actions {
  display: flex;
  gap: 10px;
  margin-top: 10px;
}

.actions.three-col {
  display: grid;
  grid-template-columns: 1fr 1fr 1fr;
}
/* 「後で」。キャンセル（灰）とも確定（緑）とも違う三つ目の道だと分かる色にする。
   あとで数える印の色（#f97316 系）と揃え、一覧に出る🔖と結び付ける。 */
.btn-later {
  background: #fff7ed;
  color: #9a3412;
  border: 1.5px solid #fdba74;
}
.btn-later:active { background: #ffedd5; }
/* 入力済みの品目で数を打ったとき: 上書き・足すの結果を並べて選ぶ */
.choose-row { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; margin-top: 10px; }
.choose-btn {
  display: flex; flex-direction: column; align-items: center; gap: 2px;
  padding: 10px 8px; border-radius: 12px; border: 2px solid; cursor: pointer;
  font-family: inherit; line-height: 1.2;
}
.choose-over { background: #ecfdf5; border-color: #10b981; color: #065f46; }
.choose-add  { background: var(--primary-weak); border-color: var(--primary); color: var(--primary-deep); }
.choose-over:active { background: #d1fae5; }
.choose-add:active  { background: #dbeafe; }
.choose-kind   { font-size: 13px; font-weight: 700; }
.choose-result { font-size: 28px; font-weight: 800; }
.choose-result small { font-size: 14px; margin-left: 2px; }
.choose-sub    { font-size: 12px; opacity: 0.8; }

.btn-undo-entry {
  display: block;
  width: 100%;
  margin-top: 8px;
  padding: 9px;
  font-size: 12px;
  font-weight: 600;
  color: var(--danger);
  background: transparent;
  border: none;
  cursor: pointer;
  opacity: 0.75;
  -webkit-tap-highlight-color: transparent;
}
.btn-undo-entry:active { opacity: 1; }
</style>
