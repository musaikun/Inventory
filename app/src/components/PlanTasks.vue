<script setup lang="ts">
/** 予定に関係する業務（UX-001・モックの plan / linkPlan）。予定の詳細に並べ、ここから足す */
import { isWaiting, waitWords } from '../services/taskFlow.js'
import LineIcon from './LineIcon.vue'
import { computed } from 'vue'
import { aliveTasks, type Task } from '../composables/useTasks.js'
import { byTime } from '../services/taskFields.js'

const props = defineProps<{ plan: Task, canAdd: boolean }>()
const emit = defineEmits<{ add: [], open: [id: string] }>()
const rows = computed(() => aliveTasks.value.filter(t => t.planId === props.plan.id).sort((a, b) => a.date.localeCompare(b.date) || byTime(a, b)))
const sub = (t: Task) => [t.date ? `${Number(t.date.slice(5, 7))}/${Number(t.date.slice(8, 10))}` : '日付なし', t.closedAt ? '対応不要' : t.doneAt ? '完了' : isWaiting(t) ? waitWords(t) : t.startedAt ? '作業中' : '', t.assign === 'person' ? t.assigneeName : ''].filter(Boolean).join(' ・ ')
</script>
<template>
  <section v-if="plan.planId !== undefined && (rows.length || canAdd)" class="pl" aria-label="関係する業務">
    <h3>関係する業務<small v-if="rows.length">{{ rows.filter(t => t.doneAt).length }} / {{ rows.length }} 完了</small></h3>
    <button v-for="t in rows" :key="t.id" type="button" class="pl-r" @click="emit('open', t.id)"><b :class="{ done: t.doneAt }">{{ t.text }}</b><small>{{ sub(t) }}</small></button>
    <button v-if="canAdd" type="button" class="pl-add" @click="emit('add')"><LineIcon name="plus" /> 関係する業務を追加</button>
  </section>
</template>
<style scoped>
.pl { background: var(--surface, #fff); border-radius: 16px; padding: 10px 14px; display: grid; }
.pl h3 { margin: 4px 0; font-size: 14px; color: #526570; display: flex; justify-content: space-between; }
.pl-r { display: grid; gap: 2px; min-height: 48px; padding: 6px 0; border: 0; border-top: 1px solid var(--border, #d6e6ea); background: none; font: inherit; color: var(--text); text-align: left; cursor: pointer; }
.pl-r b { font-size: 15px; overflow-wrap: anywhere; }
.pl-r b.done { color: #526570; text-decoration: line-through; }
.pl-r small { font-size: 13px; color: #526570; }
.pl-add { min-height: 44px; border: 0; background: none; color: #303130; font: inherit; font-size: 14px; font-weight: 700; text-align: left; cursor: pointer; }
</style>
