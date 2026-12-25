<script setup lang="ts">
import TaskRework from './TaskRework.vue'
/**
 * やること・イベント1件の詳細の画面（User 2026-12-06）。ホームのカード・業務のカレンダーから開く全面の画面。
 * 以前は業務の一覧に移ったうえでシートを重ねていて、画面がごちゃついていた。
 * - 登録した人（だれが・いつ）を出す
 * - 直せるのは作った人・オーナーと許された人（D-078・shared/taskRights.js の canEdit）。ほかの人には「直す」を出さない
 * - メモは畳んで出し、だれでも下に追記できる（TaskMemo）
 * - 開いたら「新」を消す（端末ごと）
 */
import { computed, ref, onMounted, watch } from 'vue'
import LineIcon from './LineIcon.vue'
import TaskClaimButton from './TaskClaimButton.vue'
import JoinAsk from './JoinAsk.vue'
import TaskFlow from './TaskFlow.vue'
import PlanTasks from './PlanTasks.vue'
import TaskMemo from './TaskMemo.vue'
import TaskSteps from './TaskSteps.vue'
import ChangeLog from './ChangeLog.vue'
import TaskAddSheet from './TaskAddSheet.vue'
import CopyDatesSheet from './CopyDatesSheet.vue'
import { useEscapeKey } from '../composables/useEscapeKey.js'
import { askConfirm } from '../composables/askConfirm.js'
import {
  aliveTasks, isEvent, toggleTask, canToggleTask, toggleDenyReason, isMarkedByMe, isAssignedToMe, canEditTask, canRemoveTask, removeTask,
  canProgress, startTask, addTask, markTaskSeen,
} from '../composables/useTasks.js'
import { addTemplate, canAddTemplate } from '../composables/useTemplates.js'
import { can, isAdmin, staffNames } from '../composables/useAuth.js'
import { isMeId } from '../composables/useDeviceId.js'
import { taskOptions } from '../composables/taskFeatures.js'
import { timeWords } from '../../../shared/taskTime.js'
import { localDateKey } from '../utils/localDate.js'
import { errorText } from '../utils/errorText.js'

const props = defineProps<{ taskId: string }>()
const emit = defineEmits<{ close: [], open: [id: string] }>()

const t = computed(() => aliveTasks.value.find(x => x.id === props.taskId) ?? null)
const ev = computed(() => !!t.value && isEvent(t.value))
useEscapeKey(() => emit('close'), { key: `task:${props.taskId}` })
onMounted(() => markTaskSeen(props.taskId))
// 消された・見えなくなったら閉じる
watch(t, v => { if (!v && !editOpen.value) emit('close') })

const WEEK = ['日', '月', '火', '水', '木', '金', '土']
const md = (d: string | null | undefined) => { if (!d) return ''; const [y = 0, m = 1, dd = 1] = d.split('-').map(Number); return `${m}/${dd}（${WEEK[new Date(y, m - 1, dd).getDay()]}）` }
const hm = (s: string | null | undefined) => (s ? s.replace(/^0/, '') : '')
const when = (iso: string) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}` }
const kindLabel = computed(() => (!t.value ? '' : ev.value ? '予定' : t.value.progress ? '進行中' : !t.value.date ? 'いつか' : 'タスク'))
const people = computed(() => staffNames.value)
// 関係する予定（UX-001）
const plan = computed(() => (t.value?.planId ? aliveTasks.value.find(x => x.id === t.value?.planId) ?? null : null))
const planAdd = ref(false)
const planDay = computed(() => (t.value && t.value.date > localDateKey() ? t.value.date : ''))

const rows = computed(() => {
  const x = t.value
  if (!x) return []
  const out: { k: string, v: string }[] = []
  if (x.date) out.push({ k: '日付', v: md(x.date) + (x.deadline && x.deadline > x.date ? ` 〜 ${md(x.deadline)}` : '') })
  else out.push({ k: '日付', v: 'いつか（日付なし）' })
  if (x.dueTime) out.push({ k: '時刻', v: timeWords(x.dueTime, x.endTime, x.timeMode, hm) })
  else if (ev.value) out.push({ k: '時刻', v: '終日' })
  if (!ev.value && x.deadline && !(x.date && x.deadline > x.date)) out.push({ k: '期限', v: md(x.deadline) })
  if (!ev.value) {
    let a = ''
    if (x.assign === 'person') a = isAssignedToMe(x) ? 'あなた' : (x.assigneeName || '（名前なし）')
    else if (x.assign === 'all') {
      const need = Math.max(people.value.filter(p => !p.owner).length, 1)
      const names = (x.doneList || []).map(y => y.name).filter(Boolean)
      a = `全員 ${Math.min(names.length, need)}/${need}${names.length ? `（${names.join('・')}）` : ''}`
    } else if (x.assign === 'none') a = '未定'
    else a = 'だれでも'
    out.push({ k: '担当', v: a })
  }
  out.push({ k: '登録', v: `${x.createdBy || 'だれか'}${x.createdAt ? ` ・ ${when(x.createdAt)}` : ''}` })
  if (x.startedAt && !x.doneAt) out.push({ k: '作業', v: `作業中 ・ ${when(x.startedAt)}から` })
  if (plan.value) out.push({ k: '予定', v: plan.value.text })
  if (x.doneAt) out.push({ k: x.closedAt ? '終了' : x.reopenCount ? '再完了' : '済み', v: `${x.doneBy || ''}${x.doneBy ? ' ・ ' : ''}${when(x.doneAt)}` })
  if (x.notifyDone && isMeId(x.createdById)) out.push({ k: '完了通知', v: '受け取る' })
  if (x.visibility === 'admins') out.push({ k: '見せる人', v: '管理者だけ' })
  return out
})

// 済み（「全員」は自分の印）
const checked = computed(() => !!t.value && (t.value.assign === 'all' ? isMarkedByMe(t.value) || !!t.value.doneAt : !!t.value.doneAt))
const canToggle = computed(() => !!t.value && !ev.value && canToggleTask(t.value))
const denyMsg = computed(() => (t.value && !ev.value && !canToggle.value ? toggleDenyReason(t.value) : ''))
function toggle() { if (canToggle.value && t.value) toggleTask(t.value.id) }

// 直す（作った人・オーナーと許された人・D-078）
const editOpen = ref(false)
const canEdit = computed(() => !!t.value && canEditTask(t.value))
const canCreate = computed(() => can('task.create'))

// 別の日にコピー・お気に入り
const copyOpen = ref(false)
const msg = ref('')
let _msgT: ReturnType<typeof setTimeout> | undefined
function say(m: string) { msg.value = m; clearTimeout(_msgT); _msgT = setTimeout(() => { msg.value = '' }, 2600) }
const _personName = (id: string) => people.value.find(p => p.id === id)?.name || ''
const copyWho = computed(() => (t.value?.assign === 'person' && t.value.assigneeId ? `p:${t.value.assigneeId}` : 'all'))
const copySub = computed(() => [t.value?.dueTime, t.value?.assign === 'person' ? t.value.assigneeName : ''].filter(Boolean).join(' ・ '))
function doCopy({ dates, who }: { dates: string[], who: string }) {
  copyOpen.value = false
  const x = t.value
  if (!x) return
  const pid = who.startsWith('p:') ? who.slice(2) : null
  const assign = pid ? { mode: 'person', id: pid, name: _personName(pid) || x.assigneeName || '' } : { mode: people.value.some(p => !p.owner) ? 'all' : 'anyone' }
  for (const d of dates) addTask(d, x.text, assign, x.dueTime || null, { visibility: x.visibility || null, note: x.note || '', endTime: x.endTime, ...(taskOptions.value ? { timeMode: x.timeMode ?? null, notifyDone: !!x.notifyDone && isMeId(x.createdById) } : {}) })
  say(`${dates.length}日にコピーしました`)
}
async function fav() {
  const x = t.value
  if (!x) return
  const kind = x.progress ? 'progress' : x.date === '' ? 'someday' : 'task'
  const assign = x.assign === 'person' ? { mode: 'person', id: x.assigneeId, name: x.assigneeName || '' } : { mode: 'all' }
  try { await addTemplate(kind, x.text, { dueTime: x.dueTime || undefined, note: x.note || undefined, assign }); say(`「${x.text}」をお気に入りに入れました`) }
  catch (e) { say(errorText(e, 'お気に入りに入れられませんでした')) }
}
function start() { const x = t.value; if (x && startTask(x.id)) say(`「${x.text}」を始めました`) }
async function remove() {
  const x = t.value
  if (!x || !await askConfirm({ title: `「${x.text}」を削除しますか？`, ok: '削除', danger: true })) return
  if (removeTask(x.id)) emit('close')
}
</script>

<template>
  <div class="td pt-page" role="dialog" :aria-label="t ? `${kindLabel}：${t.text}` : '詳細'">
    <header class="td-h">
      <button type="button" class="td-back" @click="emit('close')">‹ 戻る</button>
      <span :class="['td-kind', { ev }]">{{ kindLabel }}</span>
      <span class="td-sp" aria-hidden="true"></span>
    </header>
    <div v-if="t" class="td-body">
      <section class="td-card">
        <div class="td-tt">
          <button
            v-if="!ev && t.kind !== 'staff_join' && !(checked && (t.rework || t.closedAt))" type="button" :class="['td-ck', { on: checked }]" :disabled="!canToggle"
            :aria-label="checked ? '済みを取り消す' : '済みにする'" :aria-pressed="checked" @click="toggle"
          >
            <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
          </button>
          <h2 :class="{ done: checked }">{{ t.text }}</h2>
        </div>
        <JoinAsk v-if="t.kind === 'staff_join' && !checked && isAdmin" :task="t" />
        <p v-else-if="denyMsg && !checked" class="td-deny">{{ denyMsg }}</p>
        <dl class="td-dl">
          <template v-for="r in rows" :key="r.k"><dt>{{ r.k }}</dt><dd>{{ r.v }}</dd></template>
        </dl>
        <button v-if="canEdit" type="button" class="td-edit" @click="editOpen = true"><LineIcon name="pencil" /> {{ ev ? '予定編集' : 'タスク編集' }}</button>
      </section>

      <TaskRework v-if="t.doneAt && t.rework" :task="t" />
      <TaskFlow v-if="!ev" :task="t" :can-edit="canEdit" @assign="editOpen = true" />
      <TaskClaimButton :task="t" detail />
      <PlanTasks v-if="ev" :plan="t" :can-add="canCreate" @add="planAdd = true" @open="id => emit('open', id)" />
      <TaskMemo :task="t" />
      <TaskSteps v-if="!ev && (t.steps?.length || canProgress(t))" :task="t" />
      <button v-if="!ev && !t.date && !t.progress && !t.doneAt && canProgress(t)" type="button" class="td-start" @click="start">始める</button>

      <div v-if="canCreate && !t.kind" class="td-more">
        <button v-if="!ev && t.date && !t.progress" type="button" @click="copyOpen = true"><LineIcon name="file" /> 別の日にコピー</button>
        <button v-if="!ev && canAddTemplate" type="button" @click="fav"><LineIcon name="star" /> お気に入りに入れる</button>
      </div>
      <ChangeLog target="task" :ids="[t.id]" />
      <button v-if="canRemoveTask(t)" type="button" class="td-del" @click="remove">削除する</button>
    </div>

    <TaskAddSheet
      v-if="editOpen && t" :date="t.date || ''" :edit-event="ev ? t : null" :edit-task-of="ev ? null : t"
      @close="editOpen = false" @added="x => { editOpen = false; say(x?.removed ? `「${x.name}」を削除しました` : `「${x?.name || ''}」を保存しました`) }"
    />
    <TaskAddSheet v-if="planAdd && t" :date="planDay" :plan-id="t.id" @close="planAdd = false" @added="x => { planAdd = false; say(`「${x?.name || ''}」を登録しました`) }" />
    <CopyDatesSheet v-if="copyOpen && t" :title="t.text" :sub="copySub" :source="t.date" :who="copyWho" @close="copyOpen = false" @copy="doCopy" />
    <Transition name="toast"><div v-if="msg" class="toast" data-type="success" role="status">{{ msg }}</div></Transition>
  </div>
</template>

<style scoped>
.td { position: fixed; inset: 0; z-index: 120; display: flex; flex-direction: column; background: var(--bg, #edf5f7); }
.td-h {
  flex: none; display: flex; align-items: center; gap: 8px; padding: 12px 14px;
  padding-top: calc(12px + env(safe-area-inset-top, 0px)); background: #fff; border-bottom: 1px solid #d6e6ea;
}
.td-back { width: 64px; text-align: left; border: none; background: none; color: var(--primary, #0e7490); font: inherit; font-size: 14px; font-weight: 700; cursor: pointer; padding: 4px 2px; }
.td-sp { width: 64px; }
.td-kind { flex: 1; text-align: center; font-size: 15px; font-weight: 800; color: #12303a; }
.td-kind.ev { color: #c2410c; }
.td-body { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 14px 14px calc(28px + env(safe-area-inset-bottom, 0px)); display: grid; gap: 12px; align-content: start; max-width: 720px; width: 100%; margin: 0 auto; box-sizing: border-box; }
.td-card { background: var(--surface, #fff); border-radius: 16px; padding: 14px; display: grid; gap: 10px; box-shadow: 0 1px 3px rgba(16,38,46,.06); }
.td-tt { display: flex; align-items: flex-start; gap: 10px; }
.td-tt h2 { margin: 0; flex: 1; min-width: 0; font-size: 19px; font-weight: 900; line-height: 1.4; color: var(--text); overflow-wrap: anywhere; }
.td-tt h2.done { color: #7a9098; text-decoration: line-through; }
.td-ck { flex: none; width: 34px; height: 34px; border-radius: 50%; border: 2px solid #9bd1dc; background: #fff; color: transparent; display: grid; place-items: center; cursor: pointer; margin-top: 1px; }
.td-ck.on { background: var(--primary, #0e7490); border-color: var(--primary, #0e7490); color: #fff; }
.td-ck:disabled { opacity: .45; cursor: default; }
.td-deny { margin: 0; font-size: 12px; font-weight: 700; color: #5b6f78; }
.td-dl { margin: 0; display: grid; grid-template-columns: auto 1fr; gap: 6px 14px; font-size: 14px; }
.td-dl dt { color: #526570; font-weight: 800; }
.td-dl dd { margin: 0; color: var(--text); font-weight: 700; overflow-wrap: anywhere; }
.td-edit { justify-self: start; display: inline-flex; align-items: center; gap: 6px; min-height: 38px; padding: 0 14px; border: 1px solid var(--border, #d6e6ea); border-radius: 10px; background: #fff; color: var(--primary, #0e7490); font: inherit; font-size: 14px; font-weight: 800; cursor: pointer; }
.td-start { min-height: 46px; border: none; border-radius: 12px; background: var(--grad-btn); color: var(--on-grad); font: inherit; font-size: 15px; font-weight: 900; cursor: pointer; }
.td-more { display: flex; flex-wrap: wrap; gap: 8px; }
.td-more button { display: inline-flex; align-items: center; gap: 6px; min-height: 38px; padding: 0 12px; border: 1px solid var(--border, #d6e6ea); border-radius: 10px; background: #fff; color: var(--text); font: inherit; font-size: 13.5px; font-weight: 700; cursor: pointer; }
.td-del { justify-self: center; min-height: 40px; border: none; background: none; color: #b91c1c; font: inherit; font-size: 13.5px; font-weight: 800; cursor: pointer; }
</style>
