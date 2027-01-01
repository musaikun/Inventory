<script setup lang="ts">
/**
 * 済んだ業務の再対応（モックの receipt）。依頼（理由・期限）→ 完了した人が 対応する／対応不要 → 依頼した人が確認するか管理者へ。
 * 管理者は理由を付けて未完了に戻せる。詳細の帯の1つめのボタンから開くシートの中身（出し分けは taskUndo.ts・送るのは親）
 */
import { ref } from 'vue'
import { askText } from '../composables/askConfirm.js'
import { canRequestRework, reworkOps, type ReworkOp } from '../composables/taskUndo.js'
import type { TaskActionInput } from '../composables/useTaskAction.js'
import type { Task } from '../composables/useTasks.js'
import { hasFlow } from '../services/taskFlow.js'

defineProps<{ task: Task, busy: boolean }>()
const emit = defineEmits<{ run: [op: string, done: string, input: TaskActionInput | (() => Promise<TaskActionInput | null>)] }>()
function run(o: ReworkOp) {
  const why = o.why
  emit('run', o.op, o.done, async () => {
    if (!why) return {}
    const reason = await askText({ title: o.label, placeholder: why.hint, ok: why.ok, body: why.body, maxLength: 200, allowEmpty: false })
    return reason?.trim() ? { reason } : null
  })
}
// 依頼は、理由と期限をその場で入れる
const reason = ref(''), due = ref(''), err = ref('')
function request() {
  const text = reason.value.trim()
  err.value = !text ? '理由を入力してください' : due.value && !(Date.parse(due.value) > Date.now()) ? '未来の日時を選んでください' : ''
  if (!err.value) emit('run', 'requestRework', '再対応を依頼しました', { reason: text, ...(due.value ? { due: new Date(due.value).toISOString() } : {}) })
}
</script>
<template>
  <button v-for="o in reworkOps(task)" :key="o.op" type="button" class="l" :disabled="busy" @click="run(o)">{{ o.label }}</button>
  <form v-if="canRequestRework(task)" @submit.prevent="request">
    <h4>再対応を依頼</h4>
    <p>完了した人に理由を伝えます。完了の記録はそのまま残ります。</p>
    <label>理由<textarea v-model="reason" rows="2" maxlength="200" placeholder="再対応が必要な理由"></textarea></label>
    <label v-if="hasFlow(task)">期限（任意）<input v-model="due" type="datetime-local" /></label>
    <p v-if="err" role="alert">{{ err }}</p>
    <button type="submit" class="go" :disabled="busy">依頼する</button>
  </form>
</template>
<style scoped>
label { display: grid; gap: 4px; margin: 8px 0; font-size: 14px; font-weight: 700; }
textarea, input { box-sizing: border-box; width: 100%; min-height: 44px; padding: 8px 10px; border: 1.5px solid #7f9aa3; border-radius: 10px; background: #fff; color: var(--text); font: inherit; font-size: 16px; }
.go { width: 100%; min-height: 46px; margin-top: 4px; border: 0; border-radius: 12px; background: var(--accent); color: var(--on-accent); font: inherit; font-size: 15px; font-weight: 800; cursor: pointer; }
.go:disabled { opacity: .5; }
</style>
