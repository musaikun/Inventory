<script setup lang="ts">
/**
 * 業務の登録・編集の入口（UX-001・User 2027-01-01）。ホーム（SessionListPage）とカレンダー（JournalPage）が同じものを使う。
 * ＋ → 何を追加するか（タスク・予定・お知らせ）を選ぶ → その画面（TaskAddSheet）。業務を作る入口は「種類から新しく」「完了タスクをもう一度」「お気に入りから」の3つ（User 2027-01-02）
 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import WorkKinds, { type Choice } from './WorkKinds.vue'
import TaskAddSheet from './TaskAddSheet.vue'
import WorkPick from './WorkPick.vue'
import WorkItems, { type WorkItem } from './WorkItems.vue'
import NoticeSheet from './NoticeSheet.vue'
import { currentStaff, isAuthenticated, isAdmin } from '../composables/useAuth.js'
import { shopCode } from '../composables/storeShopCode.js'
import { askConfirm } from '../composables/askConfirm.js'
import { pullTemplates, templateSummary } from '../composables/useTemplates.js'
import { aliveTasks } from '../composables/useTasks.js'
import { isMeId } from '../composables/useDeviceId.js'
import { againItems, againTemplate, againWords } from '../services/workAgain.js'
import { favorites } from '../composables/workLinks.js'
import { readDraft, saveDraft, clearDraft, type DraftSlot, type WorkDraft } from '../composables/workDraft.js'
import { asKind } from '../composables/taskFormState'
import { ENTRIES } from '../composables/workKinds'
import { isRecord } from '../composables/configShape.js'
import type { RegistrationTargets } from '../composables/registrationTargets.js'
import type { Added } from '../composables/useTaskSubmit'

/** 登録・編集に渡すもの（お気に入り・下書き・直す元） */
type Req = Record<string, unknown>
const targets = ref<RegistrationTargets>({}), date = ref('')
const step = ref<'' | 'kind' | 'fav' | 'again' | 'notice'>(''), req = ref<Req | null>(null)
const text = (v: unknown) => (typeof v === 'string' && v ? v : undefined), rec = (v: unknown) => (isRecord(v) ? v : undefined)

const choices = computed((): Choice[] => [
  ...ENTRIES,
  ...(targets.value.notice ? [{ k: 'notice', label: 'お知らせ', icon: 'chat', hint: '店の全員に知らせる' }] : []),
  { k: 'fav', label: 'お気に入りから追加', icon: 'star', hint: '残しておいた中身で登録する' },
  { k: 'again', label: '完了タスクをもう一度', icon: 'history', hint: '前と同じ中身で登録する' },
])
const favs = computed((): WorkItem[] => favorites.value.map(t => ({ id: t.id, text: t.name, sub: templateSummary(t), go: true })))
function start(r: Req) { step.value = ''; req.value = r }
function pick(k: string) {
  if (k === 'notice' || k === 'fav' || k === 'again') { step.value = k; return }
  start({ kind: asKind(k) ?? 'task', date: date.value })
}
const pickFav = (id: string) => start({ template: favorites.value.find(t => t.id === id), date: date.value })

// 「完了タスクをもう一度」
const dones = computed(() => againItems(aliveTasks.value))
function pickDone(id: string) { const t = dones.value.find(x => x.id === id); if (t) start({ template: againTemplate(t, isMeId(t.createdById)), date: date.value }) }

// 一時保存と、入力途中のまま閉じた・落ちた分（端末に7日・workDraft.ts）。入口を開くたびに読む
const drafts = ref<{ slot: DraftSlot, label: string, name: string, draft: WorkDraft }[]>([])
watch(() => step.value === 'kind', on => {
  if (!on) return
  drafts.value = ([['kept', '一時保存'], ['auto', '入力の途中']] as const).flatMap(([slot, label]) => {
    const draft = readDraft(slot)
    return draft ? [{ slot, label, name: text(draft.draft.name) ?? '', draft }] : []
  })
}, { flush: 'sync' })
function resume(slot: string) { const x = drafts.value.find(d => d.slot === slot); if (x) { start(x.draft); clearDraft(x.slot) } }
async function keep(draft: object) {
  req.value = null
  if (readDraft('kept') && !await askConfirm({ title: '前の一時保存に上書きしますか？', body: '残せるのは1件です。キャンセルすると、今の内容は「続きから」に残します。', ok: '上書きする' })) saveDraft('auto', draft)
  else saveDraft('kept', draft)
  say('一時保存しました。「追加」から続きを書けます')
}
// 店や人が変わったら、途中の画面を閉じる
watch(() => [shopCode.value, currentStaff.value?.id, isAuthenticated.value, isAdmin.value], () => { req.value = null; step.value = ''; drafts.value = []; targets.value = {} }, { flush: 'sync' })

// 登録したものは、閉じている欄や先の日に入ることがある。どこに入ったかを短く知らせる
const msg = ref('')
let timer: ReturnType<typeof setTimeout> | undefined
function say(m: string) { msg.value = m; clearTimeout(timer); timer = setTimeout(() => { msg.value = '' }, 3500) }
onUnmounted(() => clearTimeout(timer))
onMounted(() => { void pullTemplates() })
const WHERE: Record<string, string> = { today: '今日のタスク', plan: 'これから', progress: '進行中', someday: 'いつか', repeat: '繰り返し' }
function added(x: Added) { const at = WHERE[x.kind]; say(x.edited ? `「${x.name}」を保存しました` : `「${x.name}」を${at ? `「${at}」に` : ''}登録しました`) }

defineExpose({
  /** 何を追加するかを選ぶところから */
  choose: (to: RegistrationTargets = {}, day = '') => { targets.value = to; date.value = day; step.value = 'kind' },
  /** 中身を決めて開く（編集・お気に入りから・種類を決めて）。空なら選ぶところから */
  open: (r: Req) => { if (Object.keys(r).length) start(r); else { targets.value = {}; date.value = ''; step.value = 'kind' } },
})
</script>

<template>
  <WorkKinds v-if="step === 'kind'" title="何を追加しますか" :choices="choices" @close="step = ''" @pick="pick">
    <WorkItems v-if="drafts.length" title="続きから" :items="drafts.map(x => ({ id: x.slot, text: x.name || '名前なし', sub: x.label, go: true }))" @pick="resume" />
  </WorkKinds>
  <WorkPick v-else-if="step === 'fav'" icon="star" title="お気に入りから追加" :items="favs" none="まだありません。業務を開いて、帯の「お気に入り」から入れられます" @close="step = 'kind'" @pick="pickFav" />
  <WorkPick v-else-if="step === 'again'" icon="history" title="完了タスクをもう一度" :items="dones.map(t => ({ id: t.id, text: t.text, sub: againWords(t), go: true }))" none="完了したタスクはまだありません" @close="step = 'kind'" @pick="pickDone" />
  <NoticeSheet v-else-if="step === 'notice' && targets.notice" :send="targets.notice" @close="step = ''" />
  <TaskAddSheet
    v-if="req" :start-kind="asKind(req.kind)" :date="text(req.date)" :targets="targets" :template="rec(req.template)" :draft="rec(req.draft)"
    :edit-of="rec(req.editOf)" :edit-event="rec(req.editEvent)" :edit-task-of="rec(req.editTaskOf)" :plan-id="text(req.planId)" @close="req = null" @added="added" @keep="keep"
  />
  <Teleport to="body"><div v-if="msg" class="toast" data-type="success" role="status">{{ msg }}</div></Teleport>
</template>

<style scoped>
.wp-sec { margin-top: 16px; }
.wp-sec :deep(h3) { display: flex; align-items: flex-end; min-height: 32px; margin: 0; padding-bottom: 5px; border-bottom: 1px solid #9db3bb; font-size: 15px; font-weight: 800; }
</style>
