<script setup lang="ts">
/** 削除した業務（業務管理 → 削除済み）: 消してから30日。消せる人（作った人・管理者）は元に戻せる。ルーティン・チェック表も同じ（UX-05） */
import { computed, ref, onUnmounted } from 'vue'
import { deletedTasks, canRestoreTask, restoreTask, isEvent, RESTORE_DAYS, type Task } from '../composables/useTasks.js'
import { deletedChecklists, canEditChecklist, restoreChecklist, type Checklist } from '../composables/useChecklists.js'
import { repeatKind } from '../services/checklistSchedule.js'
import type { LoadState } from '../composables/useHomeLoad.js'
import { localDateKey } from '../utils/localDate.js'
import { errorText } from '../utils/errorText.js'
import KindTag from './KindTag.vue'

withDefaults(defineProps<{ load?: LoadState }>(), { load: 'ok' })
interface Row { id: string, at: string, kind: string, label?: string, name: string, sub: string, restore: (() => Promise<unknown> | unknown) | null }
const md = (k: string) => `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))}`
const kindOfTask = (t: Task) => (isEvent(t) ? 'event' : t.progress ? 'progress' : t.date === '' ? 'someday' : 'task')
const _task = (t: Task): Row => ({ id: t.id, at: t.deletedAt ?? '', kind: kindOfTask(t), name: t.text, sub: t.date ? `${md(t.date)}の${isEvent(t) ? '予定' : '業務'}` : '', restore: canRestoreTask(t) ? () => restoreTask(t.id) : null })
const _list = (c: Checklist): Row => ({ id: c.id, at: String(c.deletedAt ?? ''), kind: 'routine', label: repeatKind(c) === 'none' ? 'チェック表' : 'ルーティン', name: String(c.name ?? ''), sub: '', restore: canEditChecklist(c) ? () => restoreChecklist(c.id) : null })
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
async function restore(r: Row) {
  if (busy.value || !r.restore) return
  busy.value = r.id; err.value = ''
  try { if (!await r.restore()) return } catch (e) { err.value = errorText(e, '元に戻せませんでした。電波の届くところでもう一度押してください'); return } finally { busy.value = '' }
  restoredMsg.value = `「${r.name}」を元に戻しました`
  clearTimeout(timer); timer = setTimeout(() => { restoredMsg.value = '' }, 2600)
}
onUnmounted(() => clearTimeout(timer))
</script>

<template>
  <div class="hh-list">
    <p class="hh-note">消してから{{ RESTORE_DAYS }}日で見えなくなります</p>
    <p v-if="err" class="hh-err" role="alert">{{ err }}</p>
    <p v-if="!days.length && load !== 'failed'" class="hh-empty">{{ load === 'loading' ? '読み込み中…' : '削除した業務はありません' }}</p>
    <section v-for="d in days" :key="d.date" class="hh-day" :aria-label="dayLabel(d.date)">
      <h3>{{ dayLabel(d.date) }}</h3>
      <div class="hh-recs">
        <div v-for="r in d.items" :key="r.id" class="hh-gone" :data-id="r.id">
          <KindTag :kind="r.kind" :label="r.label" />
          <span class="hh-tx"><b>{{ r.name }}</b><small>{{ [r.sub, `削除 ${hm(r.at)}`].filter(Boolean).join(' ・ ') }}</small></span>
          <button v-if="r.restore" type="button" class="hh-undo" :disabled="!!busy" @click="restore(r)">元に戻す</button>
        </div>
      </div>
    </section>
    <Transition name="toast"><div v-if="restoredMsg" class="toast" data-type="success" role="status">{{ restoredMsg }}</div></Transition>
  </div>
</template>

<style scoped>
.hh-list { display: grid; gap: 12px; align-content: start; }
.hh-day h3 { margin: 4px 2px 6px; font-size: 13px; font-weight: 800; color: var(--text-muted, #4c6a72); font-variant-numeric: tabular-nums; }
.hh-recs { display: grid; gap: 0; background: var(--surface, #fff); border-radius: 12px; padding: 0 6px; }
.hh-gone { display: flex; align-items: center; gap: 10px; padding: 9px 6px; border-top: 1px dashed #d6e2e5; }
.hh-gone:first-child { border-top: none; }
.hh-tx { flex: 1; min-width: 0; display: grid; }
.hh-tx b { font-size: 14px; overflow-wrap: anywhere; }
.hh-tx small { font-size: 12.5px; color: var(--text-muted, #4c6a72); }
.hh-undo { flex: none; border: 1px solid #bfd6dc; background: #fff; color: var(--primary, #0e7490); border-radius: 10px; min-height: 44px; padding: 0 12px; font: inherit; font-size: 13px; font-weight: 800; cursor: pointer; }
.hh-err { margin: 0 2px; font-size: 13px; color: #a43a35; }
.hh-note { margin: 2px 2px 0; font-size: 12.5px; color: var(--text-muted, #4c6a72); }
.hh-empty { margin: 24px 0; text-align: center; color: var(--text-muted, #4c6a72); font-size: 13px; }
</style>
