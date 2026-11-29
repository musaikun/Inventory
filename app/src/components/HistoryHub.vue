<script setup>
/**
 * 履歴（メニューの「履歴」から重ねて開く・User決定 2026-11-29・モック https://claude.ai/artifact/4RnWWJf7EhzdS7wJL9z4tH）。
 * 業務は「これから」、履歴は「これまで」。3つを1つの画面にまとめ、上で切り替える:
 * - 棚卸・発注: 以前の履歴カレンダー（HistoryCalendarPage を埋め込み。今日の行・カレンダー／一覧の切り替えは出さない＝in-journal）。日を押すと業務のその日へ
 * - 入出庫: 日ごとの入庫・出庫（RecordRow。押すと品目と数）
 * - 済んだ業務: 以前は業務の中の「✓ 履歴」（DoneHistory を埋め込み）
 * 戻る・Escape で閉じる（モーダルの層）。開いたら入出庫・発注の記録を取り込み直す（App が受ける）
 */
import { ref, computed, onMounted } from 'vue'
import { useEscapeKey } from '../composables/useEscapeKey.js'
import { useMovements } from '../composables/useMovements.js'
import { mergeMovements, sortRecords } from '../services/journalRecords.js'
import { localDateKey } from '../utils/localDate.js'
import HistoryCalendarPage from './HistoryCalendarPage.vue'
import DoneHistory from './DoneHistory.vue'
import RecordRow from './RecordRow.vue'
import ProgressSheet from './ProgressSheet.vue'
import RoutineRecords from './RoutineRecords.vue'

const emit = defineEmits(['close', 'pick-day', 'view-session', 'open-upgrade', 'refresh'])
useEscapeKey(() => emit('close'))
onMounted(() => emit('refresh'))

const TABS = [{ k: 'stock', label: '棚卸・発注' }, { k: 'moves', label: '入出庫' }, { k: 'done', label: '済んだ業務' }]
const tab = ref('stock')

// 入出庫: 新しい日から。最初は30日分、「もっと見る」で30日ずつ
const { getMovements } = useMovements()
const PAGE = 30
const shownDays = ref(PAGE)
const WEEK = ['日', '月', '火', '水', '木', '金', '土']
const today = localDateKey()
const dayLabel = d => {
  const x = new Date(`${d}T00:00:00`)
  return `${d === today ? '今日 ・ ' : ''}${x.getMonth() + 1}/${x.getDate()}（${WEEK[x.getDay()]}）`
}
const moveDays = computed(() => {
  const byDay = new Map()
  for (const m of getMovements()) {
    if (m.deletedAt || !m.date) continue
    if (!byDay.has(m.date)) byDay.set(m.date, [])
    byDay.get(m.date).push(m)
  }
  return [...byDay.keys()].sort().reverse().map(d => ({ date: d, recs: sortRecords(mergeMovements(byDay.get(d))) }))
})
const shownMoveDays = computed(() => moveDays.value.slice(0, shownDays.value))

const progOpen = ref(null)
const recOpen = ref(null)
</script>

<template>
  <div class="hh" role="dialog" aria-label="履歴">
    <header class="hh-h">
      <button type="button" class="hh-back" @click="emit('close')">‹ 戻る</button>
      <b>履歴</b>
      <span class="hh-sp" aria-hidden="true"></span>
    </header>
    <div class="hh-seg" role="tablist" aria-label="履歴の種類">
      <button v-for="t in TABS" :key="t.k" type="button" role="tab" :aria-selected="tab === t.k" :class="{ on: tab === t.k }" @click="tab = t.k">{{ t.label }}</button>
    </div>

    <div class="hh-body">
      <HistoryCalendarPage
        v-if="tab === 'stock'" embedded in-journal
        @pick-day="d => emit('pick-day', d)" @view-session="s => emit('view-session', s)" @open-upgrade="r => emit('open-upgrade', r)"
      />

      <div v-else-if="tab === 'moves'" class="hh-moves">
        <p v-if="!moveDays.length" class="hh-empty">入出庫の記録はまだありません</p>
        <section v-for="d in shownMoveDays" :key="d.date" class="hh-day" :aria-label="dayLabel(d.date)">
          <h3>{{ dayLabel(d.date) }}</h3>
          <div class="hh-recs"><RecordRow v-for="r in d.recs" :key="r.key" :rec="r" /></div>
        </section>
        <button v-if="moveDays.length > shownDays" type="button" class="hh-more" @click="shownDays += PAGE">もっと見る</button>
      </div>

      <DoneHistory v-else embedded @open-progress="t => (progOpen = t)" @routine="recOpen = { focus: null }" />
    </div>

    <ProgressSheet v-if="progOpen" :task="progOpen" @close="progOpen = null" />
    <RoutineRecords v-if="recOpen" :focus="recOpen.focus" @close="recOpen = null" />
  </div>
</template>

<style scoped>
/* 設定・レポートと同じく、ホームの上に重なる画面。中から開くシート（ProgressSheet など）は z-index 100 以上 */
.hh { position: fixed; inset: 0; z-index: 45; display: flex; flex-direction: column; background: var(--bg, #edf5f7); }
.hh-h { flex: none; display: flex; align-items: center; gap: 8px; padding: calc(12px + env(safe-area-inset-top, 0px)) 14px 10px; background: #fff; border-bottom: 1px solid #d6e6ea; }
.hh-back, .hh-sp { width: 64px; }
.hh-back { text-align: left; border: none; background: none; color: var(--primary, #0e7490); font: inherit; font-size: 14px; font-weight: 700; cursor: pointer; padding: 4px 2px; }
.hh-h b { flex: 1; text-align: center; font-size: 16px; font-weight: 800; color: #12303a; }
.hh-seg { flex: none; display: flex; gap: 4px; margin: 10px 12px 4px; padding: 3px; border-radius: 12px; background: #e2edf0; }
.hh-seg button { flex: 1; border: none; background: none; border-radius: 9px; padding: 8px 4px; font: inherit; font-size: 13px; font-weight: 800; color: var(--text-muted, #4c6a72); cursor: pointer; }
.hh-seg button.on { background: #fff; color: var(--primary, #0e7490); box-shadow: 0 1px 3px rgba(0,0,0,.08); }
.hh-body { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow-y: auto; overscroll-behavior: contain; }
.hh-body > * { flex: 1 1 auto; min-height: 0; }
.hh-moves { padding: 6px 12px calc(20px + env(safe-area-inset-bottom, 0px)); display: grid; gap: 12px; align-content: start; }
.hh-day h3 { margin: 4px 2px 6px; font-size: 12.5px; font-weight: 800; color: var(--text-muted, #4c6a72); font-variant-numeric: tabular-nums; }
.hh-recs { display: grid; gap: 6px; }
.hh-empty { margin: 24px 0; text-align: center; color: var(--text-muted, #4c6a72); font-size: 13px; }
.hh-more { justify-self: center; border: 1.5px solid #bfd6dc; background: #fff; color: var(--primary, #0e7490); border-radius: 10px; padding: 8px 16px; font: inherit; font-weight: 800; cursor: pointer; }
</style>
