<script setup lang="ts">
// チャットのメッセージの一覧: 日付の区切り・お知らせ・自分と相手の吹き出し・返信の引用。
// 増えたときは下の近くにいれば一番下へ、開いたときは必ず一番下へ。
import LineIcon from './LineIcon.vue'
import { ref, nextTick, onMounted, watch } from 'vue'
import { renderText, fmtTime, fmtDate, needsDateSep, type ChatMsg } from '../utils/chatText'

const props = defineProps<{ messages: readonly ChatMsg[]; myId: string }>()
const emit = defineEmits<{ 'press-start': [msg: ChatMsg]; 'press-end': []; act: [msg: ChatMsg] }>()

const listRef = ref<HTMLElement | null>(null)

function isNearBottom(): boolean {
  if (!listRef.value) return true
  const el = listRef.value
  return el.scrollHeight - el.scrollTop - el.clientHeight < 80
}

function scrollToBottom(force = false): void {
  if (!listRef.value) return
  if (force || isNearBottom()) {
    listRef.value.scrollTop = listRef.value.scrollHeight
  }
}

watch(() => props.messages.length, async () => {
  await nextTick()
  scrollToBottom()
})

onMounted(() => { nextTick(() => scrollToBottom(true)) })

// 元メッセージへスクロール
function scrollToMsg(id: string): void {
  const el = document.getElementById(`msg-${id}`)
  if (el) el.scrollIntoView({ behavior: 'smooth', block: 'center' })
}
</script>

<template>
  <div ref="listRef" class="chat-messages">
    <div v-if="messages.length === 0" class="chat-empty">
      <div class="chat-empty-icon"><LineIcon name="chat" tone /></div>
      <div>まだメッセージはありません</div>
      <div class="chat-empty-hint">「牛乳の数あってますか？」など<br>気軽に送りましょう</div>
    </div>

    <template v-for="(msg, idx) in messages" :key="msg.id">
      <!-- 日付区切り -->
      <div v-if="needsDateSep(messages, idx)" class="date-sep">
        <span>{{ fmtDate(msg.timestamp) }}</span>
      </div>

      <!-- システムメッセージ -->
      <div v-if="msg.isSystem" class="msg-system">{{ msg.text }}</div>

      <!-- 通常メッセージ行 -->
      <div
        v-else
        :id="`msg-${msg.id}`"
        class="msg-row"
        :class="{ mine: msg.senderId === myId }"
      >
        <!-- 他者: 送信者名 -->
        <div v-if="msg.senderId !== myId" class="msg-sender-name">
          {{ msg.senderName }}
        </div>

        <div class="msg-body">
          <div
            class="msg-bubble"
            @touchstart.passive="emit('press-start', msg)"
            @touchend.passive="emit('press-end')"
            @touchmove.passive="emit('press-end')"
            @mousedown="emit('press-start', msg)"
            @mouseup="emit('press-end')"
            @mouseleave="emit('press-end')"
            @contextmenu.prevent="emit('act', msg)"
          >
            <!-- 返信引用 -->
            <div
              v-if="msg.replyTo"
              class="msg-quote"
              @click="scrollToMsg(msg.replyTo.id)"
            >
              <span class="msg-quote-sender">{{ msg.replyTo.senderName }}</span>
              <span class="msg-quote-text">{{ msg.replyTo.text }}</span>
            </div>

            <!-- 本文 -->
            <!-- eslint-disable-next-line vue/no-v-html -- renderText は先に全体を escHtml してから mention と改行だけ足す（utils/chatText.ts） -->
            <div class="msg-text" v-html="renderText(msg.text)"></div>
          </div>
        </div>

        <!-- 時刻 -->
        <div class="msg-time">{{ fmtTime(msg.timestamp) }}</div>
      </div>
    </template>
  </div>
</template>

<style scoped>
/* ── メッセージリスト ── */
.chat-messages {
  flex: 1;
  overflow-y: auto;
  padding: 12px 12px 8px;
  display: flex;
  flex-direction: column;
  gap: 2px;
  -webkit-overflow-scrolling: touch;
}

.chat-empty {
  flex: 1;
  display: flex;
  flex-direction: column;
  align-items: center;
  justify-content: center;
  color: var(--text-muted);
  font-size: 14px;
  gap: 8px;
  text-align: center;
  padding: 40px 0;
}
.chat-empty-icon { font-size: 40px; }
.chat-empty-hint { font-size: 12px; line-height: 1.7; margin-top: 4px; }

/* ── システムメッセージ ── */
.msg-system {
  text-align: center;
  font-size: 12px;
  color: var(--text-muted);
  background: #edf5f7;
  padding: 4px 14px;
  border-radius: 20px;
  margin: 6px auto;
  max-width: 85%;
  font-weight: 600;
}

/* ── 日付区切り ── */
.date-sep {
  display: flex;
  align-items: center;
  justify-content: center;
  margin: 10px 0 6px;
}
.date-sep span {
  font-size: 11px;
  color: var(--text-muted);
  background: #edf5f7;
  padding: 3px 12px;
  border-radius: 20px;
  font-weight: 600;
}

/* ── メッセージ行 ── */
.msg-row {
  display: flex;
  flex-direction: column;
  align-items: flex-start;
  max-width: 78%;
  margin-bottom: 6px;
}

.msg-row.mine {
  align-items: flex-end;
  align-self: flex-end;
}

.msg-sender-name {
  font-size: 11px;
  font-weight: 700;
  color: var(--text-muted);
  margin-bottom: 3px;
  padding-left: 4px;
}

/* ── バブルとボディ ── */
.msg-body {
  display: flex;
  align-items: flex-end;
  gap: 6px;
}

.mine .msg-body {
  flex-direction: row-reverse;
}

.msg-bubble {
  background: #edf5f7;
  border-radius: 18px 18px 18px 4px;
  padding: 10px 14px;
  max-width: 100%;
  word-break: break-word;
  cursor: pointer;
  user-select: none;
  -webkit-user-select: none;
  -webkit-touch-callout: none;   /* 長押しで iOS 標準メニューを出さない */
}

.mine .msg-bubble {
  background: var(--primary);
  border-radius: 18px 18px 4px 18px;
}

.msg-text {
  font-size: 15px;
  line-height: 1.55;
  color: var(--text);
}

.mine .msg-text {
  color: #fff;
}

/* @メンション強調 */
:deep(.mention) {
  color: var(--primary);
  font-weight: 700;
}

.mine :deep(.mention) {
  color: var(--primary-border);
  font-weight: 700;
}

/* ── 引用（返信） ── */
.msg-quote {
  background: rgba(0, 0, 0, 0.06);
  border-left: 3px solid rgba(0, 0, 0, 0.2);
  border-radius: 6px;
  padding: 5px 10px;
  margin-bottom: 6px;
  cursor: pointer;
  display: flex;
  flex-direction: column;
  gap: 2px;
}

.mine .msg-quote {
  background: rgba(255, 255, 255, 0.2);
  border-left-color: rgba(255, 255, 255, 0.5);
}

.msg-quote-sender {
  font-size: 11px;
  font-weight: 700;
  color: var(--primary);
}

.mine .msg-quote-sender {
  color: var(--primary-border);
}

.msg-quote-text {
  font-size: 12px;
  color: var(--text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
  max-width: 200px;
}

.mine .msg-quote-text {
  color: rgba(255, 255, 255, 0.75);
}

/* ── 時刻 ── */
.msg-time {
  font-size: 10px;
  color: var(--text-muted);
  margin-top: 3px;
  padding: 0 4px;
}
</style>
