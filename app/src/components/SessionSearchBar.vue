<script setup lang="ts">
// 棚卸・発注の画面の検索欄: 連続の声の帯・文字の検索・声のボタン・バーコード（App.vue から移した・TS-001 段階A）。
// 外から触るのは入力欄の focus と blur だけ（App の searchInputRef がこの component を指す）
import { ref, computed } from 'vue'
import LineIcon from './LineIcon.vue'
import VoiceButton from './VoiceButton.vue'
import { useConfig } from '../composables/useConfig.js'
import { searchText, searchStatus, showBarcode } from '../composables/sessionScreenState.js'

defineProps({ continuousMode: { type: Boolean, default: false }, isListening: { type: Boolean, default: false } })
const emit = defineEmits(['force-stop', 'text-search', 'search-focus', 'voice-toggle'])
const { config } = useConfig()

const inputEl = ref<HTMLInputElement | null>(null)
defineExpose({ focus: () => inputEl.value?.focus(), blur: () => inputEl.value?.blur() })

const hasBarcodedItems = computed(() => Object.keys(config.codes ?? {}).length > 0)
// 検索欄のバーコード（📷）ボタンは一旦隠す（User 2026-10-07。読み取り自体は残す）
const BARCODE_BUTTON = false
</script>

<template>
  <section class="voice-section">
    <div v-if="continuousMode" class="continuous-banner">
      <span class="continuous-pulse"></span>
      <span class="continuous-status">{{ isListening ? '聞いています…' : '認識停止中' }}</span>
      <button class="continuous-stop-btn" @click="emit('force-stop')">■ 停止</button>
    </div>

    <div class="search-row">
      <input
        ref="inputEl"
        v-model="searchText"
        type="text"
        :class="['search-input', searchStatus]"
        placeholder="例：コーヒー&#x3000;（音声 or 入力）"
        enterkeyhint="search"
        @keyup.enter="emit('text-search')"
        @focus="emit('search-focus')"
      />
      <VoiceButton
        :is-listening="isListening"
        :continuous-mode="continuousMode"
        @toggle="emit('voice-toggle')"
      />
      <button class="search-btn" title="検索" @click="emit('text-search')"><LineIcon name="search" /></button>
      <!-- バーコードのある品目があるときだけ（☰ から移した・User決定 2026-10-04） -->
      <button v-if="BARCODE_BUTTON && hasBarcodedItems" class="search-btn barcode-btn" type="button" title="バーコードスキャン" aria-label="バーコードスキャン" @click="showBarcode = true"><LineIcon name="camera" /></button>
    </div>

  </section>
</template>

<style scoped>
.barcode-btn { background: var(--surface); color: var(--primary); border: 1.5px solid var(--primary-border); font-size: 20px; }
</style>
