<script setup lang="ts">
/**
 * 業務管理（メニューから・User 2026-12-24）。業務の詳細と同じ形で、帯の6つで一覧を切り替える（UX-001・User 2027-01-01）。
 * - お気に入り・チェック表: 押すと中身と、つながっている業務。1回だけのチェック表はチェック表の下に
 * - 繰り返し: 稼働中／停止中／終了済み・名前で探す。自分のみ（本人だけ）と全員完了のものも並べる
 * - 完了履歴: 完了・対応不要・スキップ・繰り返しの実施の表・変更
 * - 自分のみ／削除済み（30日のうちは元に戻せる）
 */
import { computed, ref } from 'vue'
import LineIcon from './LineIcon.vue'
import WorkPage from './WorkPage.vue'
import WorkItems, { type WorkItem } from './WorkItems.vue'
import PersonalTasks from './PersonalTasks.vue'
import GroupRules from './GroupRules.vue'
import DoneHistory from './DoneHistory.vue'
import SegPick from './SegPick.vue'
import RoutineOverview from './RoutineOverview.vue'
import ChangeLog from './ChangeLog.vue'
import StoreClosed from './StoreClosed.vue'
import EndedWork from './EndedWork.vue'
import DeletedWork from './DeletedWork.vue'
import ChecklistEditSheet from './ChecklistEditSheet.vue'
import { can } from '../composables/useAuth.js'
import { checklists, deletedChecklists, type Checklist } from '../composables/useChecklists.js'
import { deletedTasks, type Task } from '../composables/useTasks.js'
import { canAddTemplate, checklistTemplates, templateSummary, type TaskTemplate } from '../composables/useTemplates.js'
import { favorites } from '../composables/workLinks.js'
import { useHomeLoad } from '../composables/useHomeLoad.js'
import { routineState, routineLine } from '../services/routineList.js'
import { groupEnded } from '../../../shared/groupRepeat.js'
import { repeatKind } from '../services/checklistSchedule.js'
import { repeatWords } from '../services/repeatWords.js'
import { localDateKey } from '../utils/localDate.js'
import type { DockTile, WorkOpen } from '../composables/workDock.js'

const props = withDefaults(defineProps<{ initialTab?: string }>(), { initialTab: '' })
const emit = defineEmits<{ close: [], open: [x: WorkOpen, seed?: Task], add: [req: Record<string, unknown>] }>()
const TABS = [['fav', 'お気に入り', 'star'], ['repeat', '繰り返し', 'repeat'], ['sheets', 'チェック表', 'list-checks'], ['done', '完了履歴', 'history'], ['mine', '自分のみ', 'user'], ['deleted', '削除済み', 'trash']] as const
type Tab = (typeof TABS)[number][0]
// 'table' は完了履歴の「繰り返しの実施」から始める
const toTable = props.initialTab === 'table'
const tab = ref<Tab>(toTable ? 'done' : TABS.find(([k]) => k === props.initialTab)?.[0] ?? 'repeat')

// ── 繰り返し ──
const today = localDateKey()
const STATES = ['稼働中', '停止中', '終了済み']
const state = ref('0'), q = ref('')
const md = (k: string) => `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))}`
const personal = ref<InstanceType<typeof PersonalTasks> | null>(null), group = ref<InstanceType<typeof GroupRules> | null>(null)
const mine = computed(() => (personal.value?.ready ? personal.value.items : []))
// 読み込み中・取得できない・0件を分ける（ホームと同じ）
const { state: load, retry } = useHomeLoad([personal, group], () => {})
type Row = WorkItem & { state3: number, open: () => void }
const ofList = (c: Checklist): WorkItem => ({ id: c.id, text: String(c.name ?? ''), sub: routineLine(c, today), go: true })
const once = computed(() => checklists.value.filter(c => repeatKind(c) === 'none'))   // 1回だけのチェック表は「チェック表」に並べる
const repeats = computed((): Row[] => [
  ...checklists.value.filter(c => repeatKind(c) !== 'none').map((c): Row => ({ ...ofList(c), state3: routineState(c, today), open: () => emit('open', { type: 'routine', id: c.id }) })),
  ...mine.value.filter(t => t.repeat !== 'once').map((t): Row => ({ id: t.id, text: t.text, sub: `${repeatWords(t.day, t.repeat, t.end)} ・ 自分のみ（非公開）`, go: true, state3: t.end && t.end < today ? 2 : 0, open: () => personal.value?.open(t) })),
  ...(group.value?.rules ?? []).map((r): Row => ({ id: r.id, text: r.text, sub: `${repeatWords(r.start, r.repeat)} ・ 全員完了${r.ids ? ` ${r.ids.length}人` : ''}${r.end ? ` ・ ${md(r.end)}${groupEnded(r, today) ? 'で終了' : 'まで'}` : ''}`, go: true, state3: groupEnded(r, today) ? 2 : 0, open: () => group.value?.open(r) })),
])
const count = (i: number) => repeats.value.filter(r => r.state3 === i).length
const states = computed(() => STATES.map((s, i) => ({ k: String(i), label: `${s}${load.value === 'ok' || count(i) ? ` ${count(i)}` : ''}` })))
const shown = computed(() => repeats.value.filter(r => String(r.state3) === state.value && r.text.includes(q.value.trim())))

// ── お気に入り・チェック表・自分のみ ──
const ofTemplate = (t: TaskTemplate): WorkItem => ({ id: t.id, text: t.name, sub: templateSummary(t), go: true })
const mineRows = computed((): WorkItem[] => mine.value.map(t => ({ id: t.id, text: t.text, sub: [repeatWords(t.day, t.repeat, t.end), personal.value?.done(t) ? '済み' : ''].filter(Boolean).join(' ・ '), go: true })))
function openMine(id: string) { const t = mine.value.find(x => x.id === id); if (t) personal.value?.open(t) }

// ── 完了履歴 ──
const KINDS = [{ k: 'done', label: '完了' }, { k: 'closed', label: '対応不要' }, { k: 'skip', label: 'スキップ' }, { k: 'table', label: '繰り返しの実施' }, { k: 'task', label: 'タスク・予定の変更' }, { k: 'checklist', label: '繰り返しの変更' }]
const kind = ref(toTable ? 'table' : 'done')

// ── 帯 ──
const nums = computed((): Partial<Record<Tab, number>> => ({
  fav: favorites.value.length, sheets: checklistTemplates.value.length + once.value.length, deleted: deletedTasks.value.length + deletedChecklists.value.length,
  ...(load.value === 'ok' || count(0) ? { repeat: count(0) } : {}), ...(personal.value?.ready ? { mine: mine.value.length } : {}),
}))
const tiles = computed((): DockTile[] => TABS.map(([k, label, icon]) => ({ k, label, icon, n: nums.value[k], pressed: tab.value === k, run: () => { tab.value = k } })))
const making = ref(false)
const canAdd = computed(() => (tab.value === 'mine' ? !!personal.value?.ready : tab.value === 'sheets' ? canAddTemplate.value : can('task.create')))
function add() { if (tab.value === 'mine') personal.value?.open(); else if (tab.value === 'sheets') making.value = true; else emit('add', tab.value === 'repeat' ? { kind: 'repeat' } : {}) }
</script>

<template>
  <WorkPage icon="clipboard" kind="業務管理" label="業務管理" :title="TABS.find(([k]) => k === tab)?.[1] ?? ''" :count="nums[tab] == null ? '' : `${nums[tab]}件`" :tiles="tiles" :layer="`work:${tab}`" @close="emit('close')">
    <template #add><button v-if="canAdd" type="button" @click="add"><LineIcon name="plus" size="19" stroke="2.6" />追加</button></template>
    <p v-if="load === 'failed'" class="wh-miss" role="alert"><span>最新の業務を取得できませんでした</span><button type="button" @click="retry">再読み込み</button></p>
    <WorkItems v-if="tab === 'fav'" label="お気に入り" :items="favorites.map(ofTemplate)" none="お気に入りはまだありません。業務を開いて、帯の「お気に入り」から入れられます" @pick="id => emit('open', { type: 'template', id })" />
    <template v-else-if="tab === 'sheets'">
      <WorkItems label="チェック表" :items="checklistTemplates.map(ofTemplate)" none="チェック表はまだありません" @pick="id => emit('open', { type: 'template', id })" />
      <WorkItems v-if="once.length" title="1回だけのチェック表" :items="once.map(ofList)" @pick="id => emit('open', { type: 'routine', id })" />
    </template>
    <template v-else-if="tab === 'repeat'">
      <SegPick v-model="state" :options="states" label="状態" :cols="3" />
      <input v-model="q" type="search" class="wh-q" placeholder="業務名で検索" aria-label="業務名で検索" />
      <StoreClosed />
      <WorkItems label="繰り返し" :items="shown" :none="load === 'failed' ? '' : load === 'loading' ? '読み込み中…' : q.trim() ? '該当する業務はありません' : `${STATES[Number(state)]}の業務はありません`" @pick="id => shown.find(r => r.id === id)?.open()" />
    </template>
    <template v-else-if="tab === 'done'">
      <SegPick v-model="kind" :options="KINDS" label="履歴の種類" :cols="3" />
      <DoneHistory v-if="kind === 'done'" :load="load" @open="t => emit('open', { type: 'task', id: t.id }, t)" />
      <RoutineOverview v-else-if="kind === 'table'" @open="cl => emit('open', { type: 'records', id: cl.id })" />
      <EndedWork v-else-if="kind === 'closed' || kind === 'skip'" :kind="kind" :load="load" @task="id => emit('open', { type: 'task', id })" @run="r => emit('open', { type: 'routine', id: r.cl.id, date: r.date, slot: r.slot })" />
      <ChangeLog v-else :key="kind" :target="kind" :folded="false" show-name />
    </template>
    <WorkItems v-else-if="tab === 'mine'" label="自分のみ" :items="mineRows" :none="load === 'loading' ? '読み込み中…' : load === 'failed' ? '' : '自分のみの業務はありません'" @pick="openMine" />
    <DeletedWork v-else :load="load" />
    <PersonalTasks ref="personal" @copy="draft => emit('add', { draft })" />
    <GroupRules ref="group" />
    <ChecklistEditSheet v-if="making" @close="making = false" />
  </WorkPage>
</template>

<style scoped>
.wh-q { width: 100%; min-height: 46px; box-sizing: border-box; margin: 8px 0 0; padding: 0 12px; border: 1.5px solid #7f9aa3; border-radius: 12px; background: var(--surface); color: var(--text); font: inherit; font-size: 16px; }
.wh-miss { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin: 6px 0 0; font-size: 14px; color: #a43a35; }
.wh-miss button { flex: none; min-height: 44px; padding: 0 4px; border: 0; background: none; font: inherit; font-weight: 700; color: var(--icon); cursor: pointer; }
</style>
