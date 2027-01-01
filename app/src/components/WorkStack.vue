<script setup lang="ts">
/**
 * 業務の画面の重なり（UX-001）。詳細・お気に入りとチェック表・業務管理・実施の記録を、開いた順に上へ重ね、戻るで1枚ずつ閉じる。
 * ホーム（HomeWorkSheets）とカレンダー（JournalPage）が同じものを使う。登録・編集の画面は親が出す（add）
 */
import { computed, ref } from 'vue'
import TaskDetailPage from './TaskDetailPage.vue'
import RoutineDetailPage from './RoutineDetailPage.vue'
import TemplateDetailPage from './TemplateDetailPage.vue'
import WorkHub from './WorkHub.vue'
import RoutineRecords from './RoutineRecords.vue'
import RoutineDays from './RoutineDays.vue'
import { checklists } from '../composables/useChecklists.js'
import type { Task } from '../composables/useTasks.js'
import type { WorkOpen } from '../composables/workDock.js'

const emit = defineEmits<{ add: [req: Record<string, unknown>] }>()
interface Layer { key: number, x: WorkOpen, seed?: Task }
const stack = ref<Layer[]>([])
let _n = 0
/** seed: 端末に残していない古い業務（完了履歴で取り寄せたもの） */
function open(x: WorkOpen, seed?: Task) { stack.value = [...stack.value, { key: ++_n, x, seed }] }
const close = (key: number) => { stack.value = stack.value.filter(l => l.key !== key) }
const openRun = (r: { cl: { id: string }, date: string, slot: string }) => open({ type: 'routine', id: r.cl.id, date: r.date, slot: r.slot })
const listOf = (id: string) => checklists.value.find(c => c.id === id)
// 記録の2画面は繰り返しそのものを受け取る（消えたら出さない）
const layers = computed(() => stack.value.map(l => ({ ...l, cl: l.x.type === 'records' || l.x.type === 'days' ? listOf(l.x.id) : undefined })))
defineExpose({ open })
</script>

<template>
  <template v-for="l in layers" :key="l.key">
    <TaskDetailPage v-if="l.x.type === 'task'" :task-id="l.x.id" :seed="l.seed" @close="close(l.key)" @open="open" @add="r => emit('add', r)" />
    <RoutineDetailPage v-else-if="l.x.type === 'routine'" :id="l.x.id" :date="l.x.date" :run-slot="l.x.slot" @close="close(l.key)" @open="open" @add="r => emit('add', r)" />
    <TemplateDetailPage v-else-if="l.x.type === 'template'" :id="l.x.id" @close="close(l.key)" @open="open" @add="r => emit('add', r)" />
    <WorkHub v-else-if="l.x.type === 'hub'" :initial-tab="l.x.tab" @close="close(l.key)" @open="open" @add="r => emit('add', r)" />
    <RoutineRecords v-else-if="l.x.type === 'records' && l.cl" :focus="l.cl" @close="close(l.key)" @open-run="openRun" />
    <RoutineDays v-else-if="l.cl" :history-of="l.cl" @close="close(l.key)" @open-run="openRun" />
  </template>
</template>
