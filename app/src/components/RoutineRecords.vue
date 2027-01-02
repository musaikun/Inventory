<script setup lang="ts">
/**
 * 繰り返しの記録（User決定 2026-10-23）。形は業務の詳細と同じ（WorkPage）で、月は下の帯で送る（UX-001）。
 * 文字の行だと抜けた日を探すのが大変なので、色で見る。
 * - 一覧（期間のマス）は RoutineOverview（業務管理の履歴）
 * - 月のカレンダー（月を送れる）。日を押すとその日の中身（誰がいつ・抜けた項目）
 * - 毎週・毎月のものは予定の日だけ色。今日と先の日は率に数えない
 */
import LineIcon from './LineIcon.vue'
import WorkPage from './WorkPage.vue'
import DockNav from './DockNav.vue'
import { ref, computed } from 'vue'
import { checklistRuns, type Checklist } from '../composables/useChecklists.js'
import { isRecord } from '../composables/configShape.js'
import { dayStatus, statusStats, monthDays, dayChecklist, whenLabel, isSimple, doneLate, type DayChecklist } from '../services/checklistSchedule.js'
import { localDateKey } from '../utils/localDate.js'

const props = defineProps<{ focus: Checklist }>()
const emit = defineEmits<{
  close: []
  'open-run': [run: { cl: Checklist, date: string, slot: string }]
}>()
const RED_BELOW = 85
const today = localDateKey()
const WEEK = ['日', '月', '火', '水', '木', '金', '土']

const md = (k: string | null | undefined) => { if (!k) return ''; const d = new Date(k + 'T00:00:00'); return `${d.getMonth() + 1}/${d.getDate()}` }

// ── 1つのカレンダー ──
const target = computed(() => props.focus)
const thisMonth = () => { const d = new Date(); return { y: d.getFullYear(), m: d.getMonth() } }
const ym = ref(thisMonth())
const month = computed(() => monthDays(ym.value.y, ym.value.m))
const cells = computed(() => month.value.days.map(k => ({ k, d: Number(k.slice(8)), s: dayStatus(target.value, checklistRuns.value, k, today) })))
const mStats = computed(() => statusStats(target.value, checklistRuns.value, month.value.days, today))
function shift(n: number) { const d = new Date(ym.value.y, ym.value.m + n, 1); ym.value = { y: d.getFullYear(), m: d.getMonth() }; picked.value = null }
function toNow() { ym.value = thisMonth(); picked.value = null }
const picked = ref<string | null>(null)
const pickedDay = computed(() => (picked.value ? dayChecklist(target.value, checklistRuns.value, picked.value) : null))
const hm = (iso: string | undefined) => { if (!iso) return ''; const d = new Date(iso), k = localDateKey(d); return `${picked.value && k !== picked.value ? `${md(k)} ` : ''}${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` }
// 印（記録の形のものだけ）
const _marks = (s: DayChecklist['slots'][number]) => Object.values(s.marks).filter(isRecord)
const missing = (r: DayChecklist) => r.slots.flatMap(s => s.items.filter(it => !s.marks[it.id]).map(it => (r.totalSlots > 1 ? `${s.slot}の回：${it.text}` : it.text)))
const names = (r: DayChecklist) => [...new Set(r.slots.flatMap(s => _marks(s).map(m => m.by)).filter(Boolean))].join('・')
const span = (r: DayChecklist) => { const a = r.slots.flatMap(s => _marks(s).map(m => m.at)).filter((x): x is string => typeof x === 'string' && !!x).sort(); return a.length ? `${hm(a[0])}${a.length > 1 ? `〜${hm(a[a.length - 1])}` : ''}` : '' }
const STATUS_TEXT: Record<string, string> = { y: 'やった', p: '途中で終わり', n: '抜け', s: 'スキップ', t: '今日（まだ）', f: '先の日' }

const isNow = computed(() => { const t = thisMonth(); return t.y === ym.value.y && t.m === ym.value.m })
function openRun() {
  const d = pickedDay.value
  if (!picked.value || !d) return
  emit('open-run', { cl: target.value, date: picked.value, slot: (d.slots.find(s => !s.complete) ?? d.slots[0])?.slot ?? '' })
}
const rateCls = (r: number | null) => (r == null ? '' : r < RED_BELOW ? 'bad' : 'good')
</script>

<template>
  <WorkPage icon="repeat" kind="実施の記録" :title="String(target.name ?? '')" :label="`${target.name}の記録`" :rows="[{ k: '繰り返し', v: whenLabel(target) }]" @close="emit('close')">
    <template #nav><DockNav unit="月" label="今月" :now="isNow" @step="shift" @today="toNow" /></template>
      <section class="wp-sec rtr" :aria-label="`${ym.y}年${ym.m + 1}月`">
        <h3>{{ ym.y }}年 {{ ym.m + 1 }}月</h3>
        <div class="rtr-stats">
          <div><b :class="rateCls(mStats.rate)">{{ mStats.rate == null ? '—' : `${mStats.rate}%` }}</b><small>やった率{{ mStats.late ? `・うち後日 ${mStats.late}` : '' }}</small></div>
          <div><b class="bad">{{ mStats.n }}</b><small>抜け</small></div>
          <div><b class="mid">{{ mStats.p }}</b><small>途中</small></div>
        </div>
        <div class="rtr-cal">
          <span v-for="w in WEEK" :key="w" class="w">{{ w }}</span>
          <span v-for="i in month.firstDow" :key="`b${i}`" class="blank"></span>
          <button v-for="c in cells" :key="c.k" type="button" :class="['d', c.s, { pick: picked === c.k }]" :disabled="c.s === 'o' || c.s === 'f'"
            :aria-label="`${c.d}日 ${STATUS_TEXT[c.s] || '予定なし'}`" @click="picked = c.k">{{ c.d }}</button>
        </div>
        <div class="rtr-leg"><span><i class="y"></i>やった</span><span><i class="n"></i>抜け</span><span><i class="p"></i>途中</span><span><i class="s"></i>スキップ</span></div>
        <div v-if="pickedDay" class="rtr-day">
          <b>{{ md(picked) }}（{{ WEEK[new Date(picked + 'T00:00:00').getDay()] }}） {{ STATUS_TEXT[dayStatus(target, checklistRuns, picked ?? '', today)] }}{{ doneLate(pickedDay) ? '（後の日に実施）' : '' }}<template v-if="!isSimple(target) || pickedDay.totalSlots > 1"> ・ {{ pickedDay.totalSlots > 1 ? `${pickedDay.doneSlots}/${pickedDay.totalSlots}回` : `${pickedDay.filled}/${pickedDay.total}` }}</template></b>
          <span v-if="names(pickedDay)" class="rtr-who">{{ names(pickedDay) }} {{ span(pickedDay) }}</span>
          <span v-if="missing(pickedDay).length && !pickedDay.complete" class="rtr-miss">抜け：{{ missing(pickedDay).join('・') }}</span>
          <button type="button" class="rtr-open" @click="openRun">この日の実施を見る <LineIcon name="right" /></button>
        </div>
      </section>
  </WorkPage>
</template>

<style scoped>
.rtr { gap: 10px; }
.rtr-stats { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); }
.rtr-stats b { display: block; font-size: 20px; font-variant-numeric: tabular-nums; } .rtr-stats small { font-size: 13px; color: #3f5a62; }
.good { color: #146c43; } .bad { color: #b42318; } .mid { color: #8a4b00; }
.rtr-leg { display: flex; flex-wrap: wrap; gap: 4px 14px; font-size: 13px; color: #3f5a62; }
.rtr-leg i { display: inline-block; width: 11px; height: 11px; margin-right: 4px; border-radius: 3px; vertical-align: -1px; }
.rtr-leg i.s { background: #cbd5e1; } .rtr-leg i.y { background: #22c55e; } .rtr-leg i.n { background: #f87171; } .rtr-leg i.p { background: #fbbf24; }
.rtr-cal { display: grid; grid-template-columns: repeat(7, minmax(0, 1fr)); gap: 4px; }
.rtr-cal .w { font-size: 13px; font-weight: 700; color: #3f5a62; text-align: center; }
.rtr-cal .d { aspect-ratio: 1; width: 100%; padding: 0; border: 0; border-radius: 10px; background: var(--surface); color: #334155; font: inherit; font-size: 14px; font-weight: 700; position: relative; cursor: pointer; }
.rtr-cal .d.s { background: #e2e8f0; color: #475569; } .rtr-cal .d.y { background: #dcfce7; color: #166534; } .rtr-cal .d.n { background: #fee2e2; color: #b91c1c; } .rtr-cal .d.p { background: #fef3c7; color: #92400e; }
.rtr-cal .d.t { outline: 2px solid #24458c; outline-offset: -2px; }
.rtr-cal .d.o, .rtr-cal .d.f { background: transparent; color: #82939b; cursor: default; }
.rtr-cal .d.n::after { content: ''; position: absolute; left: calc(50% - 5px); bottom: 2px; width: 10px; height: 10px; background: currentColor; -webkit-mask: var(--ic-close) center/contain no-repeat; mask: var(--ic-close) center/contain no-repeat; }
.rtr-cal .d.y::after { content: ''; position: absolute; left: calc(50% - 3px); bottom: 3px; width: 6px; height: 6px; border-radius: 50%; background: #16a34a; }
.rtr-cal .d.pick { box-shadow: 0 0 0 3px #24458c; }
.rtr-day { display: grid; gap: 2px; padding-top: 8px; border-top: 1px solid #9db3bb; font-size: 15px; }
.rtr-who { font-size: 14px; color: #3f5a62; }
.rtr-miss { font-size: 14px; color: #b42318; font-weight: 700; }
.rtr-open { display: flex; align-items: center; justify-content: space-between; min-height: 48px; padding: 0; border: 0; border-bottom: 1px solid #cfdde2; background: none; color: var(--icon); font: inherit; font-weight: 700; cursor: pointer; }
</style>
