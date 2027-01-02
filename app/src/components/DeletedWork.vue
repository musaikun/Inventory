<script setup lang="ts">
/** 削除した業務（業務管理 → 削除済み）: 消してから30日。消せる人（作った人・管理者）は元に戻せる。ルーティン・チェック表も同じ（UX-05） */
import { computed, ref, onUnmounted } from 'vue'
import { deletedTasks, canRestoreTask, restoreTask, isEvent, RESTORE_DAYS, type Task } from '../composables/useTasks.js'
import { deletedChecklists, canEditChecklist, restoreChecklist, type Checklist } from '../composables/useChecklists.js'
import { repeatKind } from '../services/checklistSchedule.js'
import type { LoadState } from '../composables/useHomeLoad.js'
import { localDateKey } from '../utils/localDate.js'
import { errorText } from '../utils/errorText.js'
import WorkItems, { type WorkItem } from './WorkItems.vue'

withDefaults(defineProps<{ load?: LoadState }>(), { load: 'ok' })
interface Row { id: string, at: string, kind: string, name: string, sub: string, restore: (() => Promise<unknown> | unknown) | null }
const md = (k: string) => `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))}`
const kindOfTask = (t: Task) => (isEvent(t) ? '予定' : t.progress ? '進行中' : t.date === '' ? 'いつか' : 'タスク')
const _task = (t: Task): Row => ({ id: t.id, at: t.deletedAt ?? '', kind: kindOfTask(t), name: t.text, sub: t.date ? `${md(t.date)}の分` : '', restore: canRestoreTask(t) ? () => restoreTask(t.id) : null })
const _list = (c: Checklist): Row => ({ id: c.id, at: String(c.deletedAt ?? ''), kind: repeatKind(c) === 'none' ? 'チェック表' : '繰り返し', name: String(c.name ?? ''), sub: '', restore: canEditChecklist(c) ? () => restoreChecklist(c.id) : null })
const days = computed(() => {
  const m = new Map<string, Row[]>()
  for (const r of [...deletedTasks.value.map(_task), ...deletedChecklists.value.map(_list)].sort((a, b) => b.at.localeCompare(a.at))) {
    const k = localDateKey(new Date(r.at))
    m.set(k, [...(m.get(k) ?? []), r])
  }
  return [...m].map(([date, items]) => ({ date, items }))
})
const WEEK = ['日', '月', '火', '水', '木', '金', '土']
const today = localDateKey()
const dayLabel = (d: string) => { const x = new Date(`${d}T00:00:00`); return `${d === today ? '今日 ・ ' : ''}${x.getMonth() + 1}/${x.getDate()}（${WEEK[x.getDay()]}）` }
const hm = (iso: string) => { const d = new Date(iso); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` }
const restoredMsg = ref(''), err = ref(''), busy = ref('')
let timer: ReturnType<typeof setTimeout> | undefined
const item = (r: Row): WorkItem => ({ id: r.id, text: r.name, sub: [r.kind, r.sub, `${hm(r.at)}に削除`].filter(Boolean).join(' ・ '), act: r.restore ? '元に戻す' : undefined })
async function restore(r: Row | undefined) {
  if (busy.value || !r?.restore) return
  busy.value = r.id; err.value = ''
  try { if (!await r.restore()) return } catch (e) { err.value = errorText(e, '元に戻せませんでした。電波の届くところでもう一度押してください'); return } finally { busy.value = '' }
  restoredMsg.value = `「${r.name}」を元に戻しました`
  clearTimeout(timer); timer = setTimeout(() => { restoredMsg.value = '' }, 2600)
}
onUnmounted(() => clearTimeout(timer))
</script>

<template>
  <div>
    <p class="dw-note">消してから{{ RESTORE_DAYS }}日で見えなくなります</p>
    <p v-if="err" class="dw-err" role="alert">{{ err }}</p>
    <p v-if="!days.length && load !== 'failed'" class="dw-note">{{ load === 'loading' ? '読み込み中…' : '削除した業務はありません' }}</p>
    <WorkItems v-for="d in days" :key="d.date" :title="dayLabel(d.date)" :items="d.items.map(item)" :busy="!!busy" @act="id => restore(d.items.find(r => r.id === id))" />
    <Transition name="toast"><div v-if="restoredMsg" class="toast" data-type="success" role="status">{{ restoredMsg }}</div></Transition>
  </div>
</template>

<style scoped>
.dw-note { margin: 10px 0 0; font-size: 14px; color: #3f5a62; }
.dw-err { margin: 8px 0 0; font-size: 14px; color: #a11d1d; }
</style>
