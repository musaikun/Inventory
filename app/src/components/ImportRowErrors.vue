<script setup lang="ts">
// 取込で読めなかった行（行番号・列名・元の値・理由をそのまま出す）と、その行を外して進む確かめ。
// 納品の取込（DeliveryImportModal）と過去の棚卸の取込（PastStocktakeImportModal）が使う
export interface ImportRowError { line?: number, columnLabel: string, value: string, reason: string, name?: string }
defineProps<{ errors: readonly ImportRowError[] }>()
const acknowledged = defineModel<boolean>('acknowledged', { default: false })
</script>

<template>
  <div v-if="errors.length" class="err-block" role="alert">
    <div class="err-head">取り込めない値が{{ errors.length }}行あります</div>
    <div class="err-list">
      <div v-for="(e, i) in errors.slice(0, 20)" :key="i" class="err-row">
        <span class="err-line">{{ e.line }}行目</span>
        <span class="err-col">{{ e.columnLabel }}{{ e.name ? `（${e.name}）` : '' }}</span>
        <span class="err-val">「{{ e.value }}」</span>
        <span class="err-why">{{ e.reason }}</span>
      </div>
      <p v-if="errors.length > 20" class="err-more">ほか{{ errors.length - 20 }}行</p>
    </div>
    <label class="err-ack">
      <input v-model="acknowledged" type="checkbox" />
      この{{ errors.length }}行を取り込まずに進む
    </label>
  </div>
</template>

<style scoped>
.err-block { border: 1px solid #fecaca; background: #fef2f2; border-radius: 10px; padding: 10px 12px; margin-bottom: 12px; }
.err-head { font-size: 13px; font-weight: 800; color: #b91c1c; margin-bottom: 6px; }
.err-list { max-height: 180px; overflow-y: auto; }
.err-row { display: flex; flex-wrap: wrap; gap: 6px; font-size: 12px; line-height: 1.6; padding: 3px 0; }
.err-line { color: #b45309; font-weight: 800; min-width: 56px; }
.err-col  { color: #1f3d45; }
.err-val  { color: #7f1d1d; font-weight: 700; word-break: break-all; }
.err-why  { color: #587076; }
.err-more { font-size: 12px; color: #587076; margin: 4px 0 0; }
.err-ack { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 700; color: #7f1d1d; margin-top: 8px; cursor: pointer; }
.err-ack input { width: 16px; height: 16px; }
</style>
