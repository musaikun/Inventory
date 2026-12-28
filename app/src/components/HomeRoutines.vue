<script setup lang="ts">
/**
 * ホームの「ルーティン」（UX-001・モック docs/mocks/ux-01-home.html）。今日の回だけを並べ、見出しは項目の 済み / 全部。
 * 左は「・」、✓は親も子も右の同じ列。子タスクは一段下げて初めから開き、「1 / 3」で閉じる。名前はどれも詳細（User 2026-12-28）。
 * 親の✓は子が全部済むと付く。確かめていない項目まで「やった」と残さないよう、親からまとめては済ませられない。済んだものは下の「完了済み」へ畳む。
 * 全部の実施記録は、下の1か所から業務管理の「ルーティンの実施」へ（1つずつの記録は詳細の「記録を見る」）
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
const emit = defineEmits<{ tick: [], open: [r: { type: 'list', clId: string, slot: string, date: string } | { type: 'records' }] }>()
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
// 押して変えた開閉。押していなければ、まだのものは開き、済んだものは閉じておく
const turned = reactive(new Set<string>())
const foldKey = (r: RoutineRow) => `${isDone(r)}|${r.key}`
const isOpen = (r: RoutineRow) => turned.has(foldKey(r)) === isDone(r)
const toggle = (r: RoutineRow) => { const k = foldKey(r); if (!turned.delete(k)) turned.add(k) }
const parentPress = (r: RoutineRow) => { if (!isOpen(r)) toggle(r) }

const mark = (s: SlotRun, id: string): Record<string, unknown> | null => { const m = s.marks[id]; return isRecord(m) ? m : null }
const hm = (iso: unknown) => { if (typeof iso !== 'string') return ''; const d = new Date(iso); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` }
const said = (s: SlotRun, id: string) => { const m = mark(s, id); return m ? [m.s === 'skip' ? '今日はなし' : '', typeof m.by === 'string' ? m.by : '', hm(m.at)].filter(Boolean).join(' ') : '' }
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
          <div class="ht-card">
            <button type="button" class="ht-nm" :aria-label="`${r.name}を開く`" @click="detail(r.s)"><span class="ht-t1"><b>{{ r.name }}</b></span><HomeRowSub v-bind="timeOf(r)" :sub="r.simple && r.s.complete ? said(r.s, r.s.items[0]?.id ?? '') : ''" /></button>
            <template v-if="r.simple">
              <button v-for="it in r.s.items" :key="it.id" type="button" :class="['ht-ck', { yes: mark(r.s, it.id) }]" :aria-pressed="!!mark(r.s, it.id)" :aria-label="`${r.name}を済みにする`" @click="tick(r.s, it)"><LineIcon name="check" size="12" stroke="3.2" /></button>
            </template>
            <template v-else>
              <button type="button" class="kids" :aria-expanded="isOpen(r)" :aria-label="`${r.name}の子タスク ${r.s.filled} / ${r.s.total}`" @click="toggle(r)">{{ r.s.skipped ? 'スキップ' : `${r.s.filled} / ${r.s.total}` }}<LineIcon :name="isOpen(r) ? 'up' : 'down'" size="16" /></button>
              <button type="button" :class="['ht-ck', 'all', { yes: r.s.complete }]" :aria-label="r.s.complete ? `${r.name}は済み` : `${r.name}の子タスクを見る`" @click="parentPress(r)"><LineIcon name="check" size="12" stroke="3.2" /></button>
            </template>
          </div>
          <template v-if="!r.simple">
            <Transition :css="false" @enter="foldIn" @leave="foldOut">
            <div v-if="isOpen(r)" class="in">
              <button v-for="it in r.s.items" :key="it.id" type="button" class="it" :aria-pressed="!!mark(r.s, it.id)" @click="tick(r.s, it)">
                <span class="tx">{{ it.text }}<small>{{ said(r.s, it.id) }}</small></span>
                <span :class="['ht-ck', { yes: mark(r.s, it.id) }]" aria-hidden="true"><LineIcon name="check" size="12" stroke="3.2" /></span>
              </button>
            </div>
            </Transition>
          </template>
        </div>
      </TransitionGroup>
    </component>
    <button type="button" class="more" @click="emit('open', { type: 'records' })">すべてのルーティンの実施記録 <LineIcon name="right" /></button>
  </HomeSection>
</template>

<style scoped src="./HomeTop.css"></style>
<style scoped>
.left, .left > div, .fins { min-width: 0; }
/* 行を1つずつ包んでいるので、行の間の線はここで引く（動いて消えるときに一緒に消える） */
div:has(> .ht-card) + div > .ht-card::before { content: ''; position: absolute; top: 0; left: 3px; right: 3px; height: 1px; background: var(--ln, #e1eaed); }
.ht-ck.yes { background: #15803d; border-color: #15803d; color: #fff; }
.ht-ck.all:not(.yes):active { background: #fff; border-color: #8fa9b1; }
.kids { flex: none; display: flex; align-items: center; gap: 6px; min-height: 44px; padding: 0 4px; border: 0; background: none; font: inherit; font-size: 13px; font-weight: 700; font-variant-numeric: tabular-nums; color: inherit; cursor: pointer; }
.in { display: grid; padding: 0 0 6px 22px; }
.it, .more { min-height: 44px; border: 0; background: none; font: inherit; color: inherit; text-align: left; cursor: pointer; }
.it { display: flex; align-items: center; gap: 10px; padding: 2px 3px; }
.it::before { content: ''; flex: none; width: 5px; height: 5px; border-radius: 50%; background: #8fa9b1; }
.tx { flex: 1; min-width: 0; display: flex; justify-content: space-between; gap: 10px; font-size: 14px; font-weight: 600; overflow-wrap: anywhere; }
.tx small { flex: none; font-size: 12.5px; font-weight: 500; color: #526570; }
.more { display: flex; align-items: center; justify-content: space-between; padding: 0 6px 0 3px; border-top: 1px solid var(--ln, #e1eaed); font-size: 13px; font-weight: 700; color: #303130; }
.err { margin: 0; padding: 4px 5px; font-size: 13px; color: #a43a35; }
</style>
