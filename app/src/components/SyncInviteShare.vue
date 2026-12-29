<script setup lang="ts">
// 招待リンクを送る: リンクのコピー・端末の共有・LINE・メール、QR コードの出し入れ。
import LineIcon from './LineIcon.vue'
import { ref } from 'vue'
import { inviteText, lineShareUrl, mailShareHref } from '../utils/inviteShare'

const props = defineProps<{ url: string; label: string; qrDataUrl: string; showQR: boolean }>()
const emit = defineEmits<{ 'toggle-qr': [] }>()

const urlCopied = ref(false)
const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

async function onCopyUrl(): Promise<void> {
  const url = props.url
  if (!url) return
  try {
    await navigator.clipboard.writeText(url)
    urlCopied.value = true
    setTimeout(() => urlCopied.value = false, 1500)
  } catch { /* 端末が対応しない・利用者が取り消した */ }
}

async function onNativeShare(): Promise<void> {
  const url = props.url
  if (!url) return
  try {
    await navigator.share({ title: `${props.label}への招待`, text: inviteText(props.label), url })
  } catch { /* ユーザーがキャンセル */ }
}

function onShareLine(): void {
  if (!props.url) return
  window.open(lineShareUrl(props.label, props.url), '_blank', 'noopener')
}

function onShareMail(): void {
  if (!props.url) return
  window.location.href = mailShareHref(props.label, props.url)
}
</script>

<template>
  <div class="share-section">
    <div class="share-label">招待リンクを送る</div>
    <button class="share-url-row" @click="onCopyUrl">
      <span class="share-url-text">{{ url }}</span>
      <span class="share-url-copy"><LineIcon :name="urlCopied ? 'check' : 'copy'" /></span>
    </button>
    <div class="share-btns">
      <button v-if="canNativeShare" class="share-btn share-btn-native" @click="onNativeShare">
        <LineIcon name="upload" tone /> 共有
      </button>
      <button class="share-btn share-btn-line" @click="onShareLine">
        <span class="share-btn-ico"><LineIcon name="chat" tone /></span> LINE
      </button>
      <button class="share-btn share-btn-mail" @click="onShareMail">
        <span class="share-btn-ico"><LineIcon name="mail" tone /></span> メール
      </button>
    </div>
  </div>

  <button class="btn btn-secondary qr-toggle-btn" @click="emit('toggle-qr')">
    <LineIcon :name="showQR ? 'up' : 'qr'" /> {{ showQR ? 'QRコードを閉じる' : 'QRコードを表示' }}
  </button>

  <div v-if="showQR && qrDataUrl" class="qr-wrap">
    <img :src="qrDataUrl" alt="参加QR" class="qr-img" />
    <div class="qr-hint">このQRコードを読み取ると参加できます</div>
  </div>
</template>

<style scoped>
/* ── 招待リンク共有 ── */
.share-section {
  margin-bottom: 16px;
}

.share-label {
  font-size: 12px;
  color: var(--text-muted);
  font-weight: 700;
  margin-bottom: 8px;
}

.share-url-row {
  display: flex;
  align-items: center;
  gap: 8px;
  width: 100%;
  padding: 10px 12px;
  background: #f6fafb;
  border: 1.5px solid var(--border);
  border-radius: 10px;
  cursor: pointer;
  margin-bottom: 8px;
  -webkit-tap-highlight-color: transparent;
  text-align: left;
}
.share-url-row:active { background: #edf5f7; }

.share-url-text {
  flex: 1;
  min-width: 0;
  font-size: 12px;
  color: var(--text);
  font-family: 'SF Mono', 'Menlo', monospace;
  overflow: hidden;
  text-overflow: ellipsis;
  white-space: nowrap;
}

.share-url-copy {
  flex-shrink: 0;
  font-size: 14px;
}

.share-btns {
  display: flex;
  gap: 8px;
}

.share-btn {
  flex: 1;
  display: flex;
  align-items: center;
  justify-content: center;
  gap: 4px;
  padding: 11px 8px;
  border: none;
  border-radius: 10px;
  font-size: 13px;
  font-weight: 700;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
  transition: opacity 0.15s;
}
.share-btn:active { opacity: 0.8; }

.share-btn-native { background: #e3e5e4; color: #3730a3; }
.share-btn-line   { background: #06c755; color: #fff; }
.share-btn-mail   { background: #edf5f7; color: #1f3d45; }
.share-btn-ico    { font-size: 13px; }

/* ── QR ── */
.qr-wrap {
  text-align: center;
  margin-bottom: 16px;
  padding: 14px;
  background: white;
  border: 1.5px solid var(--border);
  border-radius: 14px;
}
.qr-img {
  display: inline-block;
  border-radius: 8px;
}
.qr-hint {
  margin-top: 8px;
  font-size: 11px;
  color: var(--text-muted);
  line-height: 1.5;
}

.qr-toggle-btn {
  width: 100%;
  margin-bottom: 12px;
  font-size: 14px;
}
</style>
