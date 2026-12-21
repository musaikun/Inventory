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
        class="name-modal-input"
        :class="{ error: pendingNameError }"
        type="text"
        v-model="pendingName"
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

<style scoped>
.name-modal-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0,0,0,0.5);
  z-index: 3000;
  display: flex;
  align-items: flex-end;
  justify-content: center;
}

.name-modal-sheet {
  background: #fff;
  border-radius: 20px 20px 0 0;
  padding: 20px 20px 40px;
  width: 100%;
  max-width: 480px;
  box-shadow: 0 -4px 24px rgba(0,0,0,0.15);
  animation: pt-up var(--pt-dur) var(--pt-ease);   /* 下から（D-066・style.css） */
}

.name-modal-title {
  font-size: 16px;
  font-weight: 800;
  color: var(--text);
  margin-bottom: 14px;
  text-align: center;
}

.name-modal-prev {
  font-size: 12px;
  color: var(--text-muted);
  text-align: center;
  margin-bottom: 10px;
}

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

.name-modal-actions {
  display: flex;
  gap: 10px;
}
.name-modal-actions .btn {
  flex: 1;
  padding: 14px;
  font-size: 15px;
}
</style>
