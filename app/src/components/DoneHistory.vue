<script setup lang="ts">
import type { LoadState } from '../composables/useHomeLoad.js'
/**
 * 済んだ業務の履歴（業務管理の「完了履歴」・User 2026-11-18）。期間・種類・ジャンル・人・遅れ・文字で絞る。
 * 1か月までは端末にある分で出し、3か月・1年はサーバーから取り寄せる（端末の一覧には足さない）。
 * 行を押すと、どの業務も詳細が開く（済みを戻す・再対応は、詳細の帯から）。繰り返しは「繰り返しの実施」へ。
 */
import SegPick from './SegPick.vue'
import WorkItems, { type WorkItem } from './WorkItems.vue'
import { ref, computed, watch } from 'vue'
import { aliveTasks, type Task } from '../composables/useTasks.js'
import { isTask } from '../composables/taskShape.js'
import { reworkWord } from '../composables/taskUndo.js'
import { loadTasksFromD1 } from '../composables/useStore.js'
import { localDateKey } from '../utils/localDate.js'
import {useGroupTasks} from '../composables/useGroupTasks.js'
import {isAdmin,staffNames} from '../composables/useAuth.js'
import { PERIODS, KIND_LABEL, CATEGORY_LABEL, doneItems, filterDone, groupByDay, summarize, kindOf, lateness, whoDid, mergeById } from '../services/doneHistory.js'

withDefaults(defineProps<{ load?: LoadState }>(), { load: 'ok' })
const emit = defineEmits<{ open: [task: Task] }>()

const period = ref('30'), days = computed(() => Number(period.value))
const OPTIONS = PERIODS.map(p => ({ k: String(p.days), label: p.label }))
const kind = ref(''), category = ref(''), who = ref(''), late = ref(''), q = ref('')

// 端末にあるのは直近120日ほど。それより前を見るときだけ取り寄せる
const LOCAL_DAYS = 120
const fetched = ref<Task[]>([])
const loading = ref(false), loadErr = ref('')
watch(days, async d => {
  if (d <= LOCAL_DAYS || fetched.value.length) return
  loading.value = true; loadErr.value = ''
  const r = await loadTasksFromD1(d).catch(() => null)
  loading.value = false
  if (Array.isArray(r)) fetched.value = r.filter(isTask)
  else loadErr.value = '前の記録を取り寄せられませんでした。端末にある分だけ出しています'
})

// 全員が終えた全員完了も同じ一覧と件数に入れる。終えた時刻と人が分かるのは管理者だけ
interface TeamRow { id: string, text: string, date: string, doneAt: string, doneBy: string, kind: 'group' }
type Row = Task | TeamRow
const isTeam = (t: Row): t is TeamRow => t.kind === 'group'
const { items: team } = useGroupTasks(() => {}, () => (days.value > 31 ? 400 : 31))
const teamRows = computed((): TeamRow[] => (isAdmin.value ? team.value : []).flatMap(t => {
  const doneAt = t.percent === 100 ? (t.members ?? []).map(m => m.at || '').sort().at(-1) : ''
  if (!doneAt) return []
  const names = (t.members ?? []).map(m => staffNames.value.find(p => p.id === m.id)?.name || '在籍なし')
  return [{ id: t.id, text: t.text, date: t.day, doneAt, doneBy: names.join('・'), kind: 'group' }]
}))
const all = computed((): Row[] => [...doneItems(mergeById(aliveTasks.value, fetched.value)), ...teamRows.value].sort((a, b) => String(b.doneAt).localeCompare(String(a.doneAt))))
const inPeriod = computed(() => filterDone(all.value, { days: days.value }))
// 絞り込みの選択肢は、その期間に実際にあるものだけ
const categories = computed(() => {
  const has = new Set<unknown>(inPeriod.value.map(t => 'category' in t && t.category || 'none'))
  return [...Object.keys(CATEGORY_LABEL), 'none'].filter(k => has.has(k))
})
const people = computed(() => [...new Set(inPeriod.value.map(whoDid).filter(Boolean).flatMap(n => n.split('・')))].sort())
const shown = computed(() => filterDone(inPeriod.value, { kind: kind.value, category: category.value, late: late.value, q: q.value })
  .filter(t => !who.value || whoDid(t).split('・').includes(who.value)))
const groups = computed(() => groupByDay(shown.value))
const sum = computed(() => summarize(shown.value))
const filtered = computed(() => !!(kind.value || category.value || who.value || late.value || q.value.trim()))
function clearFilters() { kind.value = ''; category.value = ''; who.value = ''; late.value = ''; q.value = '' }

const WEEK = ['日', '月', '火', '水', '木', '金', '土']
const today = localDateKey()
function dayLabel(k: string) {
  const d = new Date(k + 'T00:00:00')
  const base = `${d.getMonth() + 1}/${d.getDate()}（${WEEK[d.getDay()]}）`
  return k === today ? `今日 ${base}` : base
}
const hm = (iso: string | null | undefined) => { if (!iso) return ''; const d = new Date(iso); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` }
const md = (k: string) => `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))}`
function lateWord(t: Row) {
  const l = lateness(t)
  return !l?.late ? '' : l.days > 0 ? `${l.days}日遅れ` : '時刻より遅れ'
}
/** 1行: 種類 ・ 済ませた人 ・ 時刻 ・ 分類 ・ 期間。全員完了は中身がここに出ているものだけなので開かない */
function item(t: Row): WorkItem {
  const k = kindOf(t), own = !isTeam(t)
  const span = k === 'progress' ? `${md(t.date)}〜${own && t.deadline ? ` 期限 ${md(t.deadline)}` : ''}` : ''
  return {
    id: t.id, text: t.text, go: own, warn: lateWord(t), note: own && t.note ? t.note : undefined,
    sub: [k === 'task' ? '' : KIND_LABEL[k], whoDid(t) || 'だれか', hm(t.doneAt), own && t.category ? CATEGORY_LABEL[t.category] : '', span, own && t.reopenCount ? '再完了' : '', own ? reworkWord(t) : ''].filter(Boolean).join(' ・ '),
  }
}
function pick(id: string) { const t = shown.value.find(x => x.id === id); if (t && !isTeam(t)) emit('open', t) }
</script>

<template>
  <div class="dh">
    <SegPick v-model="period" :options="OPTIONS" label="期間" :cols="4" />
    <input v-model="q" class="dh-q" type="search" placeholder="名前・メモで検索" aria-label="名前・メモで検索" />
    <!-- 絞り込みは4つとも置いたままにする（選ぶものが無ければ押せない） -->
    <div class="dh-chips">
      <select v-model="kind" aria-label="種類" :class="{ on: kind }">
        <option value="">種類</option>
        <option v-for="(l, k) in KIND_LABEL" :key="k" :value="k">{{ l }}</option>
      </select>
      <select v-model="category" aria-label="分類" :class="{ on: category }" :disabled="!category && categories.length < 2">
        <option value="">分類</option>
        <option v-for="c in categories" :key="c" :value="c">{{ c === 'none' ? '分類なし' : CATEGORY_LABEL[c] }}</option>
      </select>
      <select v-model="who" aria-label="済ませた人" :class="{ on: who }" :disabled="!who && people.length < 2">
        <option value="">人</option>
        <option v-for="n in people" :key="n" :value="n">{{ n }}</option>
      </select>
      <select v-model="late" aria-label="期限" :class="{ on: late }">
        <option value="">期限</option>
        <option value="ok">期限内</option>
        <option value="late">遅れ</option>
      </select>
    </div>
    <div class="dh-sum">
      <p aria-live="polite">
        <template v-if="load === 'ok' || sum.total"><b>{{ sum.total }}</b>件<template v-if="sum.late"> ・ <em>遅れ {{ sum.late }}件</em></template><template v-for="(l, k) in KIND_LABEL" :key="k"><template v-if="sum.byKind[k]"> ・ {{ l }} {{ sum.byKind[k] }}</template></template></template>
      </p>
      <button type="button" class="dh-clear" :disabled="!filtered" @click="clearFilters">絞り込みを外す</button>
    </div>
    <p v-if="loading" class="dh-note">前の記録を取り寄せています…</p>
    <p v-else-if="loadErr" class="dh-note warn" role="status">{{ loadErr }}</p>
    <WorkItems v-for="g in groups" :key="g.day" :title="dayLabel(g.day)" :count="`${g.items.length}件`" :items="g.items.map(item)" @pick="pick" />
    <p v-if="!groups.length && !loading && load !== 'failed'" class="dh-note">{{ load === 'loading' ? '読み込み中…' : filtered ? '当てはまる業務はありません' : 'この期間に済んだ業務はありません' }}</p>
  </div>
</template>

<style scoped>
.dh-q { width: 100%; min-height: 46px; box-sizing: border-box; margin: 8px 0; padding: 0 12px; border: 1.5px solid #7f9aa3; border-radius: 12px; background: var(--surface); font: inherit; font-size: 16px; color: var(--text); }
.dh-chips { display: grid; grid-template-columns: repeat(4, minmax(0, 1fr)); gap: 6px; }
select { min-width: 0; min-height: 46px; padding: 0 6px; border: 1.5px solid #b3c5cc; border-radius: 12px; background: var(--surface); font: inherit; font-size: 16px; font-weight: 700; color: var(--text); }
select.on { border-color: #24458c; color: #24458c; }
select:disabled { background: none; color: #6b8089; }
.dh-sum { display: flex; align-items: center; justify-content: space-between; gap: 10px; }
.dh-sum p { margin: 0; font-size: 14px; }
.dh-sum em { font-style: normal; font-weight: 700; color: #b42318; }
.dh-clear { flex: none; min-height: 44px; padding: 0; border: 0; background: none; font: inherit; font-size: 14px; font-weight: 700; color: var(--icon); cursor: pointer; }
.dh-clear:disabled { font-weight: 500; color: #6b8089; cursor: default; }
.dh-note { margin: 0; padding: 10px 0; font-size: 14px; color: #3f5a62; }
.dh-note.warn { color: #8a4b00; }
</style>
