<script setup lang="ts">
// ルームに入る前の名前の入力（App.vue から移した・TS-001 段階A）
import { deviceName } from '../composables/useDeviceId.js'
const pendingName = defineModel('name', { type: String, default: '' })
const pendingNameError = defineModel('error', { type: Boolean, default: false })
const emit = defineEmits(['confirm', 'cancel'])
</script>

<template>
  <div class="name-modal-overlay" @click.self="emit('cancel')">
    <div class="name-modal-sheet">
      <div class="sheet-handle"></div>
      <div class="name-modal-title">参加者の名前を入力してください</div>
      <div v-if="deviceName" class="name-modal-prev">前回: {{ deviceName }}</div>
      <input
        v-model="pendingName"
        class="name-modal-input"
        :class="{ error: pendingNameError }"
        type="text"
        placeholder="名前（例: Aさん、田中）"
        maxlength="20"
        autocomplete="off"
        spellcheck="false"
        @input="pendingNameError = false"
        @keyup.enter="emit('confirm')"
      />
      <div v-if="pendingNameError" class="name-modal-error">名前を入力してください</div>
      <div class="name-modal-actions">
        <button class="btn btn-secondary" @click="emit('cancel')">キャンセル</button>
        <button class="btn btn-primary" @click="emit('confirm')">参加する</button>
      </div>
    </div>
  </div>
</template>

<style scoped src="./nameModal.css"></style>
<style scoped>
.name-modal-input {
  width: 100%;
  padding: 14px 16px;
  font-size: 16px;
  font-weight: 600;
  border: 2px solid var(--border);
  border-radius: 12px;
  outline: none;
  box-sizing: border-box;
  margin-bottom: 16px;
  color: var(--text);
  background: var(--bg);
  -webkit-appearance: none;
}
.name-modal-input:focus { border-color: var(--primary); }
.name-modal-input.error { border-color: var(--danger); }

.name-modal-error {
  font-size: 12px;
  font-weight: 600;
  color: var(--danger);
  margin: -10px 0 12px;
}
</style>
