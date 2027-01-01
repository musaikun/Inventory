<script setup lang="ts">
/**
 * 業務の登録・編集の入口（UX-001・User 2027-01-01）。ホーム（SessionListPage）とカレンダー（JournalPage）が同じものを使う。
 * ＋ → 何を追加するかを選ぶ → その種類の画面（TaskAddSheet）。チェック表だけ・お知らせも、ここから追加する
 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import WorkKinds, { type Choice } from './WorkKinds.vue'
import TaskAddSheet from './TaskAddSheet.vue'
import ChecklistEditSheet from './ChecklistEditSheet.vue'
import NoticeSheet from './NoticeSheet.vue'
import { currentStaff, isAuthenticated, isAdmin, staffNames } from '../composables/useAuth.js'
import { shopCode } from '../composables/storeShopCode.js'
import { askConfirm } from '../composables/askConfirm.js'
import { canAddTemplate, KIND_ICON, pullTemplates, templateSummary } from '../composables/useTemplates.js'
import { favorites } from '../composables/workLinks.js'
import { readDraft, saveDraft, clearDraft, type DraftSlot, type WorkDraft } from '../composables/workDraft.js'
import { asKind } from '../composables/taskFormState'
import { entriesFor } from '../composables/workKinds'
import { isRecord } from '../composables/configShape.js'
import type { RegistrationTargets } from '../composables/registrationTargets.js'
import type { Added } from '../composables/useTaskSubmit'

const emit = defineEmits<{ sheet: [id: string] }>()
/** 登録・編集に渡すもの（付けるチェック表・お気に入り・下書き・直す元） */
type Req = Record<string, unknown>
const targets = ref<RegistrationTargets>({}), date = ref('')
const step = ref<'' | 'kind' | 'fav' | 'sheet' | 'notice'>(''), req = ref<Req | null>(null)
const text = (v: unknown) => (typeof v === 'string' && v ? v : undefined), rec = (v: unknown) => (isRecord(v) ? v : undefined)

const choices = computed((): Choice[] => [
  ...entriesFor(targets.value, staffNames.value.length), { k: 'fav', label: 'お気に入り', icon: 'star', hint: '前と同じ内容で' },
  ...(canAddTemplate.value ? [{ k: 'sheet', label: 'チェック表', icon: 'list-checks', hint: '表だけを作る' }] : []),
  ...(targets.value.notice ? [{ k: 'notice', label: 'お知らせ', icon: 'chat', hint: '店の全員に知らせる' }] : []),
])
const favs = computed((): Choice[] => favorites.value.map(t => ({ k: t.id, label: t.name, icon: KIND_ICON[t.kind] ?? 'star', hint: templateSummary(t) })))
function start(r: Req) { step.value = ''; req.value = r }
function pick(k: string) {
  if (k === 'fav' || k === 'sheet' || k === 'notice') { step.value = k; return }
  start({ kind: asKind(k) ?? 'task', someday: k === 'someday', date: date.value })
}
const pickFav = (id: string) => start({ template: favorites.value.find(t => t.id === id), date: date.value })

// 一時保存と、入力途中のまま閉じた・落ちた分（端末に7日・workDraft.ts）。入口を開くたびに読む
const drafts = ref<{ slot: DraftSlot, label: string, name: string, draft: WorkDraft }[]>([])
watch(() => step.value === 'kind', on => {
  if (!on) return
  drafts.value = ([['kept', '一時保存の続きから'], ['auto', '入力途中の続きから']] as const).flatMap(([slot, label]) => {
    const draft = readDraft(slot)
    return draft ? [{ slot, label, name: text(draft.draft.name) ?? '', draft }] : []
  })
}, { flush: 'sync' })
function resume(x: { slot: DraftSlot, draft: WorkDraft }) { start(x.draft); clearDraft(x.slot) }
async function keep(draft: object) {
  req.value = null
  if (readDraft('kept') && !await askConfirm({ title: '前の一時保存に上書きしますか？', body: '残せるのは1件です。やめると、今の内容は「入力途中の続きから」に残します。', ok: '上書きする', cancel: 'やめる' })) saveDraft('auto', draft)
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
  /** 中身を決めて開く（編集・お気に入り・チェック表から・種類を決めて）。空なら選ぶところから */
  open: (r: Req) => { if (Object.keys(r).length) start(r); else { targets.value = {}; date.value = ''; step.value = 'kind' } },
})
</script>

<template>
  <WorkKinds v-if="step === 'kind'" title="何を追加しますか" :choices="choices" @close="step = ''" @pick="pick">
    <button v-for="x in drafts" :key="x.slot" type="button" class="draft" @click="resume(x)">{{ x.label }}<small>{{ x.name }}</small></button>
  </WorkKinds>
  <WorkKinds v-else-if="step === 'fav'" title="お気に入りから追加" one :choices="favs" back="種類へ戻る" none="まだありません。業務を開いて、帯の「お気に入り」から入れられます" @close="step = 'kind'" @pick="pickFav" />
  <ChecklistEditSheet v-else-if="step === 'sheet'" @close="step = ''" @saved="t => { say(`チェック表「${t.name}」を登録しました`); emit('sheet', t.id) }" />
  <NoticeSheet v-else-if="step === 'notice' && targets.notice" :send="targets.notice" @close="step = ''" />
  <TaskAddSheet
    v-if="req" :start-kind="asKind(req.kind)" :someday="req.someday === true" :date="text(req.date)" :targets="targets" :template="rec(req.template)" :checklist="rec(req.checklist)" :draft="rec(req.draft)"
    :edit-of="rec(req.editOf)" :edit-event="rec(req.editEvent)" :edit-task-of="rec(req.editTaskOf)" :plan-id="text(req.planId)" @close="req = null" @added="added" @keep="keep"
  />
  <Teleport to="body"><div v-if="msg" class="toast" data-type="success" role="status">{{ msg }}</div></Teleport>
</template>

<style scoped>
.draft { display: grid; width: 100%; min-height: 50px; margin-bottom: 10px; padding: 6px 12px; border: 0; border-radius: 12px; background: #dfe8f8; color: var(--text); font: inherit; font-size: 15px; font-weight: 700; text-align: left; cursor: pointer; }
.draft small { overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 13px; font-weight: 500; color: #3f5a62; }
</style>
