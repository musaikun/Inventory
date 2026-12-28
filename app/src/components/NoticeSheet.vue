<script setup lang="ts">
/** お知らせを登録（UX-001）。送れなければ中身を残し、同じ id で送り直す（二重に出さない） */
import { ref } from 'vue'
import { askConfirm } from '../composables/askConfirm.js'
import { useEscapeKey } from '../composables/useEscapeKey.js'

const props = defineProps<{ send: (item: { id: string, title: string, body: string }) => Promise<boolean> }>()
const emit = defineEmits<{ close: [] }>()
const id = 'nt_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 10)
const title = ref(''), body = ref(''), busy = ref(false), err = ref('')
async function close() {
  if (busy.value) return
  if ((title.value.trim() || body.value.trim()) && !await askConfirm({ title: '入力中のお知らせを捨てて閉じますか？', ok: '捨てて閉じる', cancel: '続ける', danger: true })) return
  emit('close')
}
async function submit() {
  if (busy.value || !title.value.trim() || !body.value.trim()) return
  busy.value = true; err.value = ''
  const ok = await props.send({ id, title: title.value.trim(), body: body.value.trim() })
  busy.value = false
  if (ok) emit('close')
  else err.value = '登録できませんでした。通信を確認して、もう一度押してください'
}
useEscapeKey(() => { void close() })
</script>

<template>
  <Teleport to="body">
    <div class="shade pt-fade" @click.self="close">
      <form role="dialog" aria-modal="true" aria-label="お知らせを登録" class="pt-sheet" @submit.prevent="submit">
        <strong>お知らせを登録</strong>
        <label>件名<input v-model="title" type="text" maxlength="60" /></label>
        <label>内容<textarea v-model="body" rows="4" maxlength="500"></textarea></label>
        <small>店の全員のホームに30日間出て、通知をオンにしている人には通知も届きます。</small>
        <p v-if="err" role="alert">{{ err }}</p>
        <footer>
          <button type="button" :disabled="busy" @click="close">キャンセル</button>
          <button type="submit" class="go" :disabled="busy || !title.trim() || !body.trim()">{{ busy ? '登録中…' : '登録' }}</button>
        </footer>
      </form>
    </div>
  </Teleport>
</template>

<style scoped>
.shade { position: fixed; inset: 0; z-index: 210; display: flex; align-items: flex-end; justify-content: center; background: #092c3e55; }
form { display: grid; gap: 12px; width: min(100%, 520px); max-height: 90dvh; overflow: auto; box-sizing: border-box; padding: 20px 18px calc(16px + env(safe-area-inset-bottom)); border-radius: 22px 22px 0 0; background: var(--surface, #fff); color: var(--text); }
strong { font-size: 18px; }
label { display: grid; gap: 6px; font-size: 14px; color: #526570; }
input, textarea { box-sizing: border-box; width: 100%; min-height: 48px; padding: 12px; border: 1px solid #c9d8df; border-radius: 12px; background: transparent; font: inherit; font-size: 16px; color: var(--text); resize: vertical; }
small { font-size: 12.5px; color: #526570; }
p { margin: 0; font-size: 13.5px; color: #b91c1c; }
footer { display: grid; grid-template-columns: 2fr 3fr; gap: 8px; }
button { min-height: 48px; border: 1px solid #c9d8df; border-radius: 12px; background: transparent; font: inherit; font-weight: 700; color: #526570; }
.go { border: 0; background: var(--accent); color: var(--on-accent); }
button:disabled { opacity: .5; }
</style>
