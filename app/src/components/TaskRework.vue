<script setup lang="ts">
import { computed, ref } from 'vue'
import { askText } from '../composables/askConfirm.js'
import { shopCode } from '../composables/storeShopCode.js'
import { currentStaff, isAuthenticated } from '../composables/useAuth.js'
import { isTaskSyncing, pullTasks, type Task } from '../composables/useTasks.js'
import { useToast } from '../composables/useToast.js'
import { apiFetch, ApiError } from '../utils/api.js'

const props = defineProps<{task:Task}>()
const emit = defineEmits<{changed:[]}>()
const busy = ref(false)
const {toastMsg,toastShow,toastType,showToast} = useToast()
const action = computed(() => {
  const t=props.task
  if (!t.doneAt || !t.rework || !isAuthenticated.value || !shopCode.value) return
  if (t.rework==='received' || t.rework==='mine') return 'reopen'
  if (t.rework==='sent') return 'withdrawRework'
  if (t.rework==='other') return 'requestRework'
})
const labels = {reopen:'未完了に戻す',requestRework:'再対応を依頼',withdrawRework:'依頼を取り消す'}
const success = {reopen:'未完了に戻しました',requestRework:'再対応を依頼しました',withdrawRework:'依頼を取り消しました'}
async function run() {
  const {id,updatedAt,text}=props.task
  const code=shopCode.value, staff=currentStaff.value, op=action.value
  if (busy.value || !op || !updatedAt) return
  if (!navigator.onLine || isTaskSyncing(id)) return showToast('通信と保存が完了してからお試しください')
  busy.value=true
  try {
    const reason=op==='requestRework' ? await askText({title:labels[op],body:'「'+text+'」を完了した人に理由を伝えます。完了記録はそのまま残ります。',placeholder:'再対応が必要な理由',maxLength:200,ok:'依頼する',allowEmpty:false}) : ''
    if (reason===null || (op==='requestRework' && !reason.trim())) return
    if (code!==shopCode.value || staff!==currentStaff.value || props.task.id!==id || action.value!==op || props.task.updatedAt!==updatedAt) return
    try {
      await apiFetch(`/store/${code}/tasks`,{method:'POST',body:JSON.stringify({claimTaskId:id,expectedAt:updatedAt,assignmentAction:op,reason})})
      showToast(success[op],2200,'success')
    } catch (e) {
      showToast(e instanceof ApiError && e.status===409 ? '完了状態や依頼が変わりました' : '変更を確認できませんでした',3000,'error')
    }
    if (code===shopCode.value && staff===currentStaff.value) {
      if (!await pullTasks()) showToast('最新の業務を取得できません。再読み込みしてください')
      emit('changed')
    }
  } finally { busy.value=false }
}
</script>
<template>
  <div v-if="task.doneAt && task.rework" class="rework">
    <strong v-if="task.rework==='received'">再対応の依頼</strong>
    <span v-else-if="task.rework==='pending' || task.rework==='sent'">再対応を依頼中</span>
    <p v-if="task.reworkReason">{{ task.reworkReason }}</p>
    <button v-if="action" type="button" :disabled="busy" @click="run">{{ labels[action] }}</button>
  </div>
  <Teleport v-if="toastShow" to="body"><div class="toast" role="status" :data-type="toastType">{{ toastMsg }}</div></Teleport>
</template>
<style scoped>
.rework { font-size:13px; color:#21535a; overflow-wrap:anywhere; min-width:0 }
.rework p { margin:5px 0; white-space:pre-wrap }
.rework button { min-height:44px; background:transparent; border:0; color:#11645c; font-weight:700; padding:4px; cursor:pointer }
</style>
