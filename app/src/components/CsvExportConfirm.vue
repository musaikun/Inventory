<script setup lang="ts">
// 棚卸の CSV の書き出し。App.vue から移した（TS-001 段階A）。
// 親が start() を呼ぶ。未入力・在庫0の品目があれば確認を出し、無ければそのまま保存する。保存したら saved を出す。
// 確認は棚卸の画面にいる間だけ見せる（active）。画面を離れても中身は持ち、戻るとまた出る（移す前と同じ）。
import { ref } from 'vue'
import { useInventory } from '../composables/useInventory.js'
import { useConfig } from '../composables/useConfig.js'
import { localDateKey } from '../utils/localDate.js'

defineProps({ active: { type: Boolean, default: false } })
const emit = defineEmits(['saved'])
const { inventory, exportCSV } = useInventory()
const { config } = useConfig()

const zeroItems     = ref<string[]>([])  // 数量0品目
const unfilledItems = ref<string[]>([])  // 未入力品目

function start() {
  const zeros    = Object.entries(inventory)
    .filter(([, e]) => e.qty === 0)
    .map(([item]) => item)
  const unfilled = config.order
    .filter(item => !(item in inventory))

  if (zeros.length > 0 || unfilled.length > 0) {
    zeroItems.value     = zeros
    unfilledItems.value = unfilled
    return
  }
  doExport()
}

function doExport() {
  zeroItems.value     = []
  unfilledItems.value = []
  const csv  = exportCSV()
  const date = localDateKey()
  const blob = new Blob(['\uFEFF' + csv], { type: 'text/csv;charset=utf-8' })
  const url  = URL.createObjectURL(blob)
  const a    = document.createElement('a')
  a.href     = url
  a.download = `棚卸_${date}.csv`
  document.body.appendChild(a)
  a.click()
  document.body.removeChild(a)
  URL.revokeObjectURL(url)
  emit('saved')
}

defineExpose({ start })
</script>

<template>
  <div v-if="active && (zeroItems.length || unfilledItems.length)" class="modal-overlay" @click.self="zeroItems = []; unfilledItems = []">
    <div class="modal-sheet">
      <div class="sheet-handle"></div>
      <div class="sheet-title">確認してください</div>
      <template v-if="unfilledItems.length">
        <div class="zero-confirm-msg">以下の品目が<strong>未入力</strong>のため数量空欄でCSVに含まれます。</div>
        <ul class="zero-list">
          <li v-for="item in unfilledItems" :key="item" class="unfilled-item">{{ item }}</li>
        </ul>
      </template>
      <template v-if="zeroItems.length">
        <div class="zero-confirm-msg" :style="unfilledItems.length ? 'margin-top:12px' : ''">以下の品目が<strong>在庫0</strong>として記録されます。</div>
        <ul class="zero-list">
          <li v-for="item in zeroItems" :key="item">{{ item }}</li>
        </ul>
      </template>
      <div class="actions">
        <button class="btn btn-secondary" @click="zeroItems = []; unfilledItems = []">戻る</button>
        <button class="btn btn-success" @click="doExport">このまま保存</button>
      </div>
    </div>
  </div>
</template>
