<script setup lang="ts">
/**
 * 定期1つの日ごとの記録（詳細の「記録」→「日ごとの記録」。形は業務の詳細と同じ・UX-001）。
 * 日ごとに1行。未完了・手つかずは赤で残す。「今日はなし」は理由つき。押すとその日の回を開く
 */
import WorkPage from './WorkPage.vue'
import WorkItems, { type WorkItem } from './WorkItems.vue'
import { isRecord } from '../composables/configShape.js'
import { computed } from 'vue'
import { checklistRuns, type Checklist } from '../composables/useChecklists.js'
import { checklistHistory, isSimple } from '../services/checklistSchedule.js'

type HistoryDay = ReturnType<typeof checklistHistory>[number]

const props = defineProps<{ historyOf: Checklist }>()
const emit = defineEmits<{ close: [], 'open-run': [run: { cl: Checklist, date: string, slot: string }] }>()
const WEEK = ['日', '月', '火', '水', '木', '金', '土']

const history = computed(() => checklistHistory(props.historyOf, checklistRuns.value, { days: 60 }))
const md = (date: string) => { const d = new Date(date + 'T00:00:00'); return `${d.getMonth() + 1}/${d.getDate()}（${WEEK[d.getDay()]}）` }
const hm = (iso: string | null) => { if (!iso) return ''; const d = new Date(iso); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` }
// 1日に何回もの表は回の数（済み 2/3回）、1回の表は項目の数
function badge(h: HistoryDay) {
  if (h.status === 'skip') return 'スキップ'
  if (isSimple(h.cl) && h.totalSlots === 1) return h.status === 'done' ? '済み' : h.status === 'open' ? 'まだ' : 'やっていない'
  const n = h.totalSlots > 1 ? `${h.doneSlots}/${h.totalSlots}回` : `${h.filled}/${h.total}`
  if (h.status === 'done') { const skip = h.slots.reduce((k, s) => k + s.skip, 0); return h.totalSlots > 1 ? `済み ${n}` : skip ? `済み（なし${skip}）` : `済み ${n}` }
  return `${h.status === 'open' ? '途中' : h.status === 'none' ? '手つかず' : '途中で終わり'} ${n}`
}
const _slotName = (s: HistoryDay['slots'][number]) => (s.slot ? `${s.slot}の回` : '')
// 1項目の印（記録の形でなければ空）
const _mk = (s: HistoryDay['slots'][number], id: string): Record<string, unknown> => { const m = s.marks[id]; return isRecord(m) ? m : {} }
const missing = (h: HistoryDay) => h.slots.flatMap(s => s.items.filter(it => !s.marks[it.id]).map(it => (h.totalSlots > 1 ? `${_slotName(s)}：${it.text}` : it.text)))
const skips = (h: HistoryDay) => h.slots.flatMap(s => s.items.filter(it => _mk(s, it.id).s === 'skip').map(it => { const why = _mk(s, it.id).reason; return `${it.text}${why ? `（${String(why)}）` : ''}` }))
const openSlot = (h: HistoryDay) => (h.slots.find(s => !s.complete) ?? h.slots[0])?.slot ?? ''
const done = (h: HistoryDay) => h.status === 'done' || h.status === 'skip'
/** 2行目: 結果（抜けは赤）・だれがいつ・なしにした項目。3行目: 回ごとの結果と、付けていない項目 */
function item(h: HistoryDay): WorkItem {
  const bad = h.status === 'none' || h.status === 'partial'
  const when = h.names.length ? `${h.names.join('・')} ${hm(h.from)}${h.to !== h.from ? `〜${hm(h.to)}` : ''}` : ''
  const slots = h.totalSlots > 1 ? h.slots.map(s => `${s.slot} ${s.complete ? '済み' : s.started ? '途中' : 'まだ'}`).join('・') : ''
  return {
    id: h.date, text: md(h.date), go: true, warn: bad ? badge(h) : undefined,
    sub: [bad ? '' : badge(h), when, skips(h).length ? `今日はなし：${skips(h).join('、')}` : ''].filter(Boolean).join(' ・ '),
    note: [slots, !done(h) && missing(h).length && h.status !== 'none' ? `まだ：${missing(h).join('、')}` : ''].filter(Boolean).join('\n') || undefined,
  }
}
function pick(date: string) { const h = history.value.find(x => x.date === date); if (h) emit('open-run', { cl: props.historyOf, date, slot: openSlot(h) }) }
</script>

<template>
  <WorkPage icon="repeat" kind="日ごとの記録" :title="String(historyOf.name ?? '')" :label="`${historyOf.name ?? ''}の記録`" @close="emit('close')">
    <WorkItems title="この60日" :items="history.map(item)" none="この60日の記録はありません" @pick="pick" />
  </WorkPage>
</template>
