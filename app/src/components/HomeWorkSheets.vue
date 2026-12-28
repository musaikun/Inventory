<script setup lang="ts">
/**
 * ホームの上に開く業務の画面（SessionListPage から分けた）: やること・イベントの詳細、進行中のシート、業務管理、ルーティンの実施、
 * 業務の追加、チェック表の編集。開くのは親（defineExpose の openItem・openAdd など）
 */
import { onUnmounted, ref, watch } from 'vue'
import {currentStaff,isAuthenticated,isAdmin} from '../composables/useAuth.js'
import {shopCode} from '../composables/storeShopCode.js'
import {readDraft,saveDraft,clearDraft,type DraftSlot,type WorkDraft} from '../composables/workDraft.js'
import {askConfirm} from '../composables/askConfirm.js'
import { useLayerWhile } from '../composables/useEscapeKey.js'
import type {RegistrationTargets} from '../composables/quickRegistration.js'
const destinations=ref<RegistrationTargets>({})
const choosing = ref(false), noticing = ref(false)
useLayerWhile(() => choosing.value, () => { choosing.value = false })
import RoutineRecords from './RoutineRecords.vue'
import NoticeSheet from './NoticeSheet.vue'
import RoutineDays from './RoutineDays.vue'
import WorkHub from './WorkHub.vue'
import ChecklistRunSheet from './ChecklistRunSheet.vue'
import ChecklistTemplatesPage from './ChecklistTemplatesPage.vue'
import TaskAddSheet from './TaskAddSheet.vue'
import TaskDetailPage from './TaskDetailPage.vue'
import ProgressSheet from './ProgressSheet.vue'
import TaskMenu from './TaskMenu.vue'
import UndoBar from './UndoBar.vue'
import { taskById } from '../composables/useTasks.js'
import { openStaffPage } from '../composables/staffNav.js'
import type { Task } from '../composables/useTasks.js'
import { checklists, type Checklist } from '../composables/useChecklists.js'
import { isRecord } from '../composables/configShape'
import type { Added } from '../composables/useTaskSubmit'
import { localDateKey } from '../utils/localDate.js'

/** 業務の追加に渡すもの（付けるチェック表・テンプレート・戻ってきたときの中身・直す元） */
type AddReq = Record<string, unknown>
interface RoutineRun { cl: Record<string, unknown>, date: string, slot?: string }

const records = ref<Checklist | null>(null)   // 定期1つの記録
const homeTask = ref<string | null>(null)   // やること・イベント・進行中の詳細の画面（task id）
const menuOf = ref<string | null>(null)   // 長押しのメニュー（task id）
const homeProg = ref<Task | null>(null)          // 進行中は専用のシート
const hub = ref<{ tab: string } | null>(null)   // 業務管理
const days = ref<Checklist | null>(null)   // 定期1つの日ごとの記録
const routineRun = ref<RoutineRun | null>(null), templatesOpen = ref(false), taskAdd = ref<AddReq | null>(null)

// ホームのカードを押したら、ホームの上にその詳細を開く（一覧を通さない・User 2026-12-06）
function openItem(r: unknown) {
  if (!isRecord(r)) return
  if (r.type === 'task' || r.type === 'event') homeTask.value = typeof r.id === 'string' ? r.id : null
  else if (r.type === 'records') hub.value = { tab: 'table' }
  else if (r.type === 'menu') menuOf.value = typeof r.id === 'string' ? r.id : null
  else if (r.type === 'progress') {
    const t = taskById(r.id)
    if (t) homeProg.value = t
  } else if (r.type === 'list') {
    const list: readonly unknown[] = checklists.value
    const cl = list.find(c => isRecord(c) && c.id === r.clId)
    if (isRecord(cl)) routineRun.value = { cl, date: typeof r.date === 'string' && r.date ? r.date : localDateKey(), slot: typeof r.slot === 'string' ? r.slot : '' }
  }
}
// 追加の途中でチェック表を作りに行ったら、戻るときに打った中身ごと追加へ戻す（User 2026-11-10）
let _ctBack: AddReq | null = null
function toTemplates(draft: unknown) { _ctBack = draft ? { ...taskAdd.value, draft } : null; taskAdd.value = null; templatesOpen.value = true }
function fromTemplates(extra: AddReq | null = null) {
  templatesOpen.value = false
  const back = _ctBack; _ctBack = null
  if (extra?.template) { taskAdd.value = { template: extra.template }; return }
  if (back || extra) taskAdd.value = { ...(back || {}), ...(extra || {}) }
}
// 一時保存と、入力途中のまま閉じた・落ちた分（端末に7日・workDraft.ts）。登録の入口を開くたびに読む
const drafts=ref<{kept:WorkDraft|null,auto:WorkDraft|null}>({kept:null,auto:null})
watch(choosing,on=>{if(on) drafts.value={kept:readDraft('kept'),auto:readDraft('auto')}},{flush:'sync'})
function resume(slot:DraftSlot){
  choosing.value=false
  taskAdd.value=drafts.value[slot]
  clearDraft(slot)
}
const nameOf=(d:WorkDraft|null)=>typeof d?.draft.name==='string'?d.draft.name.trim():''
watch(()=>[shopCode.value,currentStaff.value?.id,isAuthenticated.value,isAdmin.value],()=>{
  taskAdd.value=_ctBack=null
  drafts.value={kept:null,auto:null}
  destinations.value={}
  choosing.value=noticing.value=false
},{flush:'sync'})
async function keep(req:AddReq){
  const source=taskAdd.value
  if(readDraft('kept') && !await askConfirm({title:'一時保存を上書きしますか？',body:'この画面で保存できる下書きは1件です。',ok:'上書き'})) return
  if(!source || source!==taskAdd.value) return
  if(isRecord(req.draft)) saveDraft('kept',req.draft,req.event===true)
  clearDraft('auto')
  taskAdd.value=null
  choosing.value=true
}
// 登録したものは、閉じている欄や先の日に入ることがある。どこに入ったかを短く知らせる（UX-001）
const added = ref('')
let addedT: ReturnType<typeof setTimeout> | undefined
const WHERE: Record<string, string> = { today: '今日のタスク', plan: 'これから', progress: '進行中', someday: 'いつか', repeat: 'ルーティン' }
function onAdded(x: Added) {
  const at = WHERE[x.kind]
  added.value = x.removed ? `「${x.name}」を削除しました` : x.edited ? `「${x.name}」を保存しました` : `「${x.name}」を${at ? `「${at}」に` : ''}登録しました`
  clearTimeout(addedT); addedT = setTimeout(() => { added.value = '' }, 3500)
}
onUnmounted(() => clearTimeout(addedT))
const opt = (v: unknown) => (isRecord(v) ? v : undefined)

defineExpose({
  openItem,
  chooseAdd: (targets:RegistrationTargets) => { destinations.value=targets; choosing.value=true },
  openAdd: (req: AddReq) => { taskAdd.value = req },
  openHub: (tab = '') => { hub.value = { tab } },
  openTemplates: () => { templatesOpen.value = true },
  openTask: (id: string) => { homeTask.value = id },
})
</script>

<template>
  <Teleport to="body">
    <div v-if="choosing" class="new-shade pt-fade" @click.self="choosing=false">
      <section role="dialog" aria-modal="true" aria-label="新規登録" class="pt-sheet">
        <strong>新規登録</strong>
        <button v-if="drafts.kept" type="button" @click="resume('kept')">一時保存の続きから<small>{{ nameOf(drafts.kept) }}</small></button>
        <button v-if="drafts.auto" type="button" @click="resume('auto')">入力途中の続きから<small>{{ nameOf(drafts.auto) }}</small></button>
        <small v-if="drafts.kept||drafts.auto">下書きはこの端末に7日間残ります。添付は選び直してください。</small>
        <button type="button" @click="choosing=false; taskAdd={}">タスク</button>
        <button type="button" @click="choosing=false; templatesOpen=true">チェック表から作成</button>
        <button type="button" @click="choosing=false; taskAdd={ event:true }">予定</button>
        <button v-if="destinations.notice" type="button" @click="choosing=false; noticing=true">お知らせ</button>
        <button type="button" @click="choosing=false">閉じる</button>
      </section>
    </div>
  </Teleport>
  <NoticeSheet v-if="noticing && destinations.notice" :send="destinations.notice" @close="noticing=false" />
  <!-- 業務管理（メニューから・User 2026-12-24） -->
  <WorkHub
    v-if="hub" :initial-tab="hub.tab" @close="hub = null" @add="taskAdd = {}" @staff="openStaffPage" @edit="cl => taskAdd = { editOf: cl }"
    @records="cl => records = cl" @days="cl => days = cl" @open-progress="t => homeProg = t" @open-task="id => openItem({ type: taskById(id)?.progress ? 'progress' : 'task', id })" @open-run="r => routineRun = r" @copy-personal="draft => taskAdd = { draft }"
  />
  <RoutineDays v-if="days" :history-of="days" @close="days = null" @open-run="x => routineRun = x" />
  <ChecklistRunSheet v-if="routineRun" :run-slot="routineRun.slot || ''" :cl="routineRun.cl" :date="routineRun.date" @close="routineRun = null" @history="cl => { routineRun = null; records = cl }" @edit="cl => { routineRun = null; taskAdd = { editOf: cl } }" />
  <RoutineRecords v-if="records" :focus="records" @close="records = null" @open-run="x => { records = null; routineRun = x }" />
  <ChecklistTemplatesPage v-if="templatesOpen" @close="fromTemplates()" @use-checklist="t => fromTemplates({ checklist: t })" @use-template="t => fromTemplates({ template: t })" />
  <TaskMenu
    v-if="menuOf" :key="menuOf" :task-id="menuOf" @close="menuOf = null" @edit="t => { menuOf = null; taskAdd = { editTaskOf: t } }"
    @open="t => { menuOf = null; openItem({ type: t.progress ? 'progress' : 'task', id: t.id }) }"
  />
  <UndoBar />
  <Teleport to="body"><div v-if="added" class="toast" data-type="success" role="status">{{ added }}</div></Teleport>
  <TaskDetailPage v-if="homeTask" :key="homeTask" :task-id="homeTask" @close="homeTask = null" @open="id => homeTask = id" />
  <ProgressSheet v-if="homeProg" :task="homeProg" @close="homeProg = null" @edit="x => { homeProg = null; taskAdd = { editTaskOf: x } }" />
  <TaskAddSheet
    v-if="taskAdd" allow-draft :quick="!taskAdd.event && !taskAdd.editOf && !taskAdd.editTaskOf" :destinations="destinations" :start-kind="taskAdd.event ? 'event' : ''" :checklist="opt(taskAdd.checklist)" :template="opt(taskAdd.template)" :draft="opt(taskAdd.draft)"
    :edit-of="opt(taskAdd.editOf)" :edit-task-of="opt(taskAdd.editTaskOf)" @keep="keep" @added="onAdded" @close="taskAdd = null" @templates="toTemplates"
  />
</template>

<style scoped>
.new-shade {position:fixed;inset:0;z-index:210;display:flex;align-items:flex-end;justify-content:center;background:#092c3e55}
.new-shade section {display:grid;width:min(100%,520px);box-sizing:border-box;max-height:90dvh;overflow:auto;padding:20px 16px calc(16px + env(safe-area-inset-bottom));gap:8px;border-radius:22px 22px 0 0;background:var(--surface,#fff);color:var(--text)}
.new-shade button small {display:block;font-weight:500;overflow-wrap:anywhere}
.new-shade button {min-height:48px;border:0;border-radius:12px;color:var(--primary,#303130);background:color-mix(in srgb,var(--primary,#303130) 8%,var(--surface,#fff));font:inherit;font-weight:700}
</style>
