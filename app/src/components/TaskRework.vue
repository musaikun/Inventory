<script setup lang="ts">
/**
 * 済んだ業務の再対応（モックの receipt）。依頼（理由・期限）→ 完了した人が 対応する／対応不要 → 依頼した人が確認するか管理者へ。
 * 管理者は理由を付けて未完了に戻せる。期限・回答・管理者の操作は、対応する Worker（hasFlow）のときだけ出す
 */
import { computed, ref } from 'vue'
import { askText, type TextOpts } from '../composables/askConfirm.js'
import { shopCode } from '../composables/storeShopCode.js'
import { isAdmin, isAuthenticated } from '../composables/useAuth.js'
import type { Task } from '../composables/useTasks.js'
import { useTaskAction } from '../composables/useTaskAction.js'
import { hasFlow } from '../services/taskFlow.js'

const props = defineProps<{ task: Task }>()
const emit = defineEmits<{ changed: [] }>()
const { busy, act, toastMsg, toastShow, toastType } = useTaskAction()

interface Op { op: string, label: string, done: string, ask?: Omit<TextOpts, 'title'> }
const REOPEN: Op = { op: 'reopen', label: '未完了に戻す', done: '未完了に戻しました' }
const why = (placeholder: string, ok: string, body = '') => ({ placeholder, ok, body, maxLength: 200, allowEmpty: false })
const ops = computed((): Op[] => {
  const t = props.task
  if (!t.doneAt || !t.rework || !isAuthenticated.value || !shopCode.value) return []
  const flow = hasFlow(t), out: Op[] = []
  if (t.rework === 'received') {
    out.push(flow ? { ...REOPEN, label: '対応する' } : REOPEN)
    if (flow) out.push({ op: 'declineRework', label: '対応不要', done: '回答を送りました', ask: why('対応しなくてよい理由', '送る', '依頼した人に理由を伝えます。完了のまま残ります。') })
  } else if (t.rework === 'mine') out.push(REOPEN)
  else if (t.rework === 'sent') {
    out.push(t.reworkAnswer ? { op: 'withdrawRework', label: '確認しました', done: '回答を確認しました' } : { op: 'withdrawRework', label: '依頼を取り消す', done: '依頼を取り消しました' })
    if (flow && !t.reworkEscalated && !isAdmin.value) out.push({ op: 'escalateRework', label: '管理者に確認を依頼', done: '管理者に依頼しました' })
  }
  if (flow && isAdmin.value && t.rework !== 'mine' && t.rework !== 'received') {
    out.push({ op: 'adminReopen', label: '理由を付けて未完了に戻す', done: '未完了に戻しました', ask: why('未完了に戻す理由', '戻す', '完了した人に理由を伝えます。') })
    if (t.rework === 'pending') out.push({ op: 'settleRework', label: '完了のまま依頼を終える', done: '依頼を終えました' })
  }
  return out
})
async function run(o: Op) {
  const ask = o.ask
  await act(() => props.task, o.op, o.done, async () => {
    if (!ask) return {}
    const reason = await askText({ title: o.label, ...ask })
    return reason?.trim() ? { reason } : null
  })
  emit('changed')
}

// 依頼は、理由と期限をその場で入れる
const canRequest = computed(() => props.task.rework === 'other' && !!props.task.doneAt && isAuthenticated.value && !!shopCode.value)
const open = ref(false), reason = ref(''), due = ref(''), err = ref('')
async function request() {
  const text = reason.value.trim()
  if (!text) { err.value = '理由を入力してください'; return }
  if (due.value && !(Date.parse(due.value) > Date.now())) { err.value = '未来の日時を選んでください'; return }
  err.value = ''
  if (await act(() => props.task, 'requestRework', '再対応を依頼しました', { reason: text, ...(due.value ? { due: new Date(due.value).toISOString() } : {}) })) { open.value = false; reason.value = ''; due.value = '' }
  emit('changed')
}
const when = (iso: string) => { const d = new Date(iso); return `${d.getMonth() + 1}/${d.getDate()} ${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` }
</script>
<template>
  <div v-if="task.doneAt && task.rework" class="rework">
    <strong v-if="task.rework === 'received'">再対応の依頼</strong>
    <span v-else-if="task.rework === 'pending' || task.rework === 'sent'">{{ task.reworkEscalated ? '管理者の確認待ち' : task.reworkAnswer ? '対応不要の回答' : '再対応を依頼中' }}</span>
    <p v-if="task.reworkReason">{{ task.reworkReason }}</p>
    <p v-if="task.reworkDue" class="due">{{ when(task.reworkDue) }}まで</p>
    <p v-if="task.reworkAnswer">対応不要の理由：{{ task.reworkAnswer }}</p>
    <button v-for="o in ops" :key="o.op" type="button" :disabled="busy" @click="run(o)">{{ o.label }}</button>
    <button v-if="canRequest && !open" type="button" @click="open = true">再対応を依頼</button>
    <form v-if="canRequest && open" class="ask" @submit.prevent="request">
      <p>完了した人に理由を伝えます。完了の記録はそのまま残ります。</p>
      <label>理由<textarea v-model="reason" rows="2" maxlength="200" placeholder="再対応が必要な理由"></textarea></label>
      <label v-if="hasFlow(task)">期限（任意）<input v-model="due" type="datetime-local" /></label>
      <p v-if="err" class="err" role="alert">{{ err }}</p>
      <button type="submit" :disabled="busy">依頼する</button><button type="button" :disabled="busy" @click="open = false">キャンセル</button>
    </form>
  </div>
  <Teleport v-if="toastShow" to="body"><div class="toast" role="status" :data-type="toastType">{{ toastMsg }}</div></Teleport>
</template>
<style scoped>
.rework { font-size:13px; color:#21535a; overflow-wrap:anywhere; min-width:0 }
.rework p { margin:5px 0; white-space:pre-wrap }
.rework .due { font-weight:700 }
.rework .err { color:#a43a35 }
.rework button { min-height:44px; background:transparent; border:0; color:#11645c; font-weight:700; padding:4px; margin-right:10px; cursor:pointer }
.ask label { display:grid; gap:4px; margin:6px 0; font-weight:700 }
.ask textarea,.ask input { box-sizing:border-box; width:100%; min-height:44px; padding:8px 10px; border:1px solid var(--border,#cad7db); border-radius:10px; background:var(--surface,#fff); color:var(--text); font:inherit; font-size:16px }
</style>
