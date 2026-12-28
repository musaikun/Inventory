<script setup lang="ts">
/**
 * 業務管理（メニューから重ねて開く・User 2026-12-24・モック docs/mocks/ux-01-home.html の hub・historyView）。
 * - 繰り返し: 定期の一覧（稼働中／停止中／終了済み・名前で探す）。押すと編集・お休み・実施記録・変更の記録。自分のみのものも本人にだけ並べる
 * - 履歴: 完了・実施の表（ホームから移したヒートマップ）・変更。以前はメニューの「履歴」
 * - 削除済み: 30日のうちは元に戻せる
 * - スタッフ: 管理者だけ。今あるスタッフの画面を開く
 */
import LineIcon from './LineIcon.vue'
import { computed, ref } from 'vue'
import { useEscapeKey, useLayerWhile } from '../composables/useEscapeKey.js'
import { can, isAdmin, isAuthenticated } from '../composables/useAuth.js'
import { checklists, type Checklist } from '../composables/useChecklists.js'
import type { Task } from '../composables/useTasks.js'
import type { PersonalItem } from '../composables/usePersonalTasks.js'
import { routineState, routineLine } from '../services/routineList.js'
import { localDateKey } from '../utils/localDate.js'
import { useHomeLoad } from '../composables/useHomeLoad.js'
import ModeTabs from './ModeTabs.vue'
import WorkRoutine from './WorkRoutine.vue'
import PersonalTasks from './PersonalTasks.vue'
import GroupRules from './GroupRules.vue'
import DoneHistory from './DoneHistory.vue'
import RoutineOverview from './RoutineOverview.vue'
import ChangeLog from './ChangeLog.vue'
import StoreClosed from './StoreClosed.vue'
import EndedWork from './EndedWork.vue'
import DeletedWork from './DeletedWork.vue'

const props = withDefaults(defineProps<{ initialTab?: string }>(), { initialTab: '' })
const emit = defineEmits<{
  close: [], add: [], staff: []
  edit: [cl: Checklist]
  records: [cl: Checklist], days: [cl: Checklist]
  'open-progress': [t: Task], 'open-task': [id: string], 'open-run': [run: { cl: Checklist, date: string, slot: string }]
  'copy-personal': [draft: { name: string, day: string }]
}>()
const tabs = computed(() => [{ k: 'list', label: '繰り返し' }, { k: 'history', label: '履歴' }, { k: 'deleted', label: '削除済み' },
  ...(isAuthenticated.value && isAdmin.value ? [{ k: 'staff', label: 'スタッフ' }] : [])])
// 'table' は履歴の「ルーティンの実施」から始める（ホームの「すべてのルーティンの実施記録」）
const toTable = props.initialTab === 'table'
const tab = ref(toTable ? 'history' : ['history', 'deleted'].includes(props.initialTab) ? props.initialTab : 'list')
function pick(k: string) { if (k === 'staff') emit('staff'); else tab.value = k }
useEscapeKey(() => emit('close'), { key: () => `work:${tab.value}` })

// ── 繰り返し ──
const today = localDateKey()
const STATES = ['稼働中', '停止中', '終了済み']
const state = ref(0), q = ref('')
const hit = (name: unknown) => String(name ?? '').includes(q.value.trim())
const count = (i: number) => checklists.value.filter(c => routineState(c, today) === i).length + (i === 0 ? mine.value.length + (group.value?.running ?? 0) : i === 2 ? group.value?.finished ?? 0 : 0)
const shown = computed(() => checklists.value.filter(c => routineState(c, today) === state.value && hit(c.name)))
const group = ref<InstanceType<typeof GroupRules> | null>(null)
const personal = ref<InstanceType<typeof PersonalTasks> | null>(null)
const mine = computed((): PersonalItem[] => (personal.value?.ready ? personal.value.items.filter(t => t.repeat !== 'once') : []))
const mineShown = computed(() => (state.value ? [] : mine.value.filter(t => hit(t.text))))
// 読み込み中・取得できない・0件を分ける（ホームと同じ・UX-05 の信頼）
const { state: load, retry } = useHomeLoad([personal, group], () => {})
// 開いている1件。直したあとの中身を出すため id で持つ。消えたら一覧へ戻る
const openId = ref('')
const target = computed(() => checklists.value.find(c => c.id === openId.value))
useLayerWhile(() => !!target.value, () => { openId.value = '' })
function back() { if (target.value) openId.value = ''; else emit('close') }

// ── 履歴 ──
const KINDS = [{ k: 'done', label: '完了' }, { k: 'closed', label: '対応不要' }, { k: 'skip', label: 'スキップ' }, { k: 'table', label: 'ルーティンの実施' }, { k: 'task', label: '変更（タスク・予定）' }, { k: 'checklist', label: '変更（ルーティン・チェック表）' }]
const kind = ref(toTable ? 'table' : 'done')
</script>

<template>
  <div class="wh pt-page" role="dialog" aria-label="業務管理">
    <header class="wh-h">
      <button type="button" class="wh-back" @click="back"><LineIcon name="left" /> 戻る</button>
      <b>{{ target ? target.name : '業務管理' }}</b>
      <button v-if="!target && can('task.create')" type="button" class="wh-back r" @click="emit('add')"><LineIcon name="plus" /> 登録</button>
      <span v-else class="wh-back" aria-hidden="true"></span>
    </header>
    <WorkRoutine v-if="target" :cl="target" @edit="emit('edit', target)" @records="emit('records', target)" @days="emit('days', target)" />
    <template v-else>
      <ModeTabs :model-value="tab" :tabs="tabs" label="業務管理の種類" @update:model-value="pick" />
      <p v-if="load === 'failed'" class="wh-miss" role="alert"><span>最新の業務を取得できませんでした</span><button type="button" @click="retry">再読み込み</button></p>
      <div v-if="tab === 'list'" class="wh-body">
        <div class="wh-seg" role="group" aria-label="状態">
          <button v-for="(s, i) in STATES" :key="s" type="button" :aria-pressed="state === i" @click="state = i">{{ s }}{{ load === 'ok' || count(i) ? ` ${count(i)}` : '' }}</button>
        </div>
        <input v-model="q" type="search" class="wh-q" placeholder="業務名で検索" aria-label="業務名で検索" />
        <StoreClosed v-if="state === 0 && !q.trim()" />
        <div class="sheet-rows">
          <div v-for="c in shown" :key="c.id" class="wh-card" :data-id="c.id">
            <button type="button" class="wh-main" @click="openId = c.id"><b>{{ c.name }}</b><small>{{ routineLine(c, today) }}</small></button>
            <span class="wh-go" aria-hidden="true"><LineIcon name="right" /></span>
          </div>
          <div v-for="t in mineShown" :key="t.id" class="wh-card" :data-id="t.id">
            <button type="button" class="wh-main" @click="personal?.open(t)"><b>{{ t.text }}</b><small>{{ personal?.describe(t) }} ・ 自分のみ（非公開）</small></button>
            <span class="wh-go" aria-hidden="true"><LineIcon name="right" /></span>
          </div>
          <GroupRules ref="group" :state="state" :q="q" />
        </div>
        <p v-if="!shown.length && !mineShown.length && !group?.shown.length && load !== 'failed'" class="wh-none">{{ load === 'loading' ? '読み込み中…' : q.trim() ? '該当する業務はありません' : `${STATES[state]}の業務はありません` }}</p>
        <button v-if="personal?.ready" type="button" class="wh-link" @click="personal?.manage()">自分のみのタスクの一覧 <LineIcon name="right" /></button>
      </div>
      <template v-else-if="tab === 'history'">
        <div class="wh-kind"><select v-model="kind" aria-label="履歴の種類"><option v-for="x in KINDS" :key="x.k" :value="x.k">{{ x.label }}</option></select></div>
        <DoneHistory v-if="kind === 'done'" embedded :load="load" @open-progress="t => emit('open-progress', t)" />
        <div v-else class="wh-body">
          <RoutineOverview v-if="kind === 'table'" @open="cl => emit('records', cl)" />
          <EndedWork v-else-if="kind === 'closed' || kind === 'skip'" :kind="kind" :load="load" @task="id => emit('open-task', id)" @run="r => emit('open-run', r)" />
          <ChangeLog v-else :key="kind" :target="kind" :folded="false" show-name />
        </div>
      </template>
      <div v-else class="wh-body"><DeletedWork :load="load" /></div>
    </template>
    <PersonalTasks ref="personal" @copy="d => emit('copy-personal', d)" />
  </div>
</template>

<style scoped>
.wh { position: fixed; inset: 0; z-index: 45; display: flex; flex-direction: column; background: var(--bg, #edf5f7); color: var(--text); }
.wh-h { flex: none; display: flex; align-items: center; gap: 8px; padding: calc(8px + env(safe-area-inset-top, 0px)) 14px 6px; background: var(--surface, #fff); border-bottom: 1px solid var(--border, #d6e6ea); }
.wh-h b { flex: 1; min-width: 0; text-align: center; font-size: 16px; font-weight: 800; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.wh-back { width: 72px; min-height: 44px; padding: 0; border: 0; background: none; font: inherit; font-size: 14px; font-weight: 700; color: var(--primary, #2f3130); text-align: left; cursor: pointer; }
.wh-back.r { text-align: right; }
.wh-body { flex: 1; min-height: 0; overflow-y: auto; padding: 6px 14px calc(24px + env(safe-area-inset-bottom, 0px)); display: grid; gap: 8px; align-content: start; }
.wh-seg { display: grid; grid-template-columns: repeat(3, 1fr); gap: 6px; }
.wh-seg button { min-height: 44px; border: 0; border-radius: 12px; background: var(--surface, #fff); color: #303130; font: inherit; font-size: 14px; font-weight: 700; cursor: pointer; }
.wh-seg button[aria-pressed=true] { background: var(--accent); color: var(--on-accent); }
.wh-q, .wh-kind select { min-height: 44px; box-sizing: border-box; padding: 0 12px; border: 1px solid var(--border, #cad7db); border-radius: 12px; background: var(--surface, #fff); color: var(--text); font: inherit; font-size: 16px; min-width: 0; }
.wh-kind { flex: none; display: flex; align-items: center; gap: 10px; margin: 4px 14px 6px; font-size: 14px; font-weight: 700; }
.wh-kind select { flex: 1; }
.wh-card { display: flex; align-items: center; padding-right: 6px; }
.wh-main { flex: 1; min-width: 0; min-height: 56px; padding: 9px 6px; display: grid; gap: 2px; border: 0; background: none; font: inherit; color: inherit; text-align: left; cursor: pointer; }
.wh-main b { font-size: 16px; font-weight: 700; overflow-wrap: anywhere; }
.wh-main small { font-size: 13px; color: #526570; }
.wh-go { font-size: 18px; color: #7d949c; }
.wh-miss { flex: none; display: flex; align-items: center; justify-content: space-between; gap: 10px; margin: 0 16px; font-size: 14px; color: #a43a35; }
.wh-miss button { flex: none; min-height: 44px; padding: 0 4px; border: 0; background: none; font: inherit; font-weight: 700; color: #303130; cursor: pointer; }
.wh-none { margin: 20px 0; text-align: center; font-size: 14px; color: #526570; }
.wh-link { min-height: 44px; border: 0; background: none; font: inherit; font-size: 14px; font-weight: 700; color: #303130; cursor: pointer; }
</style>
