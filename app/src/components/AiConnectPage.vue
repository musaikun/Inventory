<script setup lang="ts">
// AI の「つなぐ」→ pantops の「許可する」画面（OAuth の同意・docs/mcp-server.md）。
// Claude・ChatGPT などで pantops をつなぐと、AI がこの画面（?ai-connect=…）を開く。
// 管理者（オーナーを含む）が、この店に何を許すかを選んで「許可する」。断っても AI のアプリへ戻る
import { onMounted, ref } from 'vue'
import { isAuthenticated, isAdmin, storeName } from '../composables/useAuth.js'
import { takeAiConnectId, readAiConnect, answerAiConnect } from '../composables/aiConnect.js'
import type { AiConnectRequest, AiConnectScope } from '../composables/aiConnect.js'

const id = takeAiConnectId()
const req = ref<AiConnectRequest | null>(null)
const error = ref('')
const busy = ref(false)
const money = ref(false)
const tasks = ref(true)

onMounted(async () => {
  if (!id) { error.value = 'この依頼は読めません。AI の画面からもう一度つないでください'; return }
  if (!isAuthenticated.value || !isAdmin.value) return
  try {
    req.value = await readAiConnect(id)
    money.value = req.value.scopes.includes('money')
    tasks.value = req.value.scopes.includes('tasks.add')
  } catch (e) {
    error.value = e instanceof Error ? e.message : '依頼を読み取れませんでした'
  }
})

async function answer(allow: boolean) {
  busy.value = true
  error.value = ''
  const scopes: AiConnectScope[] = ['read', ...(money.value ? ['money' as const] : []), ...(tasks.value ? ['tasks.add' as const] : [])]
  try {
    window.location.assign(await answerAiConnect(id, allow, scopes))
  } catch (e) {
    error.value = e instanceof Error ? e.message : '送れませんでした'
    busy.value = false
  }
}

const toApp = () => window.location.replace(window.location.pathname)
</script>

<template>
  <div class="acp">
    <div class="acp-card">
      <h1 class="acp-title">AI とつなぐ</h1>
      <p v-if="!isAuthenticated" class="acp-text">
        pantops にログインしている端末で開いてください。ログインしてから、AI の画面でもう一度つないでください。
      </p>
      <p v-else-if="!isAdmin" class="acp-text">AI とつなげるのは管理者だけです。</p>
      <template v-else-if="req">
        <p class="acp-text">
          <strong>{{ req.clientName }}</strong> が <strong>{{ storeName || 'この店' }}</strong> の pantops を使おうとしています。
        </p>
        <ul class="acp-list">
          <li>品目・前回の棚卸・入出庫・やることを読む</li>
          <li><label><input v-model="tasks" type="checkbox" /> やることを足す</label></li>
          <li><label><input v-model="money" type="checkbox" /> 単価と金額も読む</label></li>
        </ul>
        <p class="acp-note">消す・済みにする・設定を変えることはできません。設定の AI の一覧から、いつでも取り消せます。</p>
        <p class="acp-note">戻り先: {{ req.redirectHost }}</p>
        <button class="acp-btn acp-btn-primary" :disabled="busy" @click="answer(true)">許可する</button>
        <button class="acp-btn acp-btn-link" :disabled="busy" @click="answer(false)">やめる</button>
      </template>
      <div v-if="error" class="acp-error" role="alert">{{ error }}</div>
      <button v-if="error || !isAuthenticated || !isAdmin" class="acp-btn acp-btn-link" @click="toApp">pantops を開く</button>
    </div>
  </div>
</template>

<style scoped>
.acp { min-height: 100dvh; display: flex; align-items: center; justify-content: center; background: var(--bg-secondary, #f6fafb); padding: 24px 16px; }
.acp-card { width: 100%; max-width: 420px; background: #fff; border-radius: 20px; padding: 28px 22px; box-shadow: 0 4px 24px rgba(0, 0, 0, 0.10); }
.acp-title { font-size: 20px; font-weight: 800; color: var(--text); margin: 0 0 12px; text-align: center; }
.acp-text, .acp-error, .acp-note { overflow-wrap: anywhere; }
.acp-text { font-size: 14px; color: var(--text); line-height: 1.7; margin: 0 0 12px; }
.acp-list { font-size: 14px; color: var(--text); line-height: 2; margin: 0 0 12px; padding-left: 20px; }
.acp-note { font-size: 12px; color: var(--text-muted); line-height: 1.6; margin: 0 0 8px; }
.acp-error { font-size: 12px; color: var(--danger); background: #fef2f2; border-radius: 8px; padding: 8px 12px; margin-top: 10px; }
.acp-btn { width: 100%; padding: 13px; font-size: 15px; font-weight: 700; border-radius: 10px; border: none; cursor: pointer; margin-top: 12px; }
.acp-btn-primary { background: var(--primary); color: #fff; }
.acp-btn-primary:disabled { opacity: 0.5; cursor: default; }
.acp-btn-link { background: none; color: var(--text-muted); }
</style>
