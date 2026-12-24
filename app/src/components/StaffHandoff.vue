<script setup lang="ts">
/**
 * スタッフを止める・消す前の、担当の業務の引き継ぎ（UX-001・モックの handoff）。全部まとめて1人へ、または1件ずつ選ぶ。
 * 「あとで決める」は担当を未定にして管理者の要確認に残す（定期は「誰でも」に戻す）。届かなかった分は一覧に残し、もう一度押すと続きから送る
 */
import { computed, onMounted, reactive, ref } from 'vue'
import { aliveTasks, isAutoTask, isEvent, isTaskSyncing, pullTasks } from '../composables/useTasks.js'
import { checklists, pullChecklists, setRoutineOption } from '../composables/useChecklists.js'
import { shopCode } from '../composables/storeShopCode.js'
import { routineState } from '../services/routineList.js'
import { apiFetch } from '../utils/api.js'
import { localDateKey } from '../utils/localDate.js'

const props = defineProps<{ from: { id: string, name?: string }, people: readonly { id: string, name?: string }[] }>()
const LATER = 'none'
const to = computed(() => props.people.filter(p => p.id !== props.from.id))
interface Job { id: string, name: string, routine: boolean, version: string }
const jobs = computed((): Job[] => [
  ...aliveTasks.value.filter(t => t.assign === 'person' && t.assigneeId === props.from.id && !t.doneAt && !t.kind && !t.visibility && !isEvent(t) && !isAutoTask(t))
    .map(t => ({ id: t.id, name: t.text, routine: false, version: t.updatedAt ?? '' })),
  ...checklists.value.filter(c => c.assign === 'person' && c.assigneeId === props.from.id && routineState(c, localDateKey()) !== 2)
    .map(c => ({ id: c.id, name: String(c.name ?? ''), routine: true, version: '' })),
])
const each = ref(false), all = ref(LATER), picks = reactive<Record<string, string>>({}), err = ref('')
const loaded = ref(false)
function toggleEach() { each.value = !each.value; if (each.value) for (const j of jobs.value) picks[j.id] ??= all.value }
onMounted(async () => { const got = await Promise.all([pullTasks(), pullChecklists()]).catch(() => [false]); loaded.value = got.every(Boolean) })

async function move(j: Job): Promise<boolean> {
  const target = (each.value ? picks[j.id] : all.value) ?? LATER, person = to.value.find(p => p.id === target)
  if (target !== LATER && !person) return false
  try {
    if (j.routine) {
      await setRoutineOption(j.id, person ? { assign: 'person', assigneeId: person.id, assigneeName: person.name ?? '' } : { assign: 'anyone', assigneeId: null, assigneeName: null })
    } else {
      if (isTaskSyncing(j.id)) return false
      await apiFetch(`/store/${shopCode.value}/tasks`, { method: 'POST', body: JSON.stringify({ claimTaskId: j.id, expectedAt: j.version, assignmentAction: 'force', targetId: target }) })
    }
    return true
  } catch (_) { return false }
}
/** 引き継ぐ。全部届いたら true（止める・消すへ進んでよい） */
async function run(): Promise<boolean> {
  err.value = ''
  if (!loaded.value && !(loaded.value = (await Promise.all([pullTasks(), pullChecklists()]).catch(() => [false])).every(Boolean))) {
    err.value = '最新の業務を読めませんでした。通信を確かめてもう一度押してください'
    return false
  }
  const list = jobs.value.slice()
  let left = 0
  for (const j of list) if (!await move(j)) left++
  if (list.some(j => !j.routine)) await pullTasks()
  if (left) err.value = `${list.length}件のうち${left}件を引き継げませんでした。もう一度押すと、残りを引き継ぎます`
  return !left
}
defineExpose({ run })
</script>

<template>
  <div class="sh">
    <p v-if="!loaded" class="sh-n">担当の業務を確認しています…</p>
    <template v-if="jobs.length">
      <b>担当の業務 {{ jobs.length }}件を引き継ぎます</b>
      <label v-if="!each">まとめて引き継ぐ人<select v-model="all"><option :value="LATER">あとで決める</option><option v-for="p in to" :key="p.id" :value="p.id">{{ p.name }}</option></select></label>
      <ul>
        <li v-for="j in jobs" :key="j.id">
          <span>{{ j.name }}<small v-if="j.routine">ルーティン</small></span>
          <select v-if="each" v-model="picks[j.id]" :aria-label="`${j.name}を引き継ぐ人`"><option :value="LATER">あとで決める</option><option v-for="p in to" :key="p.id" :value="p.id">{{ p.name }}</option></select>
        </li>
      </ul>
      <button type="button" @click="toggleEach">{{ each ? 'まとめて引き継ぐ' : '1件ずつ選ぶ' }}</button>
      <p class="sh-n">「あとで決める」は担当を未定にして、要確認に残します。ルーティンは「誰でも」に戻します。</p>
    </template>
    <p v-else-if="loaded" class="sh-n">引き継ぐ業務はありません</p>
    <p v-if="err" class="sh-e" role="alert">{{ err }}</p>
  </div>
</template>

<style scoped>
.sh { display: grid; gap: 8px; font-size: 14px; margin: 6px 0; }
.sh label { display: grid; gap: 4px; font-weight: 700; }
.sh select { min-height: 44px; min-width: 0; padding: 0 10px; border: 1px solid var(--border, #cad7db); border-radius: 10px; background: var(--surface, #fff); color: var(--text); font: inherit; font-size: 16px; }
.sh ul { list-style: none; margin: 0; padding: 0; max-height: 40dvh; overflow-y: auto; }
.sh li { display: flex; align-items: center; justify-content: space-between; gap: 8px; min-height: 40px; border-top: 1px solid var(--border, #d6e6ea); }
.sh li span { min-width: 0; overflow-wrap: anywhere; }
.sh li small { margin-left: 6px; color: #526570; }
.sh li select { flex: none; max-width: 50%; }
.sh button { min-height: 44px; border: 0; background: none; color: #155b6c; font: inherit; font-weight: 700; text-align: left; cursor: pointer; }
.sh-n { margin: 0; font-size: 13px; color: #526570; }
.sh-e { margin: 0; font-size: 13px; color: #a43a35; }
</style>
