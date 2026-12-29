<script setup lang="ts">
import type { StaffName } from '../composables/useAuth.js'
/**
 * やること1件の行（カレンダーの日の詳細・今日の画面で共通。TODO 本格化 A）。
 * - チェックで完了（「全員」は自分の印）、✕ で消す
 * - 文面を押すと直せる（文面・日付・時刻・担当）。日付を変えると別の日へ移る
 * - できる人は shared/taskRights.js（User決定 2026-10-14）: 完了は担当の人、取り消しは完了した人がその日のうち、
 *   直す・消すは未完了の間だけ作った人とオーナー（D-070）。押せないものはボタンを出さない・薄くする
 * - 参加申請のやること（kind 'staff_join'）は、押すとスタッフの画面を開く。承認・お断りで自動で完了
 * - showDate: 期限切れの一覧では時刻の代わりに日付を赤で出す
 */
import TaskRework from './TaskRework.vue'
import { isTask } from '../composables/taskShape.js'
import LineIcon from './LineIcon.vue'
import InlinePick from './InlinePick.vue'
import { ref, computed } from 'vue'
import {
  toggleTask, removeTask, editTask, setTaskAssign, setTaskNote, isMyTask, isNewTask, isMarkedByMe, isAssignedToMe, TASK_TEXT_MAX, TASK_NOTE_MAX,
  canToggleTask, canEditTask, canRemoveTask, toggleDenyReason,
} from '../composables/useTasks.js'
import { staffNames } from '../composables/useAuth.js'
import { isMeId } from '../composables/useDeviceId.js'
import { isAdmin } from '../composables/useAuth.js'
// 🔒 管理者だけのやること（visibility 'admins'・2026-10-15）
import { openStaffPage } from '../composables/staffNav.js'
import { localDateKey } from '../utils/localDate.js'

const props = defineProps({
  task: { type: Object, required: true },
  showDate: { type: Boolean, default: false },
  mark: { type: String, default: '' },   // 文面の前の印（申し送りから作ったもの）
  externalEdit: { type: Boolean, default: false },
  hideNote: { type: Boolean, default: false },   // メモは下の欄（TaskMemo）で全文を出すとき   // 直すのは親（＋と同じ追加の画面・User決定 2026-11-11）。文面を押すと edit を出す
})
const emit = defineEmits(['edit'])
const t = computed(() => props.task)

const canEdit = computed(() => canEditTask(t.value))
const canRemove = computed(() => canRemoveTask(t.value))
const canToggle = computed(() => canToggleTask(t.value))
const isJoin = computed(() => t.value.kind === 'staff_join')
function onText() { if (isJoin.value) { if (isAdmin.value) openStaffPage() } else if (props.externalEdit) { if (canEdit.value) emit('edit') } else openEdit() }
// 担当の候補（先頭はオーナー）。自分には「（自分）」を付ける
const people = computed(() => staffNames.value)
const hasStaff = computed(() => people.value.some(p => !p.owner))
const personLabel = (p: StaffName) => `${p.name}${isMeId(p.id) ? '（自分）' : ''}`

// 「全員」は自分の印。全員そろって完了したものは、自分が付けていなくても済みに見せる
const checked = computed(() => (t.value.assign === 'all' ? isMarkedByMe(t.value) || !!t.value.doneAt : !!t.value.doneAt))
const md = (d: string) => { const [, m, dd] = d.split('-').map(Number); return `${m}/${dd}` }

/** 担当の一言（行の下に出す） */
const assignNote = computed(() => {
  const x = t.value
  if (x.assign === 'none') return '担当未定'
  if (x.assign === 'person') return isAssignedToMe(x) ? 'あなたの担当' : `担当 ${x.assigneeName || '（名前なし）'}`
  if (x.assign === 'all') {
    const need = Math.max(people.value.filter(p => !p.owner).length, 1)   // 「全員」はスタッフ全員（オーナーは数えない）
    const names = (x.doneList || []).map((y: { name?: string }) => y.name).filter(Boolean)
    return `全員 ${Math.min(names.length, need)}/${need}${names.length ? `（${names.join('・')}）` : ''}`
  }
  return ''
})

// ── 直す ──
const editing = ref(false)
const fText = ref(''), fDate = ref(''), fTime = ref(''), fWho = ref('anyone'), fSomeday = ref(false), fAdmins = ref(false), fNote = ref('')
const _fromTask = (x: { assign?: string, assigneeId?: unknown }) => (x.assign === 'person' ? `p:${x.assigneeId}` : (x.assign || 'anyone'))
function openEdit() {
  if (!canEdit.value) return
  fText.value = t.value.text; fDate.value = t.value.date || localDateKey(); fTime.value = t.value.dueTime || ''; fWho.value = _fromTask(t.value)
  fSomeday.value = t.value.date === ''
  fAdmins.value = t.value.visibility === 'admins'
  fNote.value = t.value.note || ''
  editing.value = true
}
function save() {
  if (!fText.value.trim() || (!fSomeday.value && !fDate.value)) return
  const vis = isAdmin.value ? { visibility: fAdmins.value ? 'admins' : null } : {}
  editTask(t.value.id, fSomeday.value ? { text: fText.value, date: '', ...vis } : { text: fText.value, date: fDate.value, dueTime: fTime.value || null, ...vis })
  if (fWho.value !== _fromTask(t.value)) {
    const v = fWho.value
    const assign = v.startsWith('p:')
      ? { mode: 'person', id: v.slice(2), name: people.value.find(p => p.id === v.slice(2))?.name || t.value.assigneeName || '' }
      : { mode: v }
    setTaskAssign(t.value.id, assign)
  }
  if ((fNote.value.trim() || null) !== (t.value.note || null)) setTaskNote(t.value.id, fNote.value)
  editing.value = false
}
</script>

<template>
  <div v-if="!editing" :class="['tr', { done: t.doneAt, fresh: isNewTask(t), mine: isAssignedToMe(t) && !t.doneAt }]">
    <span v-if="t.doneAt && t.rework" class="tr-chk on" aria-label="完了済み"><LineIcon name="check" /></span>
    <button v-else
      type="button" :class="['tr-chk', { on: checked }]" :aria-pressed="checked ? 'true' : 'false'" :disabled="!canToggle"
      :title="toggleDenyReason(t) || undefined"
      :aria-label="`${t.text}を${checked ? '未完了に戻す' : '完了にする'}`" @click="toggleTask(t.id)"
    ><LineIcon v-if="checked" name="check" /></button>
    <span v-if="showDate" class="tr-tm late">{{ md(t.date) }}</span>
    <span v-else class="tr-tm">{{ t.dueTime || '' }}</span>
    <component
      :is="canEdit || (isJoin && isAdmin) ? 'button' : 'span'" :type="canEdit || (isJoin && isAdmin) ? 'button' : undefined" class="tr-tx"
      :aria-label="isJoin ? (isAdmin ? 'スタッフの画面を開く' : undefined) : (canEdit ? `${t.text}を直す` : undefined)" @click="onText"
    ><template v-if="t.visibility === 'admins'"><span class="tr-lock" title="管理者だけに見えるやること"><LineIcon name="lock" tone /></span> </template><template v-if="mark">{{ mark }} </template>{{ t.text }}<template v-if="showDate && t.dueTime"> <span class="tr-sub-tm">{{ t.dueTime }}</span></template>
      <small v-if="t.note && !hideNote" class="tr-note"><LineIcon name="note" tone /> {{ t.note }}</small>
      <small v-if="assignNote" :class="['tr-assign', t.assign, { me: isAssignedToMe(t) }]">{{ assignNote }}</small>
      <small v-if="isJoin && !t.doneAt">{{ isAdmin ? '押すとスタッフの画面を開きます。承認・お断りで自動で完了します' : '管理者が承認・お断りすると自動で完了します' }}</small>
      <small v-if="!isJoin && (!isMyTask(t) || (t.doneAt && t.assign !== 'all'))">
        <template v-if="!isMyTask(t)">{{ t.createdBy || 'だれか' }}さんが追加<template v-if="isNewTask(t)"> ・ 新着</template></template>
        <template v-if="t.doneAt && t.assign !== 'all'"><template v-if="!isMyTask(t)"> ・ </template>{{ t.doneBy ? t.doneBy+'さんが' : '' }}{{ t.reopenCount ? '再完了' : '完了' }}</template>
      </small>
    </component>
    <TaskRework v-if="t.doneAt && t.rework && isTask(t)" :task="t" class="tr-response" />
    <button v-if="canRemove" type="button" class="tr-del" :aria-label="`${t.text}を消す`" title="消す" @click="removeTask(t.id)"><LineIcon name="close" /></button>
  </div>

  <form v-else class="tr-edit" @submit.prevent="save">
    <input v-model="fText" type="text" :maxlength="TASK_TEXT_MAX" aria-label="やること" class="tr-in wide" />
    <div v-if="!fSomeday" class="tr-when">
      <InlinePick v-model="fDate" mode="date" label="日付" />
      <InlinePick v-model="fTime" mode="time" label="時刻" clearable empty="なし" />
    </div>
    <label class="tr-some"><input v-model="fSomeday" type="checkbox" /> 日付なし</label>
    <label class="tr-lb">備考<textarea v-model="fNote" rows="2" :maxlength="TASK_NOTE_MAX" class="tr-in tr-note-in" placeholder="細かいこと・手順・連絡先など"></textarea></label>
    <label v-if="isAdmin" class="tr-some"><input v-model="fAdmins" type="checkbox" /> <LineIcon name="lock" tone /> 管理者だけに見せる</label>
    <label v-if="hasStaff" class="tr-lb">担当
      <select v-model="fWho" class="tr-in">
        <!-- 「誰でも」「未定」は選べない（User決定 2026-10-28）。以前に付けたものは、直すまでそのまま見せる -->
        <option v-if="t.assign === 'anyone' || !t.assign" value="anyone">誰でも（以前の設定）</option>
        <option v-if="t.assign === 'none'" value="none">未定（以前の設定）</option>
        <option value="all">全員</option>
        <option v-for="p in people" :key="p.id" :value="`p:${p.id}`">{{ personLabel(p) }}</option>
        <option v-if="t.assign === 'person' && !people.some(p => p.id === t.assigneeId)" :value="`p:${t.assigneeId}`">{{ t.assigneeName }}</option>
      </select>
    </label>
    <div class="tr-edit-row end">
      <button type="button" class="tr-mini" @click="editing = false">やめる</button>
      <button type="submit" class="tr-save" :disabled="!fText.trim() || (!fSomeday && !fDate)">保存</button>
    </div>
  </form>
</template>

<style scoped>
.tr-when { display: grid; gap: 6px; }
.tr-note { display: block; white-space: pre-wrap; color: #5b4a1e !important; background: #fffbeb; border-radius: 6px; padding: 2px 6px; margin-top: 3px; }
.tr-note-in { min-height: 56px; padding: 6px 8px; resize: vertical; }
.tr { display: flex; align-items: center; gap: 10px; padding: 8px 6px; font-size: 14px; color: var(--text); border-top: 1px solid var(--border); }
.tr.fresh { background: #fff7ed; }
.tr.mine { background: var(--primary-weak, #f3f4f3); }
.tr-chk {
  flex: none; width: 28px; height: 28px; border-radius: 8px; border: 2px solid var(--primary); background: var(--surface);
  color: var(--on-grad); font-size: 14px; font-weight: 900; cursor: pointer; padding: 0; display: grid; place-items: center;
}
.tr-chk.on { background: var(--grad-btn); border-color: transparent; color: var(--on-accent); }
.tr-chk:disabled { cursor: default; opacity: .45; }
.tr-tm { flex: none; width: 40px; font-size: 12px; font-weight: 800; color: var(--text-muted); font-variant-numeric: tabular-nums; }
.tr-tm.late { color: #b91c1c; }
.tr-tx { flex: 1; min-width: 0; overflow-wrap: anywhere; text-align: left; border: none; background: none; padding: 0; font: inherit; color: inherit; cursor: default; }
button.tr-tx { cursor: pointer; }
.tr-tx small { display: block; font-size: 11px; color: var(--text-muted); margin-top: 1px; }
.tr-sub-tm { margin-left: 6px; font-size: 11px; font-weight: 800; color: var(--text-muted); }
.tr:has(.tr-response) { flex-wrap: wrap }
.tr-response { flex-basis:100%; padding-left:32px }
.tr.done .tr-tx { color: var(--text-muted); text-decoration: line-through; }
.tr.done .tr-tx small { text-decoration: none; }
small.tr-assign { font-weight: 800; color: var(--primary, #2f3130); }
small.tr-assign.none { color: #b45309; }
.tr-del { flex: none; width: 32px; height: 32px; border: none; background: none; color: var(--text-muted); opacity: .6; cursor: pointer; border-radius: 8px; }
.tr-del:hover, .tr-del:focus-visible { opacity: 1; }
.tr-edit { display: grid; gap: 8px; padding: 10px 6px; border-top: 1px solid var(--border); background: var(--surface-2, #f6fafb); border-radius: 10px; }
.tr-edit-row { display: flex; gap: 8px; align-items: flex-end; flex-wrap: wrap; }
.tr-edit-row.end { justify-content: flex-end; }
.tr-lb { display: grid; gap: 2px; font-size: 11px; font-weight: 800; color: var(--text-muted); }
.tr-in { min-height: 38px; border: 1px solid var(--border); border-radius: 8px; padding: 0 8px; font: inherit; font-size: 14px; background: var(--surface); color: var(--text); }
.tr-in.wide { width: 100%; }
.tr-lock { font-size: 12px; }
.tr-some { display: flex; align-items: center; gap: 6px; font-size: 12.5px; color: var(--text); }
.tr-mini { min-height: 36px; border: 1px solid var(--border); border-radius: 8px; background: var(--surface); color: var(--text); font-size: 12.5px; font-weight: 700; padding: 0 10px; cursor: pointer; }
.tr-save { min-height: 36px; border: none; border-radius: 8px; background: var(--grad-btn); color: var(--on-grad); font-weight: 800; padding: 0 16px; cursor: pointer; }
.tr-save:disabled { opacity: .5; }
</style>
