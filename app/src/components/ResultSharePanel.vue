<script setup lang="ts">
// 完了した棚卸の結果を「アプリの見た目のまま」渡すパネル（リンク・端末の共有・LINE・メール・閲覧期限）。
// 渡した相手には金額が出ない（Worker の _sanitizeForGuest が単価・小計・在庫金額を落とす）→ services/resultShare.js
import { ref, computed } from 'vue'
import LineIcon from './LineIcon.vue'
import { resultShareText, viewDaysRemaining } from '../services/resultShare.js'
import { isSnapshotDirty } from '../utils/snapshotSync.js'

const props = defineProps<{ snapshot: object; url: string }>()

const urlCopied  = ref(false)
const canNativeShare = typeof navigator !== 'undefined' && typeof navigator.share === 'function'

const shareUrl      = computed(() => props.url)
const shareDaysLeft = computed(() => viewDaysRemaining(props.snapshot))
const shareExpired  = computed(() => shareDaysLeft.value === 0)

// 端末で訂正したが、まだサーバーへ送れていない。リンク自体は開けるが、相手に見えるのは
// **訂正前の内容**。送信できた時点で解消するので、共有は止めずに事実だけ書く。
const shareStale = computed(() => isSnapshotDirty(props.snapshot))

async function onCopyShareUrl() {
  if (!shareUrl.value) return
  try {
    await navigator.clipboard.writeText(shareUrl.value)
    urlCopied.value = true
    setTimeout(() => urlCopied.value = false, 1500)
  } catch { /* 権限が無い環境では黙って何もしない（URLは画面に出ている） */ }
}

async function onNativeShareResult() {
  if (!shareUrl.value) return
  try {
    await navigator.share({ title: '棚卸結果', text: resultShareText(props.snapshot), url: shareUrl.value })
  } catch { /* ユーザーがキャンセル */ }
}

function onShareResultLine() {
  if (!shareUrl.value) return
  const text = `${resultShareText(props.snapshot)}\n${shareUrl.value}`
  window.open(`https://line.me/R/msg/text/?${encodeURIComponent(text)}`, '_blank', 'noopener')
}

function onShareResultMail() {
  if (!shareUrl.value) return
  const subject = encodeURIComponent('棚卸結果の共有')
  const body    = encodeURIComponent(`${resultShareText(props.snapshot)}\n\n${shareUrl.value}`)
  window.location.href = `mailto:?subject=${subject}&body=${body}`
}
</script>

<template>
  <div class="share-panel">
    <div class="share-label">結果を共有</div>
    <p class="share-note">
      リンクを開いた人は、この画面と同じ品目一覧とレポートを見られます。
      <strong>レポートの在庫金額・前回比の金額も見えます。</strong>
    </p>
    <button class="share-url-row" @click="onCopyShareUrl">
      <span class="share-url-text">{{ shareUrl }}</span>
      <span class="share-url-copy"><LineIcon :name="urlCopied ? 'check' : 'copy'" /></span>
    </button>
    <div class="share-btns">
      <button v-if="canNativeShare" class="share-btn" @click="onNativeShareResult"><LineIcon name="upload" tone /> 共有</button>
      <button class="share-btn" @click="onShareResultLine"><LineIcon name="chat" tone /> LINE</button>
      <button class="share-btn" @click="onShareResultMail"><LineIcon name="mail" tone /> メール</button>
    </div>
    <div v-if="shareStale" class="share-expiry expired">
      <LineIcon name="alert" /> この端末の訂正がまだ送信されていません。いまリンクを開くと訂正前の内容が表示されます
    </div>
    <div :class="['share-expiry', { expired: shareExpired }]">
      <template v-if="shareExpired"><LineIcon name="alert" /> 閲覧期間が終了しています。リンクを開いても表示されません</template>
      <template v-else-if="shareDaysLeft">閲覧できるのはあと{{ shareDaysLeft }}日です</template>
    </div>
  </div>
</template>

<style scoped>
/* ── 結果の共有 ── */
.share-panel {
  padding: 12px 14px 14px;
  border-bottom: 1px solid var(--border, #e3e3e3);
  background: var(--surface-2, #fafafa);
}
.share-label { font-size: 13px; font-weight: 700; margin-bottom: 6px; }
.share-note  { font-size: 12px; line-height: 1.5; margin: 0 0 8px; opacity: .85; }
.share-url-row {
  display: flex; align-items: center; gap: 8px; width: 100%;
  padding: 8px 10px; border: 1px solid var(--border, #ddd); border-radius: 8px;
  background: var(--surface, #fff); text-align: left; cursor: pointer;
}
.share-url-text {
  flex: 1; min-width: 0; font-size: 12px;
  overflow: hidden; text-overflow: ellipsis; white-space: nowrap;
}
.share-url-copy { flex: none; font-size: 14px; }
.share-btns { display: flex; gap: 8px; margin-top: 8px; }
.share-btn {
  flex: 1; padding: 9px 6px; font-size: 13px; border-radius: 8px;
  border: 1px solid var(--border, #ddd); background: var(--surface, #fff); cursor: pointer;
}
.share-expiry { margin-top: 8px; font-size: 12px; opacity: .8; }
.share-expiry.expired { color: var(--danger, #c0392b); opacity: 1; font-weight: 600; }
</style>
