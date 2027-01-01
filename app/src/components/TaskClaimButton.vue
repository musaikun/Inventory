<script setup lang="ts">
import { computed, ref, onMounted } from 'vue'
import { isMeId } from '../composables/useDeviceId.js'
import { isAdmin, loadStaffNames, currentStaff, isAuthenticated, staffNames } from '../composables/useAuth.js'
import { shopCode } from '../composables/storeShopCode.js'
import { isAssignedToMe, isAutoTask, isEvent, isTaskSyncing, pullTasks, type Task } from '../composables/useTasks.js'
import { useToast } from '../composables/useToast.js'
import { hasFlow } from '../services/taskFlow.js'
import { apiFetch, ApiError } from '../utils/api.js'

const props = defineProps<{ task?: Task | null, detail?: boolean, menu?: boolean, part?: 'top' | 'more' }>()   // part: 詳細で、答えるもの・引き受ける（top）／担当の変更・引き継ぎ・取り消し（more）に分ける。
// detail: 詳細の画面、menu: 長押しのメニュー。どちらでもなければ一覧の行（「!」と依頼中だけ）
const emit = defineEmits<{ attention:[id:string] }>()
const target = ref('')
const replacement = ref('')
const alternatives = computed(() => staffNames.value.filter(p => p.id !== props.task?.assigneeId))
const canForce = computed(() => {
  const t = props.task
  return props.part !== 'top' && props.detail && t && t.reassignment !== undefined && isAdmin.value && isAuthenticated.value &&
    ((t.assign === 'person' && t.assigneeId) || (t.assign === 'none' && hasFlow(t))) && !t.doneAt && !t.deletedAt && !t.visibility && !t.kind &&
    !isAutoTask(t) && !isEvent(t) && alternatives.value.length > 0
})
const candidates = computed(() => staffNames.value.filter(p => !isMeId(p.id)))
onMounted(() => { if (props.detail && props.task?.handoff) void loadStaffNames() })
const messages = {
  force:'担当を変更しました', ack:'担当変更を確認しました',
  claim:'引き受けました', release:'担当を「誰でも」に戻しました', offer:'引き継ぎを依頼しました',
  accept:'引き継ぎました', decline:'辞退しました', cancel:'依頼を取り消しました', dismiss:'確認しました',
}
const busy = ref(false)
const { toastMsg, toastType, toastShow, showToast } = useToast()
type ClaimTask = NonNullable<typeof props.task>
/** 担当の変更を扱わない（保存前・済み・消した・管理者だけ・自動・イベント・未ログイン） */
function outOfScope(t: ClaimTask): boolean {
  return typeof t.claimed !== 'boolean' || !t.updatedAt || !!t.doneAt || !!t.deletedAt || !!t.visibility ||
    !!t.kind || isAutoTask(t) || isEvent(t) || !isAuthenticated.value || !shopCode.value
}
/** 自分が引き受けていれば手放す、誰でもの仕事なら引き受ける */
function claimOrRelease(t: ClaimTask) {
  if (t.claimed && isAssignedToMe(t)) return 'release'
  if (!t.claimed && t.assign === 'anyone' && !t.assigneeId &&
      (currentStaff.value || staffNames.value.some(s => !s.owner))) return 'claim'
  return undefined
}
const whole = computed(() => {
  const t = props.task
  if (t?.reassignment && !props.detail) return 'notice'
  if (!t || outOfScope(t)) return undefined
  if (t.handoff === 'received') return 'received'
  if (isAssignedToMe(t) && (t.handoff === 'sent' || t.handoff === 'declined')) return t.handoff
  if (!props.detail && !props.menu) return undefined   // 行には時刻と担当だけ（User 2026-12-28）
  return claimOrRelease(t)
})
const action = computed(() => (!props.part || (props.part === 'more') === (whole.value === 'release') ? whole.value : undefined))
const canOffer = computed(() => props.part !== 'top' && props.detail && props.task?.handoff === 'none' &&
  !props.task.doneAt && !props.task.deletedAt && !props.task.visibility && !props.task.kind &&
  !isAutoTask(props.task) && !isEvent(props.task) && isAuthenticated.value &&
  isAssignedToMe(props.task) && candidates.value.length > 0)
/** 押せない（強制で替える人が選べない・送り中・引き継ぎ先が無い） */
function blocked(a: keyof typeof messages): boolean {
  if (a === 'force' && (!canForce.value || !alternatives.value.some(p => p.id === replacement.value))) return true
  return busy.value || (a === 'offer' && !target.value)
}
const targetOf = (a: keyof typeof messages) => (a === 'offer' ? target.value : a === 'force' ? replacement.value : undefined)
async function change(assignmentAction:keyof typeof messages) {
  const t = props.task, code = shopCode.value, staff = currentStaff.value
  if (!t || !code || blocked(assignmentAction)) return
  if (isTaskSyncing(t.id)) return showToast('保存中です。少し待ってからお試しください')
  if (!navigator.onLine) return showToast('オンラインで操作してください')
  busy.value = true
  try {
    await apiFetch(`/store/${code}/tasks`, {
      method: 'POST', body: JSON.stringify({ claimTaskId:t.id, expectedAt:t.updatedAt, assignmentAction, targetId:targetOf(assignmentAction),
        noticeAt:assignmentAction === 'ack' ? t.reassignment : undefined }),
    })
    if (code !== shopCode.value || staff !== currentStaff.value) return
    replacement.value = ''
    target.value = ''
    showToast(messages[assignmentAction], 2200, 'success')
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
  <div v-if="part !== 'more' && detail && task?.reassignment" class="offer">
    <strong>管理者による担当変更</strong>
    <p>{{ isAssignedToMe(task) ? 'あなたが新しい担当です。' : 'あなたは担当から外れました。' }}</p>
    <button type="button" class="accept" :disabled="busy" @click="change('ack')">担当変更を確認</button>
  </div>
  <details v-if="canForce && task" class="offer">
    <summary>担当を変更</summary>
    <p v-if="task.assign === 'none'">担当を決めて、その人に通知します。</p>
    <p v-else>{{ task.assigneeName || '現在の担当者' }}さんから、承諾を待たずに変更します。変更前後の担当者に通知します。</p>
    <p v-if="task.handoff === 'sent' || task.handoff === 'received'">進行中の引き継ぎ依頼は取り消されます。</p>
    <select v-model="replacement" aria-label="新しい担当者" :disabled="busy">
      <option value="">担当者を選択</option>
      <option v-for="p in alternatives" :key="p.id" :value="p.id">{{ p.name || 'スタッフ' }}</option>
    </select>
    <button class="accept" type="button" :disabled="!replacement || busy" @click="change('force')">今すぐ変更</button>
  </details>
  <details v-if="canOffer" class="offer">
    <summary>引き継ぎを依頼</summary>
    <p>相手が引き受けるまで、あなたが担当です。</p>
    <select v-model="target" aria-label="引き継ぎ先" :disabled="busy">
      <option value="">スタッフを選択</option>
      <option v-for="p in candidates" :key="p.id" :value="p.id">{{ p.name || (p.owner ? 'オーナー' : 'スタッフ') }}</option>
    </select>
    <button class="accept" type="button" :disabled="!target || busy" @click="change('offer')">依頼する</button>
  </details>
  <div v-if="detail && action === 'received'" class="offer">
    <p>{{ task?.assigneeName || '担当者' }}さんからの引き継ぎ依頼</p>
    <button class="accept" type="button" :disabled="busy" @click="change('accept')">引き受ける</button>
    <button class="claim" type="button" :disabled="busy" @click="change('decline')">辞退する</button>
  </div>
  <div v-else-if="detail && (action === 'sent' || action === 'declined')" class="offer">
    <p>{{ staffNames.find(p => p.id === task?.handoffTo)?.name || '相手' }}さん{{ action === 'sent' ? 'に依頼中です' : 'が辞退しました' }}。担当はあなたです。</p>
    <button class="claim" type="button" :disabled="busy" @click="change(action === 'sent' ? 'cancel' : 'dismiss')">{{ action === 'sent' ? '依頼を取り消す' : '確認しました' }}</button>
  </div>
  <button v-else-if="task && (action === 'notice' || action === 'received' || action === 'declined')" type="button" class="attention"
    :aria-label="task.text + (action === 'notice' ? 'の担当変更を確認' : 'の引き継ぎを確認')" @click.stop="emit('attention',task.id)">!</button>
  <span v-else-if="action === 'sent'" class="mine">依頼中</span>
  <button v-else-if="action === 'claim' || action === 'release'" type="button" :class="['claim', { pri: detail && action === 'claim' }]" :disabled="busy" @click.stop="change(action === 'claim' ? 'claim' : 'release')">
    {{ busy ? '更新中…' : action === 'claim' ? '引き受ける' : '引き受けを取り消す' }}
  </button>
  <Teleport v-if="toastShow" to="body"><div class="toast" :data-type="toastType" role="status">{{ toastMsg }}</div></Teleport>
</template>
<style scoped>
.attention { flex:none; width:44px; height:44px; border:0; cursor:pointer; background:radial-gradient(circle,#ffedc8 13px,transparent 14px); color:#914200; font-size:18px; font-weight:800 }
.offer { background:#f6f7f6; padding:10px 14px; border-radius:14px; font-size:14px; color:#174647 }
.offer summary { cursor:pointer; line-height:44px; font-weight:700 }
.offer select,.accept { min-height:44px; max-width:100%; border-radius:10px; padding:0 10px; font-size:16px }
.accept { background:var(--accent); color:var(--on-accent); border:0; margin:6px 12px 6px 0 }
.accept:disabled { opacity:.5 }
.claim,.mine { flex:none; font-size:12px; font-weight:700; color:#2c2d2c }
.claim { min-height:44px; border:none; background:transparent; padding:0 6px; cursor:pointer; text-decoration:underline; text-underline-offset:3px }
.claim.pri { min-height:46px; border-radius:12px; background:var(--accent); color:var(--on-accent); font-size:15px; font-weight:800; text-decoration:none }
.claim:disabled { opacity:.55 }
</style>
