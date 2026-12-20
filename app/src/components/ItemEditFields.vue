<script setup lang="ts">
// 品目の編集の欄（単価・名前の付いた並び替えの値）。品目名・数・単位は数量シートが持つ
defineProps<{
  axisNames: readonly string[]
  existingTagsA: readonly string[]
  existingTagsB: readonly string[]
}>()
const price = defineModel<string>('price', { required: true })
const tagA  = defineModel<string>('tagA', { required: true })
const tagB  = defineModel<string>('tagB', { required: true })
</script>

<template>
  <!-- 1つの塊にする（前後送りの動きはシートの直下の要素ごとにかかる） -->
  <div class="edit-fields">
    <!-- 単価（編集モードのみ） -->
    <div class="price-row">
      <span class="price-label">単価</span>
      <input
        type="number"
        v-model="price"
        min="0"
        step="1"
        inputmode="numeric"
        placeholder="金額（任意）"
        class="price-input"
      />
      <span class="price-yen">円</span>
    </div>

    <!-- 汎用軸（編集モード・名前が設定されている軸のみ） -->
    <div v-if="axisNames?.[0]" class="genre-row">
      <span class="genre-label">{{ axisNames[0] }}</span>
      <input type="text" v-model="tagA" maxlength="20" list="axisA-list"
             :placeholder="axisNames[0] + 'を入力'" class="price-input" />
      <datalist id="axisA-list">
        <option v-for="v in existingTagsA" :key="v" :value="v" />
      </datalist>
    </div>
    <div v-if="axisNames?.[1]" class="genre-row">
      <span class="genre-label">{{ axisNames[1] }}</span>
      <input type="text" v-model="tagB" maxlength="20" list="axisB-list"
             :placeholder="axisNames[1] + 'を入力'" class="price-input" />
      <datalist id="axisB-list">
        <option v-for="v in existingTagsB" :key="v" :value="v" />
      </datalist>
    </div>
  </div>
</template>

<style scoped>
.price-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}
.price-label {
  font-size: 13px;
  font-weight: 700;
  color: var(--text-muted);
  flex-shrink: 0;
}
.price-input {
  flex: 1;
  border: 2px solid var(--border);
  border-radius: 10px;
  padding: 9px 12px;
  font-size: 14px;
  font-weight: 600;
  outline: none;
}
.price-input:focus { border-color: var(--primary); }
.price-yen { font-size: 13px; color: var(--text-muted); flex-shrink: 0; }

/* ジャンル行 */
.genre-row {
  display: flex;
  align-items: center;
  gap: 8px;
  margin-bottom: 8px;
}

.genre-label {
  font-size: 13px;
  font-weight: 700;
  color: var(--text-muted);
  flex-shrink: 0;
}
</style>
