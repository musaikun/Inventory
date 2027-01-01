<script setup lang="ts">
/**
 * 定期1つの日ごとの記録（業務管理 → 定期 →「日ごとの記録」。一覧は業務管理へ移した・2026-12-24）。
 * 日ごとに1行。未完了・手つかずは赤で残す。「今日はなし」は理由つき。押すとその日の回を開く
 */
import LineIcon from './LineIcon.vue'
import { isRecord } from '../composables/configShape.js'
import { useEscapeKey } from '../composables/useEscapeKey.js'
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
  if (isSimple(h.cl) && h.totalSlots === 1) return h.status === 'done' ? '済' : h.status === 'open' ? 'まだ' : 'やっていない'
  const n = h.totalSlots > 1 ? `${h.doneSlots}/${h.totalSlots}回` : `${h.filled}/${h.total}`
  if (h.status === 'done') { const skip = h.slots.reduce((k, s) => k + s.skip, 0); return h.totalSlots > 1 ? `済 ${n}` : skip ? `済（なし${skip}）` : `済 ${n}` }
  return `${h.status === 'open' ? '途中' : h.status === 'none' ? '手つかず' : '未完了'} ${n}`
}
const _slotName = (s: HistoryDay['slots'][number]) => (s.slot ? `${s.slot}の回` : '')
// 1項目の印（記録の形でなければ空）
const _mk = (s: HistoryDay['slots'][number], id: string): Record<string, unknown> => { const m = s.marks[id]; return isRecord(m) ? m : {} }
const missing = (h: HistoryDay) => h.slots.flatMap(s => s.items.filter(it => !s.marks[it.id]).map(it => (h.totalSlots > 1 ? `${_slotName(s)}：${it.text}` : it.text)))
const skips = (h: HistoryDay) => h.slots.flatMap(s => s.items.filter(it => _mk(s, it.id).s === 'skip').map(it => { const why = _mk(s, it.id).reason; return `${it.text}${why ? `（${String(why)}）` : ''}` }))
const openSlot = (h: HistoryDay) => (h.slots.find(s => !s.complete) ?? h.slots[0])?.slot ?? ''
function openRun(h: HistoryDay) { emit('open-run', { cl: props.historyOf, date: h.date, slot: openSlot(h) }) }
useEscapeKey(() => emit('close'))
const title = computed(() => `${props.historyOf.name ?? ''}の記録`)
</script>

<template>
  <Teleport to="body">
    <div class="cp pt-page" role="dialog" :aria-label="title">
      <div class="cp-top">
        <button type="button" class="cp-back" @click="emit('close')"><LineIcon name="left" /> 戻る</button>
        <b>{{ title }}</b>
        <span class="cp-sp"></span>
      </div>

      <div class="cp-body">
        <div v-for="h in history" :key="h.date" class="cp-rec" role="button" tabindex="0" @click="openRun(h)" @keydown.enter.prevent="openRun(h)">
          <div class="cp-rec-h">{{ md(h.date) }}<em :class="h.status">{{ badge(h) }}</em></div>
          <div v-if="h.totalSlots > 1" class="cp-rec-slots"><span v-for="s in h.slots" :key="s.slot" :class="{ ok: s.complete }">{{ s.slot }} <LineIcon v-if="s.complete" name="check" /><template v-else>{{ s.started ? '途中' : '－' }}</template></span></div>
          <div class="cp-rec-s">
            <template v-if="h.names.length">{{ h.names.join('・') }} {{ hm(h.from) }}〜{{ h.to !== h.from ? hm(h.to) : '' }}</template>
            <template v-if="skips(h).length"> ・ 今日はなし：{{ skips(h).join('、') }}</template>
            <s v-if="h.status === 'none'">だれも✓を付けていない</s>
            <s v-else-if="h.status === 'partial'"> ・ 未：{{ missing(h).join('、') }}</s>
          </div>
        </div>
        <p v-if="!history.length" class="cp-empty">この60日の記録はありません</p>
        <p v-else class="cp-empty">直近60日まで</p>
      </div>
    </div>
  </Teleport>
</template>

<style scoped>
.cp { position: fixed; inset: 0; z-index: 120; background: var(--bg); display: flex; flex-direction: column; }
.cp-top { flex: none; display: flex; align-items: center; gap: 8px; padding: 12px 14px; background: var(--surface); border-bottom: 1px solid var(--border); }
.cp-top b { flex: 1; text-align: center; font-size: 16px; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.cp-back { border: none; background: none; font: inherit; font-size: 14px; font-weight: 800; color: var(--primary); cursor: pointer; padding: 6px 0; min-width: 64px; text-align: left; }
.cp-sp { min-width: 64px; }
.cp-body { flex: 1; overflow-y: auto; padding: 12px 12px calc(40px + env(safe-area-inset-bottom)); display: grid; gap: 10px; align-content: start; max-width: 600px; width: 100%; margin: 0 auto; box-sizing: border-box; }
.cp-empty { margin: 0; padding: 10px 4px; text-align: center; font-size: 12.5px; color: var(--text-muted); }
.cp-rec-slots { display: flex; flex-wrap: wrap; gap: 4px; }
.cp-rec-slots span { font-size: 11px; font-weight: 800; padding: 2px 7px; border-radius: 999px; background: #fee2e2; color: #b91c1c; }
.cp-rec-slots span.ok { background: #dcfce7; color: #166534; }
.cp-rec { background: var(--surface); border: 1px solid var(--border); border-radius: 12px; padding: 10px 12px; display: grid; gap: 4px; cursor: pointer; }
.cp-rec-h { display: flex; align-items: center; gap: 8px; font-size: 13.5px; font-weight: 800; }
.cp-rec-h em { margin-left: auto; font-style: normal; font-size: 11px; padding: 2px 8px; border-radius: 999px; background: #dcfce7; color: #166534; }
.cp-rec-h em.skip { background: #e2e8f0; color: #475569; }
.cp-rec-h em.partial, .cp-rec-h em.none { background: #fee2e2; color: #b91c1c; }
.cp-rec-h em.open { background: #eff0ef; color: #303130; }
.cp-rec-s { font-size: 11.5px; color: var(--text-muted); line-height: 1.5; }
.cp-rec-s s { color: #b91c1c; text-decoration: none; font-weight: 800; }
</style>
