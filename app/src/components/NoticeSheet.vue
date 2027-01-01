<script setup lang="ts">
/** お知らせを登録（UX-001）。送れなければ中身を残し、同じ id で送り直す（二重に出さない） */
import { ref } from 'vue'
import FormPage from './FormPage.vue'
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
  <FormPage icon="chat" title="お知らせを追加" :ok="busy ? '登録中…' : '登録'" :busy="busy" :disabled="!title.trim() || !body.trim()" :err="err" @close="close" @submit="submit">
    <label>件名<input v-model="title" type="text" class="wf-t" maxlength="60" /></label>
    <label>内容<textarea v-model="body" rows="6" maxlength="500"></textarea></label>
    <small>店の全員のホームに30日間出て、通知をオンにしている人には通知も届きます。</small>
  </FormPage>
</template>
