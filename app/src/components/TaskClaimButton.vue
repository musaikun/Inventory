<script setup lang="ts">
import { computed, ref } from 'vue'
import { currentStaff, isAuthenticated, staffNames } from '../composables/useAuth.js'
import { shopCode } from '../composables/storeShopCode.js'
import { isAssignedToMe, isAutoTask, isEvent, isTaskSyncing, pullTasks, type Task } from '../composables/useTasks.js'
import { useToast } from '../composables/useToast.js'
import { apiFetch, ApiError } from '../utils/api.js'

const props = defineProps<{ task?: Task | null, detail?: boolean }>()
const busy = ref(false)
const { toastMsg, toastType, toastShow, showToast } = useToast()
const action = computed(() => {
  const t = props.task
  if (typeof t?.claimed !== 'boolean' || !t.updatedAt || t.doneAt || t.deletedAt || t.visibility ||
      t.kind || isAutoTask(t) || isEvent(t) || !isAuthenticated.value || !shopCode.value) return
  if (t.claimed && isAssignedToMe(t)) return props.detail ? 'release' : 'mine'
  if (!t.claimed && t.assign === 'anyone' && !t.assigneeId &&
      (currentStaff.value || staffNames.value.some(s => !s.owner))) return 'claim'
})
async function change() {
  const t = props.task, code = shopCode.value, staff = currentStaff.value
  const assignmentAction = action.value
  if (!t || busy.value || !assignmentAction || assignmentAction === 'mine') return
  if (isTaskSyncing(t.id)) return showToast('保存中です。少し待ってからお試しください')
  if (!navigator.onLine) return showToast('オンラインで操作してください')
  busy.value = true
  try {
    await apiFetch(`/store/${code}/tasks`, {
      method: 'POST', body: JSON.stringify({ claimTaskId:t.id, expectedAt:t.updatedAt, assignmentAction }),
    })
    if (code !== shopCode.value || staff !== currentStaff.value) return
    showToast(assignmentAction === 'claim' ? '引き受けました' : '担当を「誰でも」に戻しました', 2200, 'success')
  } catch (err) {
    showToast(err instanceof ApiError && err.status === 409 ? '担当や内容が更新されました' : '担当の変更を確認できませんでした', 3000, 'error')
  } finally {
    if (code === shopCode.value && staff === currentStaff.value && !await pullTasks())
      showToast('最新の担当を取得できません。再読み込みしてください', 3500, 'warning')
    busy.value = false
  }
}
</script>
<template>
  <span v-if="action === 'mine'" class="mine">引き受け済み</span>
  <button v-else-if="action" type="button" class="claim" :disabled="busy" @click.stop="change">
    {{ busy ? '更新中…' : action === 'claim' ? '引き受ける' : '引き受けを取り消す' }}
  </button>
  <Teleport v-if="toastShow" to="body"><div class="toast" :data-type="toastType" role="status">{{ toastMsg }}</div></Teleport>
</template>
<style scoped>
.claim,.mine { flex:none; font-size:12px; font-weight:700; color:#11645c }
.claim { min-height:44px; border:none; background:transparent; padding:0 6px; cursor:pointer; text-decoration:underline; text-underline-offset:3px }
.claim:disabled { opacity:.55 }
</style>
