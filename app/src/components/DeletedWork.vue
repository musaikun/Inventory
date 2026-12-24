<script setup lang="ts">
/** 削除した業務（業務管理 → 削除済み。以前はメニューの「履歴」）: 消してから30日。消せる人（作った人・管理者）は元に戻せる */
import { computed, ref, onUnmounted } from 'vue'
import { deletedTasks, canRestoreTask, restoreTask, isEvent, RESTORE_DAYS, type Task } from '../composables/useTasks.js'
import { localDateKey } from '../utils/localDate.js'
import KindTag from './KindTag.vue'

const kindOfTask = (t: Task) => (isEvent(t) ? 'event' : t.progress ? 'progress' : t.date === '' ? 'someday' : 'task')
const deletedDays = computed(() => {
  const m = new Map<string, Task[]>()
  for (const t of deletedTasks.value) { const k = localDateKey(new Date(t.deletedAt ?? NaN)); m.set(k, [...(m.get(k) ?? []), t]) }
  return [...m.keys()].sort().reverse().map(date => ({ date, items: m.get(date) ?? [] }))
})
const WEEK = ['日', '月', '火', '水', '木', '金', '土']
const today = localDateKey()
const dayLabel = (d: string) => { const x = new Date(`${d}T00:00:00`); return `${d === today ? '今日 ・ ' : ''}${x.getMonth() + 1}/${x.getDate()}（${WEEK[x.getDay()]}）` }
const hm = (iso: string | null | undefined) => { const d = new Date(iso ?? NaN); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` }
const md = (k: string) => `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))}`
const restoredMsg = ref('')
let timer: ReturnType<typeof setTimeout> | undefined
function onRestoreTask(t: Task) {
  if (!restoreTask(t.id)) return
  restoredMsg.value = `「${t.text}」を元に戻しました`
  clearTimeout(timer); timer = setTimeout(() => { restoredMsg.value = '' }, 2600)
}
onUnmounted(() => clearTimeout(timer))
</script>

<template>
  <div class="hh-list">
            <p class="hh-note">消してから{{ RESTORE_DAYS }}日で見えなくなります</p>
            <p v-if="!deletedDays.length" class="hh-empty">削除した業務はありません</p>
            <section v-for="d in deletedDays" :key="d.date" class="hh-day" :aria-label="dayLabel(d.date)">
              <h3>{{ dayLabel(d.date) }}</h3>
              <div class="hh-recs">
                <div v-for="t in d.items" :key="t.id" class="hh-gone" :data-id="t.id">
                  <KindTag :kind="kindOfTask(t)" />
                  <span class="hh-tx"><b>{{ t.text }}</b><small>{{ [t.date ? `${md(t.date)}の業務` : '', `削除 ${hm(t.deletedAt)}`].filter(Boolean).join(' ・ ') }}</small></span>
                  <button v-if="canRestoreTask(t)" type="button" class="hh-undo" @click="onRestoreTask(t)">元に戻す</button>
                </div>
              </div>
            </section>
    <Transition name="toast"><div v-if="restoredMsg" class="toast" data-type="success" role="status">{{ restoredMsg }}</div></Transition>
  </div>
</template>

<style scoped>
.hh-list { display: grid; gap: 12px; align-content: start; }
.hh-day h3 { margin: 4px 2px 6px; font-size: 12.5px; font-weight: 800; color: var(--text-muted, #4c6a72); font-variant-numeric: tabular-nums; }
.hh-recs { display: grid; gap: 0; background: var(--surface, #fff); border-radius: 12px; padding: 0 6px; }
.hh-gone { display: flex; align-items: center; gap: 10px; padding: 9px 6px; border-top: 1px dashed #d6e2e5; }
.hh-gone:first-child { border-top: none; }
.hh-tx { flex: 1; min-width: 0; display: grid; }
.hh-tx b { font-size: 14px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hh-tx small { font-size: 11px; color: var(--text-muted, #4c6a72); }
.hh-undo { flex: none; border: 1px solid #bfd6dc; background: #fff; color: var(--primary, #0e7490); border-radius: 9px; padding: 6px 10px; font: inherit; font-size: 12px; font-weight: 800; cursor: pointer; }
.hh-note { margin: 2px 2px 0; font-size: 11.5px; color: var(--text-muted, #4c6a72); }
.hh-empty { margin: 24px 0; text-align: center; color: var(--text-muted, #4c6a72); font-size: 13px; }
</style>
