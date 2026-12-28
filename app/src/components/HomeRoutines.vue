<script setup lang="ts">
/**
 * ホームの「ルーティン」（UX-001・モック docs/mocks/ux-01-home.html）。今日の回だけを並べ、見出しは項目の 済み / 全部。
 * 行を押すとその場で開いて項目に✓を付けられる。項目の無いものは○でそのまま済み。済んだものは下の「完了済み」へ畳む（User 2026-12-28）。
 * 前の回までの実施の表は、メニューの「業務管理 → 履歴」へ移した（HOME-003・User 2026-12-24）
 */
import LineIcon from './LineIcon.vue'
import { computed, onUnmounted, reactive, ref } from 'vue'
import { markChecklistItem, canMarkChecklist, canUnmark } from '../composables/useChecklists.js'
import type { ChecklistItem, SlotRun } from '../services/checklistSchedule.js'
import type { RoutineRow } from '../composables/homeRoutines.js'
import { isRecord } from '../composables/configShape.js'
import HomeRowSub from './HomeRowSub.vue'
import HomeSection from './HomeSection.vue'
import type { LoadState } from '../composables/useHomeLoad.js'
import { foldIn, foldOut } from '../utils/fold'
import { errorText } from '../utils/errorText.js'

const props = defineProps<{ rows: readonly RoutineRow[], load?: LoadState }>()
const emit = defineEmits<{ tick: [], open: [r: { type: 'list', clId: string, slot: string, date: string }] }>()
const total = computed(() => props.rows.reduce((n, r) => n + (r.s.skipped ? 0 : r.s.total), 0))
const filled = computed(() => props.rows.reduce((n, r) => n + (r.s.skipped ? 0 : r.s.filled), 0))
// ✓が付いたのを見せてから「完了済み」へ移す
const HOLD = 700
const held = reactive(new Set<string>())
const timers: ReturnType<typeof setTimeout>[] = []
onUnmounted(() => timers.forEach(clearTimeout))
const isDone = (r: RoutineRow) => (r.s.complete || r.s.skipped) && !held.has(r.key)
const left = computed(() => props.rows.filter(r => !isDone(r)))
const parts = computed(() => [{ k: 'left', done: false, rows: left.value }, { k: 'done', done: true, rows: props.rows.filter(isDone) }].filter(p => !p.done || p.rows.length))   // 残りの枠は空でも置く（最後の1件も動いて消える）
const opened = reactive(new Set<string>())
const toggle = (k: string) => { if (!opened.delete(k)) opened.add(k) }

const mark = (s: SlotRun, id: string): Record<string, unknown> | null => { const m = s.marks[id]; return isRecord(m) ? m : null }
const hm = (iso: unknown) => { if (typeof iso !== 'string') return ''; const d = new Date(iso); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` }
const said = (s: SlotRun, id: string) => { const m = mark(s, id); return m ? [m.s === 'skip' ? '今日はなし' : '', typeof m.by === 'string' ? m.by : '', hm(m.at)].filter(Boolean).join(' ') : '未実施' }
const timeOf = (r: RoutineRow) => (r.late ? { time: '遅れ', tone: 'late' } : { time: r.s.slot.replace(/^0/, '') })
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
  const key = `${s.cl.id}|${s.slot}`
  held.add(key); timers.push(setTimeout(() => held.delete(key), HOLD))
  try { await markChecklistItem(s.cl, s.date, s.slot, it.id, m ? null : 'done') } catch (e) { err.value = errorText(e, '保存できませんでした。電波の届くところでもう一度押してください') } finally { busy.delete(k) }
}
const detail = (s: SlotRun) => emit('open', { type: 'list', clId: s.cl.id, slot: s.slot, date: s.date })
</script>

<template>
  <HomeSection k="routine" class="rt" title="ルーティン" :n="rows.length" :text="`${filled} / ${total} 完了`" :late="rows.some(r => r.late)" :load="load">
    <p v-if="err" class="err" role="alert">{{ err }}</p>
    <span v-if="!left.length" class="ht-none">今日のルーティンはすべて完了しました</span>
    <component
      :is="p.done ? HomeSection : 'div'" v-for="p in parts" :key="p.k"
      v-bind="p.done ? { class: 'fins', k: 'rdone', title: '完了済み', n: p.rows.length, sub: true } : { class: 'left' }"
    >
      <TransitionGroup :css="false" @leave="foldOut">
        <div v-for="r in p.rows" :key="r.key">
          <div v-if="r.simple" class="ht-card">
            <button v-for="it in r.s.items" :key="it.id" type="button" :class="['ht-ck', { yes: mark(r.s, it.id) }]" :aria-pressed="!!mark(r.s, it.id)" :aria-label="`${r.name}を済みにする`" @click="tick(r.s, it)">
              <svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M5 12l5 5 9-10" /></svg>
            </button>
            <button type="button" class="ht-nm" :aria-label="`${r.name}を開く`" @click="detail(r.s)"><span class="ht-t1"><b>{{ r.name }}</b></span><HomeRowSub v-bind="timeOf(r)" :sub="r.s.complete ? said(r.s, r.s.items[0]?.id ?? '') : ''" /></button>
          </div>
          <template v-else>
            <div class="ht-card">
              <button type="button" class="arr" :aria-expanded="opened.has(r.key)" :aria-label="`${r.name}の子タスク`" @click="toggle(r.key)"><LineIcon name="right" size="20" :stroke="2.4" /></button>
              <button type="button" class="ht-nm" :aria-label="`${r.name}を開く`" @click="detail(r.s)"><span class="ht-t1"><b>{{ r.name }}</b></span><HomeRowSub v-bind="timeOf(r)" /></button>
              <button type="button" class="kids" tabindex="-1" aria-hidden="true" @click="toggle(r.key)"><span class="n">{{ r.s.skipped ? 'スキップ' : `${r.s.filled} / ${r.s.total}` }}</span></button>
            </div>
            <Transition :css="false" @enter="foldIn" @leave="foldOut">
            <div v-if="opened.has(r.key)" class="in">
              <button v-for="it in r.s.items" :key="it.id" type="button" class="it" :aria-pressed="!!mark(r.s, it.id)" @click="tick(r.s, it)">
                <span :class="['ht-ck', { yes: mark(r.s, it.id) }]" aria-hidden="true"><svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5 9-10" /></svg></span>
                <span class="tx">{{ it.text }}<small>{{ said(r.s, it.id) }}</small></span>
              </button>
            </div>
            </Transition>
          </template>
        </div>
      </TransitionGroup>
    </component>
    <button type="button" class="more all">すべてのルーティンの実施記録 <LineIcon name="right" /></button>
  </HomeSection>
</template>

<style scoped src="./HomeTop.css"></style>
<style scoped>
.left, .left > div, .fins { min-width: 0; }
/* 行を1つずつ包んでいるので、行の間の線はここで引く（動いて消えるときに一緒に消える） */
div:has(> .ht-card) + div > .ht-card::before { content: ''; position: absolute; top: 0; left: 3px; right: 3px; height: 1px; background: var(--ln, #e1eaed); }
.ht-ck.yes { background: #15803d; border-color: #15803d; color: #fff; }
.n { flex: none; font-size: 13px; font-weight: 700; font-variant-numeric: tabular-nums; }
/* 左の印: ○は押すと済む、矢印は子タスクを開く。どちらも同じ幅に置き、名前の頭を揃える */
.arr { position: relative; flex: none; width: 22px; height: 22px; padding: 0; border: 0; background: none; display: grid; place-items: center; color: #3f5a62; cursor: pointer; }
.arr::before { content: ''; position: absolute; inset: -11px; }
.arr :deep(svg) { transition: transform .28s; }
.arr[aria-expanded=true] :deep(svg) { transform: rotate(90deg); }
@media (prefers-reduced-motion: reduce) { .arr :deep(svg) { transition: none; } }
.kids { flex: none; min-width: 44px; min-height: 44px; padding: 0; border: 0; background: none; font: inherit; color: inherit; text-align: right; cursor: pointer; }
/* 子タスクは親の矢印から下ろした線の右に並べ、まとまりを見せる */
.in { display: grid; margin: 0 0 8px 24px; padding-left: 14px; border-left: 2px solid #d3dee1; }
.in .ht-ck { width: 20px; height: 20px; }
.all { display: flex; align-items: center; justify-content: space-between; border-top: 1px solid var(--ln, #e1eaed); padding: 0 6px; }
.it, .more { min-height: 44px; border: 0; background: none; font: inherit; color: inherit; text-align: left; cursor: pointer; }
.it { display: flex; align-items: center; gap: 10px; padding: 2px 3px; }
.tx { flex: 1; min-width: 0; display: flex; justify-content: space-between; gap: 10px; font-size: 14px; font-weight: 600; overflow-wrap: anywhere; }
.tx small { flex: none; font-size: 12.5px; font-weight: 500; color: #526570; }
.more { padding: 0 5px; font-size: 13px; font-weight: 700; color: #303130; }
.err { margin: 0; padding: 4px 5px; font-size: 13px; color: #a43a35; }
</style>
