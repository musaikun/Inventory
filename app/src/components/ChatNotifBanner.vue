<script setup lang="ts">
// チャットの知らせ（画面の上から下りてくる帯）。App.vue から移した（TS-001 段階A）。
// 親が show(text, senderName) で出す。3.5 秒で消え、押しても消える。
import { ref } from 'vue'

const chatNotif = ref<{ text: string, senderName: string } | null>(null)
let chatNotifTimer: ReturnType<typeof setTimeout> | undefined
function show(text: string, senderName = '') {
  clearTimeout(chatNotifTimer)
  chatNotif.value = { text, senderName }
  chatNotifTimer  = setTimeout(() => { chatNotif.value = null }, 3500)
}

defineExpose({ show })
</script>

<template>
  <!-- LINE風チャット通知バナー（上部スライドイン） -->
  <Transition name="chat-notif">
    <div v-if="chatNotif" class="chat-notif-banner" @click="chatNotif = null">
      <div class="chat-notif-sender">{{ chatNotif.senderName }}</div>
      <div class="chat-notif-text">{{ chatNotif.text }}</div>
    </div>
  </Transition>
</template>

<style scoped>
/* ── LINE風チャット通知バナー ── */
.chat-notif-banner {
  position: fixed;
  top: 0;
  left: 0;
  right: 0;
  z-index: 4000;
  background: rgba(15, 23, 42, 0.93);
  backdrop-filter: blur(6px);
  color: #f6fafb;
  padding: 14px 18px calc(14px + env(safe-area-inset-top, 0px));
  padding-top: calc(14px + env(safe-area-inset-top, 0px));
  display: flex;
  flex-direction: column;
  gap: 3px;
  cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}

.chat-notif-sender {
  font-size: 11px;
  font-weight: 700;
  color: var(--primary-mid);
  letter-spacing: 0.04em;
}

.chat-notif-text {
  font-size: 14px;
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  line-height: 1.4;
}

.chat-notif-enter-active { transition: transform 0.25s ease, opacity 0.2s ease; }
.chat-notif-leave-active  { transition: transform 0.3s ease,  opacity 0.25s ease; }
.chat-notif-enter-from,
.chat-notif-leave-to      { transform: translateY(-100%); opacity: 0; }
</style>
