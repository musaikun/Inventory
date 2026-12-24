<script setup lang="ts">
/**
 * ホームの「ルーティン」（UX-001・モック docs/mocks/ux-01-home.html）。今日の回だけを並べ、見出しは項目の 済み / 全部。
 * 行を押すとその場で開いて項目に✓を付けられる。項目の無いものは○でそのまま済み。済んでも残す（HOME-006）。
 * 前の回までの実施の表は、メニューの「業務管理 → 履歴」へ移した（HOME-003・User 2026-12-24）
 */
import { computed, reactive, ref } from 'vue'
import { checklistsForDay, markChecklistItem, canMarkChecklist, canUnmark } from '../composables/useChecklists.js'
import { isSimple, repeatKind, type ChecklistItem, type SlotRun } from '../services/checklistSchedule.js'
import { isRecord } from '../composables/configShape.js'
import { errorText } from '../utils/errorText.js'

const props = defineProps<{ today: string, now: string }>()
const emit = defineEmits<{ tick: [], open: [r: { type: 'list', clId: string, slot: string, date: string }] }>()
const days = computed(() => checklistsForDay(props.today).filter(d => repeatKind(d.cl) !== 'none'))
const rows = computed(() => days.value.flatMap(d => d.slots.map((s, i) => ({
  s, key: `${d.cl.id}|${s.slot}`, simple: isSimple(d.cl) && s.items.length === 1,
  name: `${d.cl.name ?? ''}${d.slots.length > 1 ? `（${i + 1}回目）` : ''}`, late: !!s.slot && !s.complete && s.slot < props.now,
}))))
const total = computed(() => rows.value.reduce((n, r) => n + (r.s.skipped ? 0 : r.s.total), 0))
const filled = computed(() => rows.value.reduce((n, r) => n + (r.s.skipped ? 0 : r.s.filled), 0))
const opened = reactive(new Set<string>())
const toggle = (k: string) => { if (!opened.delete(k)) opened.add(k) }

const mark = (s: SlotRun, id: string): Record<string, unknown> | null => { const m = s.marks[id]; return isRecord(m) ? m : null }
const hm = (iso: unknown) => { if (typeof iso !== 'string') return ''; const d = new Date(iso); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` }
const said = (s: SlotRun, id: string) => { const m = mark(s, id); return m ? [m.s === 'skip' ? '今日はなし' : '', typeof m.by === 'string' ? m.by : '', hm(m.at)].filter(Boolean).join(' ') : '未実施' }
const err = ref('')
const busy = reactive(new Set<string>())
async function tick(s: SlotRun, it: ChecklistItem) {
  const k = `${s.cl.id}|${s.slot}|${it.id}`, m = mark(s, it.id)
  if (busy.has(k)) return
  if (!canMarkChecklist(s.cl)) { err.value = '✓を付けられるのは、担当の人と管理者だけです'; return }
  if (m && !canUnmark(m)) { err.value = '外せるのは、付けた人がその日のうちだけです（それ以降は管理者）'; return }
  err.value = ''
  emit('tick')
  busy.add(k)
  try { await markChecklistItem(s.cl, s.date, s.slot, it.id, m ? null : 'done') } catch (e) { err.value = errorText(e, '保存できませんでした。電波の届くところでもう一度押してください') } finally { busy.delete(k) }
}
const detail = (s: SlotRun) => emit('open', { type: 'list', clId: s.cl.id, slot: s.slot, date: s.date })
</script>

<template>
  <section v-if="rows.length" class="ht-box rt" aria-label="ルーティン">
    <header class="ht-bxh"><b>ルーティン</b><span>{{ filled }} / {{ total }} 完了</span></header>
    <p v-if="err" class="err" role="alert">{{ err }}</p>
    <template v-for="r in rows" :key="r.key">
      <div v-if="r.simple" class="ht-card">
        <button v-for="it in r.s.items" :key="it.id" type="button" :class="['ht-ck', { yes: mark(r.s, it.id) }]" :aria-pressed="!!mark(r.s, it.id)" :aria-label="`${r.name}を済みにする`" @click="tick(r.s, it)">
          <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
        </button>
        <button type="button" class="ht-nm" :aria-label="`${r.name}を開く`" @click="detail(r.s)"><span class="ht-t1"><b>{{ r.name }}</b></span><span v-if="r.s.complete" class="ht-t2">{{ said(r.s, r.s.items[0]?.id ?? '') }}</span></button>
        <span :class="['ht-rt', { late: r.late }]">{{ r.late ? '遅れ' : r.s.slot.replace(/^0/, '') }}</span>
      </div>
      <template v-else>
        <button type="button" class="ht-card fold" :aria-expanded="opened.has(r.key)" @click="toggle(r.key)">
          <span class="ht-nm"><span class="ht-t1"><b>{{ r.name }}</b></span></span>
          <span :class="['ht-rt', { late: r.late }]">{{ r.late ? '遅れ' : r.s.slot.replace(/^0/, '') }}</span>
          <span class="n">{{ r.s.skipped ? 'スキップ' : `${r.s.filled} / ${r.s.total}` }}</span><span class="ht-go" aria-hidden="true">{{ opened.has(r.key) ? '⌃' : '⌄' }}</span>
        </button>
        <div v-if="opened.has(r.key)" class="in">
          <button v-for="it in r.s.items" :key="it.id" type="button" class="it" :aria-pressed="!!mark(r.s, it.id)" @click="tick(r.s, it)">
            <span :class="['ht-ck', { yes: mark(r.s, it.id) }]" aria-hidden="true"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5 9-10" /></svg></span>
            <span class="tx">{{ it.text }}<small>{{ said(r.s, it.id) }}</small></span>
          </button>
          <button type="button" class="more" @click="detail(r.s)">詳細・実施記録 ›</button>
        </div>
      </template>
    </template>
  </section>
</template>

<style scoped src="./HomeTop.css"></style>
<style scoped>
.ht-ck.yes { background: #15803d; border-color: #15803d; color: #fff; }
.n { flex: none; font-size: 13px; font-weight: 700; font-variant-numeric: tabular-nums; }
.in { display: grid; padding: 0 0 6px 10px; }
.it, .more { min-height: 44px; border: 0; background: none; font: inherit; color: inherit; text-align: left; cursor: pointer; }
.it { display: flex; align-items: center; gap: 10px; padding: 4px 5px; }
.tx { flex: 1; min-width: 0; display: flex; justify-content: space-between; gap: 10px; font-size: 15px; font-weight: 600; overflow-wrap: anywhere; }
.tx small { flex: none; font-size: 12.5px; font-weight: 500; color: #526570; }
.more { padding: 0 5px; font-size: 13px; font-weight: 700; color: #155b6c; }
.err { margin: 0; padding: 4px 5px; font-size: 13px; color: #a43a35; }
</style>
