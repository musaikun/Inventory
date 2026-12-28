<script setup lang="ts">
// チャットの入力: 返信の印・@メンションの候補・入力欄と送信。
// Enter で送る（Shift+Enter で改行）。送るのは親（返信の引用を付けて送り、引用を外す）。
import LineIcon from './LineIcon.vue'
import { ref, computed, nextTick, onMounted } from 'vue'
import type { ChatReply } from '../utils/chatText'

interface Person { id: string; name: string; isMe: boolean }
const props = defineProps<{ replyTo: ChatReply | null; people: readonly Person[] }>()
const emit = defineEmits<{ send: [text: string]; 'cancel-reply': [] }>()

const inputText    = ref('')
const inputRef     = ref<HTMLTextAreaElement | null>(null)
const showMentions = ref(false)
const mentionQuery = ref('')
const mentionStart = ref(0)

function focus(): void { inputRef.value?.focus() }
defineExpose({ focus })

onMounted(() => { nextTick(() => focus()) })

function onSend(): void {
  const text = inputText.value.trim()
  if (!text) return
  emit('send', text)
  inputText.value = ''
  showMentions.value = false
  nextTick(() => {
    if (inputRef.value) inputRef.value.value = ''
    inputRef.value?.focus()
  })
}

function onKeydown(e: KeyboardEvent): void {
  if (e.key === 'Enter' && !e.shiftKey) {
    e.preventDefault()
    onSend()
  }
}

// ── @メンション
function onInput(): void {
  const el = inputRef.value
  if (!el) return
  inputText.value = el.value

  // カーソル手前の最後の @ を検出
  const before   = el.value.slice(0, el.selectionStart)
  const atMatch  = before.match(/@(\w*)$/)
  if (atMatch) {
    mentionQuery.value = atMatch[1] ?? ''
    mentionStart.value = el.selectionStart - atMatch[0].length
    showMentions.value = true
  } else {
    showMentions.value = false
  }
}

const mentionCandidates = computed(() => {
  const q = mentionQuery.value.toLowerCase()
  return props.people.filter(p => !p.isMe && p.name.toLowerCase().includes(q))
})

function insertMention(name: string): void {
  const el      = inputRef.value
  if (!el) return
  const cur     = el.value
  const after   = cur.slice(el.selectionStart)
  const newText = cur.slice(0, mentionStart.value) + '@' + name + ' ' + after
  inputText.value = newText
  el.value = newText
  showMentions.value = false
  nextTick(() => {
    const pos = mentionStart.value + name.length + 2
    el.setSelectionRange(pos, pos)
    el.focus()
  })
}
</script>

<template>
  <!-- 返信インジケータ -->
  <div v-if="replyTo" class="reply-indicator">
    <span class="reply-ind-icon"><LineIcon name="undo" /></span>
    <div class="reply-ind-content">
      <span class="reply-ind-sender">{{ replyTo.senderName }} への返信</span>
      <span class="reply-ind-text">{{ replyTo.text }}</span>
    </div>
    <button class="reply-ind-cancel" aria-label="返信をやめる" @click="emit('cancel-reply')"><LineIcon name="close" /></button>
  </div>

  <!-- @メンション候補 -->
  <div v-if="showMentions && mentionCandidates.length" class="mention-popup">
    <button
      v-for="p in mentionCandidates"
      :key="p.id"
      class="mention-item"
      @mousedown.prevent="insertMention(p.name)"
    >
      @{{ p.name }}
    </button>
  </div>

  <!-- 入力エリア -->
  <div class="chat-input-area">
    <textarea
      ref="inputRef"
      v-model="inputText"
      class="chat-input"
      placeholder="メッセージ… Shift+Enterで改行"
      rows="1"
      maxlength="500"
      @keydown="onKeydown"
      @input="onInput"
    ></textarea>
    <button
      class="chat-send-btn"
      :disabled="!inputText.trim()"
      @click="onSend"
    >送信</button>
  </div>
</template>

<style scoped>
/* ── 返信インジケータ ── */
.reply-indicator {
  display: flex;
  align-items: center;
  gap: 8px;
  padding: 8px 14px;
  background: var(--primary-weak);
  border-top: 1.5px solid var(--primary-border);
  flex-shrink: 0;
}

.reply-ind-icon {
  font-size: 16px;
  color: var(--primary);
  flex-shrink: 0;
}

.reply-ind-content {
  flex: 1;
  display: flex;
  flex-direction: column;
  min-width: 0;
}

.reply-ind-sender {
  font-size: 11px;
  font-weight: 700;
  color: var(--primary);
}

.reply-ind-text {
  font-size: 12px;
  color: var(--text-muted);
  white-space: nowrap;
  overflow: hidden;
  text-overflow: ellipsis;
}

.reply-ind-cancel {
  background: none;
  border: none;
  font-size: 18px;
  color: var(--text-muted);
  cursor: pointer;
  padding: 2px 6px;
  flex-shrink: 0;
}

/* ── @メンション候補 ── */
.mention-popup {
  background: #fff;
  border: 1.5px solid var(--border);
  border-radius: 12px;
  margin: 0 12px;
  overflow: hidden;
  flex-shrink: 0;
  box-shadow: 0 -4px 16px rgba(0, 0, 0, 0.1);
}

.mention-item {
  display: block;
  width: 100%;
  padding: 12px 16px;
  background: none;
  border: none;
  border-bottom: 1px solid var(--border);
  text-align: left;
  font-size: 14px;
  font-weight: 700;
  color: var(--primary);
  cursor: pointer;
}
.mention-item:last-child { border-bottom: none; }
.mention-item:active { background: var(--primary-weak); }

/* ── 入力エリア ── */
.chat-input-area {
  display: flex;
  align-items: flex-end;
  gap: 8px;
  padding: 10px 12px 14px;
  border-top: 1.5px solid var(--border);
  background: #fff;
  flex-shrink: 0;
  padding-bottom: max(14px, env(safe-area-inset-bottom));
}

.chat-input {
  flex: 1;
  min-height: 42px;
  max-height: 120px;
  padding: 10px 14px;
  font-size: 15px;
  line-height: 1.5;
  border: 2px solid var(--border);
  border-radius: 22px;
  background: var(--surface);
  resize: none;
  outline: none;
  font-family: inherit;
  overflow-y: auto;
}
.chat-input:focus { border-color: var(--primary); }

.chat-send-btn {
  flex-shrink: 0;
  background: var(--accent);
  color: var(--on-accent);
  border: none;
  border-radius: 22px;
  padding: 10px 18px;
  font-size: 14px;
  font-weight: 700;
  cursor: pointer;
  height: 42px;
  white-space: nowrap;
}
.chat-send-btn:disabled {
  background: var(--border);
  color: var(--text-muted);
  cursor: default;
}
.chat-send-btn:not(:disabled):active {
  background: var(--accent);
}
</style>
