<script setup lang="ts">
import { askConfirm } from '../composables/askConfirm.js'
import LineIcon from './LineIcon.vue'
import ChatMessageList from './ChatMessageList.vue'
import ChatActionSheet from './ChatActionSheet.vue'
import ChatComposer from './ChatComposer.vue'
import { ref, computed } from 'vue'
import { useSync, broadcastMessage, broadcastMessageDelete } from '../composables/useSync.js'
import { deviceId } from '../composables/useDeviceId.js'
import { useEscapeKey } from '../composables/useEscapeKey.js'
import { chatMsgsOf, type ChatMsg, type ChatReply } from '../utils/chatText'

const emit = defineEmits<{ close: [] }>()
useEscapeKey(() => emit('close'))

const { state, participantList, messages } = useSync()
const list = computed(() => chatMsgsOf(messages))
// 名前は参加者の情報（unknown）から来るので文字にそろえる
const people = computed(() => participantList.value.map(p => ({ id: p.id, name: String(p.name), isMe: p.isMe })))

const replyTo     = ref<ChatReply | null>(null)
const composerRef = ref<InstanceType<typeof ChatComposer> | null>(null)

// ── 送信 ──────────────────────────────────────────────────────────────────────
function onSend(text: string) {
  broadcastMessage(text, replyTo.value)
  replyTo.value = null
}

// ── 返信 ──────────────────────────────────────────────────────────────────────
function setReply(msg: ChatMsg) {
  replyTo.value = { id: msg.id, text: msg.text, senderName: msg.senderName }
  composerRef.value?.focus()
}

// ── 長押しメニュー（LINE風: 返信 / 送信取り消し）───────────────────────────────
const actionMsg = ref<ChatMsg | null>(null)   // 操作対象メッセージ
let _pressTimer: ReturnType<typeof setTimeout> | undefined

function onPressStart(msg: ChatMsg) {
  clearTimeout(_pressTimer)
  _pressTimer = setTimeout(() => { actionMsg.value = msg }, 450)
}
function onPressEnd() {
  clearTimeout(_pressTimer)
  _pressTimer = undefined
}
function closeActions() {
  actionMsg.value = null
}
function actionReply() {
  if (actionMsg.value) setReply(actionMsg.value)
  closeActions()
}
async function actionUnsend() {
  const m = actionMsg.value
  closeActions()
  if (!m || m.senderId !== deviceId) return   // 自分のメッセージのみ
  if (!await askConfirm({ title: 'このメッセージの送信を取り消しますか？', body: '全員の画面から消え、記録にも残りません。', ok: '取り消す', cancel: 'やめる', danger: true })) return
  broadcastMessageDelete(m.id)
}
</script>

<template>
  <div class="modal-overlay" @click.self="$emit('close')">
    <div class="chat-sheet pt-sheet">
      <!-- ヘッダー -->
      <div class="chat-header">
        <span class="chat-title"><LineIcon name="chat" /> チャット</span>
        <span class="chat-room">招待 {{ state.roomCode }}</span>
        <button class="chat-close-btn" aria-label="閉じる" @click="$emit('close')"><LineIcon name="close" /></button>
      </div>

      <!-- メッセージリスト -->
      <ChatMessageList
        :messages="list" :my-id="deviceId"
        @press-start="onPressStart" @press-end="onPressEnd" @act="actionMsg = $event"
      />

      <!-- 長押しメニュー（返信 / 送信取り消し） -->
      <ChatActionSheet
        v-if="actionMsg"
        :text="actionMsg.text" :mine="actionMsg.senderId === deviceId"
        @reply="actionReply" @unsend="actionUnsend" @close="closeActions"
      />

      <!-- 返信の印・@メンション候補・入力 -->
      <ChatComposer
        ref="composerRef"
        :reply-to="replyTo" :people="people"
        @send="onSend" @cancel-reply="replyTo = null"
      />
    </div>
  </div>
</template>

<style scoped>
/* ── シート全体 ── */
.chat-sheet {
  position: fixed;
  bottom: 0;
  left: 0;
  right: 0;
  height: 85vh;
  height: 85dvh;
  background: #fff;
  border-radius: 20px 20px 0 0;
  display: flex;
  flex-direction: column;
  overflow: hidden;
  box-shadow: 0 -4px 32px rgba(0, 0, 0, 0.18);
  z-index: 500;
}

/* ── ヘッダー ── */
.chat-header {
  display: flex;
  align-items: center;
  gap: 10px;
  padding: 16px 16px 12px;
  border-bottom: 1.5px solid var(--border);
  flex-shrink: 0;
}

.chat-title {
  font-size: 16px;
  font-weight: 800;
  color: var(--text);
}

.chat-room {
  font-size: 12px;
  font-weight: 700;
  color: var(--primary);
  background: var(--primary-weak);
  padding: 2px 10px;
  border-radius: 20px;
  letter-spacing: 0.05em;
}

.chat-close-btn {
  margin-left: auto;
  background: none;
  border: none;
  font-size: 22px;
  line-height: 1;
  color: var(--text-muted);
  cursor: pointer;
  padding: 4px 8px;
  border-radius: 8px;
}
.chat-close-btn:active { background: var(--border); }
</style>
