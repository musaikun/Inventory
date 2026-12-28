<script setup lang="ts">
// 意見を集めるシート: 設定などから開く「フィードバック」。App.vue から移した（TS-001 段階A）。開くのは親から openFeedback() で。
// 3回目の完了の後に出していた「レビューのお願い」は消した（店の棚卸はいつもルームに載り、出る道が無かった・User 2026-12-13）。
import LineIcon from './LineIcon.vue'
import { ref } from 'vue'
import { STORAGE_KEYS } from '../utils/storageKeys.js'
import { useLayerWhile } from '../composables/useEscapeKey.js'
import { track } from '../utils/analytics.js'

// ── フィードバック ─────────────────────────────────────────────────────────────
const showFeedback      = ref(false)
const feedbackText      = ref('')
const feedbackSent      = ref(false)

function openFeedback() {
  feedbackText.value = ''
  feedbackSent.value = false
  showFeedback.value = true
  track('feedback_opened')
}

function submitFeedback() {
  const text = feedbackText.value.trim()
  if (!text) return
  track('feedback_submitted', { text })
  feedbackSent.value = true
  setTimeout(() => { showFeedback.value = false }, 2000)
}

// 以前のレビューのお願いが端末に残した値（2026-12-13 にやめた。開いたときに消す）
try {
  localStorage.removeItem(STORAGE_KEYS.completedCountLegacy)
  localStorage.removeItem(STORAGE_KEYS.reviewPromptedLegacy)
} catch { /* 消せなくても動く */ }

useLayerWhile(() => showFeedback.value, () => { showFeedback.value = false })

defineExpose({ openFeedback })
</script>

<template>
  <!-- フィードバックモーダル -->
  <div v-if="showFeedback" class="feedback-overlay" @click.self="showFeedback = false">
    <div class="feedback-sheet">
      <div class="sheet-handle"></div>
      <div class="feedback-title">フィードバック</div>
      <template v-if="!feedbackSent">
        <p class="feedback-desc">ご意見・ご要望・不具合などをお聞かせください</p>
        <textarea
          v-model="feedbackText"
          class="feedback-textarea"
          placeholder="例：〇〇の操作がわかりにくかった、△△の機能が欲しい"
          rows="5"
          autofocus
        ></textarea>
        <div class="feedback-actions">
          <button class="btn btn-secondary" @click="showFeedback = false">キャンセル</button>
          <button class="btn btn-primary" :disabled="!feedbackText.trim()" @click="submitFeedback">送信</button>
        </div>
      </template>
      <div v-else class="feedback-thanks">
        <div class="feedback-thanks-icon"><LineIcon name="check" /></div>
        <div class="feedback-thanks-text">ありがとうございます！</div>
      </div>
    </div>
  </div>

</template>

<style scoped>
/* ── フィードバック モーダル ── */
.feedback-overlay {
  position: fixed;
  inset: 0;
  background: rgba(0, 0, 0, 0.5);
  z-index: 3500;
  display: flex;
  align-items: flex-end;
  justify-content: center;
}

.feedback-sheet {
  background: #fff;
  border-radius: 20px 20px 0 0;
  padding: 20px 20px calc(32px + env(safe-area-inset-bottom, 0px));
  width: 100%;
  max-width: 480px;
  box-shadow: 0 -4px 24px rgba(0, 0, 0, 0.15);
  animation: pt-up var(--pt-dur) var(--pt-ease);
}

.feedback-title {
  font-size: 17px;
  font-weight: 800;
  color: var(--text);
  margin-bottom: 6px;
  text-align: center;
}

.feedback-desc {
  font-size: 13px;
  color: var(--text-muted);
  text-align: center;
  margin: 0 0 16px;
  line-height: 1.5;
}

.feedback-textarea {
  width: 100%;
  padding: 12px 14px;
  font-size: 15px;
  border: 2px solid var(--border);
  border-radius: 12px;
  outline: none;
  resize: none;
  font-family: inherit;
  color: var(--text);
  background: var(--bg);
  box-sizing: border-box;
  margin-bottom: 14px;
  -webkit-appearance: none;
  line-height: 1.5;
}
.feedback-textarea:focus { border-color: var(--primary); }

.feedback-actions {
  display: flex;
  gap: 10px;
}
.feedback-actions .btn { flex: 1; padding: 14px; font-size: 15px; }

.feedback-skip {
  display: block;
  margin: 12px auto 0;
  background: none;
  border: none;
  font-size: 13px;
  color: var(--text-muted);
  cursor: pointer;
  padding: 6px 12px;
  -webkit-tap-highlight-color: transparent;
}

.feedback-thanks {
  display: flex;
  flex-direction: column;
  align-items: center;
  padding: 16px 0 8px;
  gap: 10px;
}
.feedback-thanks-icon {
  width: 56px;
  height: 56px;
  border-radius: 50%;
  background: #d1fae5;
  color: #065f46;
  font-size: 26px;
  font-weight: 800;
  display: flex;
  align-items: center;
  justify-content: center;
}
.feedback-thanks-text {
  font-size: 16px;
  font-weight: 700;
  color: var(--text);
}

</style>
