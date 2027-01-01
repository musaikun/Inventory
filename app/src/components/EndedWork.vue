<script setup lang="ts">
/** 業務管理 → 履歴の「対応不要」（終えた業務・元に戻すのは詳細から）と「スキップ」（定期の見送り・60日）（UX-001） */
import { computed } from 'vue'
import { aliveTasks } from '../composables/useTasks.js'
import { checklistRuns, checklists, type Checklist } from '../composables/useChecklists.js'
import { dayRun } from '../services/checklistSchedule.js'
import type { LoadState } from '../composables/useHomeLoad.js'
import { isRecord } from '../composables/configShape.js'
import WorkItems, { type WorkItem } from './WorkItems.vue'
import { localDateKey } from '../utils/localDate.js'

const props = defineProps<{ kind: 'closed' | 'skip', load?: LoadState }>()
const emit = defineEmits<{ task: [id: string], run: [run: { cl: Checklist, date: string, slot: string }] }>()
const md = (k: string) => `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))}`
const since = (() => { const d = new Date(); d.setDate(d.getDate() - 60); return localDateKey(d) })()
interface Row extends WorkItem { at: string, open: () => void }
const rows = computed((): Row[] => {
  const out: Row[] = props.kind === 'closed'
    ? aliveTasks.value.filter(t => t.closedAt).map(t => ({ id: t.id, go: true, at: t.closedAt ?? '', text: t.text, sub: [md(localDateKey(new Date(t.closedAt ?? ''))), t.doneBy, t.closeReason].filter(Boolean).join(' ・ '), open: () => emit('task', t.id) }))
    : Object.values(checklistRuns.value).flatMap(r => {
      const cl = checklists.value.find(c => c.id === r.checklistId), date = String(r.date ?? ''), slot = String(r.slot ?? '')
      const s = cl && date >= since ? dayRun(cl, checklistRuns.value, date, slot) : null
      const m = s?.skipped ? Object.values(s.marks).find(isRecord) : null
      return cl && m ? [{ id: `${cl.id}|${date}|${slot}`, go: true, at: `${date} ${slot}`, text: String(cl.name ?? ''), sub: [`${md(date)}${slot ? ` ${slot}` : ''}`, m.by, m.reason].filter(Boolean).join(' ・ '), open: () => emit('run', { cl, date, slot }) }] : []
    })
  return out.sort((a, b) => b.at.localeCompare(a.at))
})
</script>

<template>
  <WorkItems
    :label="kind === 'closed' ? '対応不要' : 'スキップ'" :items="rows" :none="load === 'failed' ? '' : load === 'loading' ? '読み込み中…' : kind === 'closed' ? '対応不要で終えた業務はありません' : 'スキップした回はありません'"
    @pick="id => rows.find(r => r.id === id)?.open()"
  />
</template>
