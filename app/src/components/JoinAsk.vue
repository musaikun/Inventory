<script setup lang="ts">
/**
 * 参加申請のやること（kind 'staff_join'）を、その場で承認・お断りする（ホームの行と詳細・User 2026-12-25）。
 * やることの完了はサーバーが付ける（worker の resolveJoinTask）ので、済んだら業務を読み直す。
 * 断ると承認には戻せない（承認できるのは承認待ちの間だけ）ので、断る前に確かめる
 */
import { ref } from 'vue'
import { pullTasks, type Task } from '../composables/useTasks.js'
import { staffAction } from '../composables/useAuth.js'
import { askConfirm } from '../composables/askConfirm.js'
import { errorText } from '../utils/errorText.js'

const props = defineProps<{ task: Task }>()
const busy = ref(false), err = ref('')
async function act(action: 'approve' | 'reject') {
  const id = props.task.refId
  if (busy.value || typeof id !== 'string' || !id) return
  busy.value = true
  err.value = ''
  try {
    if (action === 'reject' && !await askConfirm({ title: '参加の申請を断りますか？', body: `${props.task.text.split('。')[0]}。\n断ると、この申請はあとから承認できません。`, ok: '断る', danger: true })) return
    try { await staffAction(id, action) } catch (e) { err.value = errorText(e, '送れませんでした。電波の届くところでもう一度押してください') }
    await pullTasks().catch(() => false)   // ほかの管理者が先に決めていたときも、読み直せば消える
  } finally { busy.value = false }
}
</script>

<template>
  <div class="ja">
    <p v-if="err" class="ja-err" role="alert">{{ err }}</p>
    <button type="button" class="ja-b" :disabled="busy" @click="act('reject')">断る</button>
    <button type="button" class="ja-b pri" :disabled="busy" @click="act('approve')">承認</button>
  </div>
</template>

<style scoped>
.ja { flex-basis: 100%; display: flex; flex-wrap: wrap; justify-content: flex-end; gap: 8px; padding: 0 0 8px; }
.ja-b { min-width: 88px; min-height: 44px; padding: 0 16px; border: 1px solid #bcd3d9; border-radius: 12px; background: #fff; color: #303130; font: inherit; font-size: 14px; font-weight: 700; cursor: pointer; }
.ja-b.pri { border-color: var(--accent); background: var(--accent); color: var(--on-accent); }
.ja-b:disabled { opacity: .5; cursor: default; }
.ja-err { flex-basis: 100%; margin: 0; font-size: 13px; color: #a43a35; }
</style>
