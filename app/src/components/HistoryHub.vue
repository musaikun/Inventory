<script setup>
/**
 * 履歴（メニューの「履歴」から重ねて開く・User決定 2026-11-29）。業務は「これから」、履歴は「これまで」。
 * 2026-12-02 User（モック https://claude.ai/artifact/BVynCT6tmqVzc3B5nyPdKG）: カレンダーをやめて新しい日からの一覧に。
 * 種類ごとの色のタグ（KindTag）。上で切り替える:
 * - 棚卸・発注: 完了した棚卸と発注。破棄した棚卸・発注は24時間だけ出し「元に戻す」（戻して続きから・親の restoreAndResume）
 * - 入出庫: 日ごとの入庫・出庫（RecordRow。押すと品目と数）
 * - 済んだ業務: DoneHistory を埋め込み
 * - 削除した業務: 消してから30日のやること・イベント・進行中。消せる人（作った人・管理者）は元に戻せる
 * 戻る・Escape で閉じる（モーダルの層）。開いたら入出庫・発注の記録を取り込み直す（App が受ける）
 */
import { ref, computed, onMounted } from 'vue'
import { useEscapeKey } from '../composables/useEscapeKey.js'
import { useMovements } from '../composables/useMovements.js'
import { useOrders } from '../composables/useOrders.js'
import { useHistory } from '../composables/useHistory.js'
import { getSessions, canSeeMoney } from '../composables/useAuth.js'
import { deletedTasks, canRestoreTask, restoreTask, isEvent, RESTORE_DAYS } from '../composables/useTasks.js'
import { mergeMovements, mergeOrders, stockRecords, sortRecords, stockDateKey } from '../services/journalRecords.js'
import { historyLimit, isPro } from '../utils/planLimits.js'
import { localDateKey } from '../utils/localDate.js'
import DoneHistory from './DoneHistory.vue'
import RecordRow from './RecordRow.vue'
import KindTag from './KindTag.vue'
import ProgressSheet from './ProgressSheet.vue'
import RoutineRecords from './RoutineRecords.vue'
import ChangeLog from './ChangeLog.vue'

const props = defineProps({
  discarded:     { type: Array, default: () => [] },        // 破棄して24時間以内の棚卸・発注（親の launcher）
  discardRemain: { type: Function, default: () => '' },     // 残り時間の文字（例「あと18時間」）
})
const emit = defineEmits(['close', 'pick-day', 'view-session', 'open-upgrade', 'refresh', 'restore'])
useEscapeKey(() => emit('close'))
onMounted(() => { emit('refresh'); _loadSessions() })
const TABS = [{ k: 'stock', label: '棚卸・発注' }, { k: 'moves', label: '入出庫' }, { k: 'done', label: '済んだ業務' }, { k: 'deleted', label: '削除した業務' }, { k: 'changes', label: '変更' }]
const tab = ref('stock')

const WEEK = ['日', '月', '火', '水', '木', '金', '土']
const today = localDateKey()
const dayLabel = d => {
  const x = new Date(`${d}T00:00:00`)
  return `${d === today ? '今日 ・ ' : ''}${x.getMonth() + 1}/${x.getDate()}（${WEEK[x.getDay()]}）`
}
const PAGE = 30
const _byDay = (list, keyOf) => {
  const m = new Map()
  for (const x of list) { const k = keyOf(x); if (!k) continue; if (!m.has(k)) m.set(k, []); m.get(k).push(x) }
  return [...m.keys()].sort().reverse().map(d => ({ date: d, items: m.get(d) }))
}

// ── 棚卸・発注 ──
const sessions = ref([])
const loadingS = ref(true)
async function _loadSessions() {
  try { sessions.value = (await getSessions()) ?? [] } catch (_) { sessions.value = [] } finally { loadingS.value = false }
}
const { getSnapshotBySessionId } = useHistory()
const { getOrders } = useOrders()
const completedStock = computed(() => {
  const all = sessions.value.filter(s => s.status === 'completed' && (s.type ?? 'stock') !== 'order')
    .sort((a, b) => new Date(b.endedAt ?? b.startedAt) - new Date(a.endedAt ?? a.startedAt))
  const lim = historyLimit()
  return Number.isFinite(lim) ? all.slice(0, lim) : all
})
const hiddenByPlan = computed(() => sessions.value.filter(s => s.status === 'completed' && (s.type ?? 'stock') !== 'order').length - completedStock.value.length)
const stockOrderDays = computed(() => {
  const recs = [
    ...stockRecords(completedStock.value, getSnapshotBySessionId).map(r => ({ ...r, _day: stockDateKey(r.session, getSnapshotBySessionId(r.session?.id)) })),
    ..._byDay(getOrders(), o => o.date).flatMap(d => mergeOrders(d.items).map(r => ({ ...r, _day: d.date }))),
  ]
  return _byDay(recs, r => r._day).map(d => ({ ...d, items: sortRecords(d.items) }))
})
const shownStockDays = ref(PAGE)
const discardedRows = computed(() => props.discarded.filter(d => d?.id))
const goneTitle = d => (d.type === 'order' ? '発注' : '棚卸')
const goneSub = d => [d.itemCount != null ? `${d.itemCount}品目` : '', props.discardRemain(d) ? `${props.discardRemain(d)}で消えます` : ''].filter(Boolean).join(' ・ ')

// ── 入出庫 ──
const { getMovements } = useMovements()
const shownDays = ref(PAGE)
const moveDays = computed(() => _byDay(getMovements().filter(m => !m.deletedAt && m.date), m => m.date)
  .map(d => ({ date: d.date, recs: sortRecords(mergeMovements(d.items)) })))
const shownMoveDays = computed(() => moveDays.value.slice(0, shownDays.value))

// ── 削除した業務 ──
const kindOfTask = t => (isEvent(t) ? 'event' : t.progress ? 'progress' : t.date === '' ? 'someday' : 'task')
const deletedDays = computed(() => _byDay(deletedTasks.value, t => localDateKey(new Date(t.deletedAt))))
const hm = iso => { const d = new Date(iso); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` }
const md = k => (k ? `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))}` : '')
const restoredMsg = ref('')
function onRestoreTask(t) {
  if (restoreTask(t.id)) { restoredMsg.value = `「${t.text}」を元に戻しました`; setTimeout(() => { restoredMsg.value = '' }, 2600) }
}

const progOpen = ref(null)
const recOpen = ref(null)
</script>

<template>
  <div class="hh pt-page" role="dialog" aria-label="履歴">
    <header class="hh-h">
      <button type="button" class="hh-back" @click="emit('close')">‹ 戻る</button>
      <b>履歴</b>
      <span class="hh-sp" aria-hidden="true"></span>
    </header>
    <div class="hh-seg" role="tablist" aria-label="履歴の種類">
      <button v-for="t in TABS" :key="t.k" type="button" role="tab" :aria-selected="tab === t.k" :class="{ on: tab === t.k }" @click="tab = t.k">{{ t.label }}</button>
    </div>

    <div class="hh-body">
      <!-- 棚卸・発注 -->
      <div v-if="tab === 'stock'" class="hh-list">
        <section v-if="discardedRows.length" class="hh-day" aria-label="破棄した棚卸・発注">
          <h3>破棄（24時間は元に戻せます）</h3>
          <div class="hh-recs">
            <div v-for="d in discardedRows" :key="d.id" class="hh-gone" :data-id="d.id">
              <KindTag kind="gone" />
              <span class="hh-tx"><b>{{ goneTitle(d) }}</b><small>{{ goneSub(d) }}</small></span>
              <button type="button" class="hh-undo" @click="emit('restore', d)">元に戻す</button>
            </div>
          </div>
        </section>
        <p v-if="!loadingS && !stockOrderDays.length && !discardedRows.length" class="hh-empty">棚卸・発注の記録はまだありません</p>
        <section v-for="d in stockOrderDays.slice(0, shownStockDays)" :key="d.date" class="hh-day" :aria-label="dayLabel(d.date)">
          <h3>{{ dayLabel(d.date) }}</h3>
          <div class="hh-recs"><RecordRow v-for="r in d.items" :key="r.key" :rec="r" tagged @view-session="s => emit('view-session', s)" /></div>
        </section>
        <button v-if="stockOrderDays.length > shownStockDays" type="button" class="hh-more" @click="shownStockDays += PAGE">もっと見る</button>
        <p v-if="!isPro() && hiddenByPlan > 0" class="hh-empty">過去 {{ hiddenByPlan }}件の棚卸は無料プランでは表示されません</p>
      </div>

      <!-- 入出庫 -->
      <div v-else-if="tab === 'moves'" class="hh-list">
        <p v-if="!moveDays.length" class="hh-empty">入出庫の記録はまだありません</p>
        <section v-for="d in shownMoveDays" :key="d.date" class="hh-day" :aria-label="dayLabel(d.date)">
          <h3>{{ dayLabel(d.date) }}</h3>
          <div class="hh-recs"><RecordRow v-for="r in d.recs" :key="r.key" :rec="r" tagged /></div>
        </section>
        <button v-if="moveDays.length > shownDays" type="button" class="hh-more" @click="shownDays += PAGE">もっと見る</button>
      </div>

      <!-- 変更（AUDIT-001）: 業務・品目と設定・チェック表・スタッフを、誰が・いつ・前→後で -->
      <div v-else-if="tab === 'changes'" class="hh-list">
        <ChangeLog :folded="false" show-name />
      </div>

      <!-- 削除した業務 -->
      <div v-else-if="tab === 'deleted'" class="hh-list">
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
      </div>

      <DoneHistory v-else embedded @open-progress="t => (progOpen = t)" @routine="recOpen = { focus: null }" />
    </div>

    <Transition name="toast"><div v-if="restoredMsg" class="toast" data-type="success" role="status">{{ restoredMsg }}</div></Transition>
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
.hh-seg { flex: none; display: flex; gap: 4px; margin: 10px 12px 4px; padding: 3px; border-radius: 12px; background: #e2edf0; overflow-x: auto; scrollbar-width: none; }
.hh-seg button { flex: 1 0 auto; border: none; background: none; border-radius: 9px; padding: 8px 8px; font: inherit; font-size: 12.5px; font-weight: 800; color: var(--text-muted, #4c6a72); cursor: pointer; white-space: nowrap; }
.hh-seg button.on { background: #fff; color: var(--primary, #0e7490); box-shadow: 0 1px 3px rgba(0,0,0,.08); }
.hh-body { flex: 1; min-height: 0; display: flex; flex-direction: column; overflow-y: auto; overscroll-behavior: contain; }
.hh-body > * { flex: 1 1 auto; min-height: 0; }
.hh-list { padding: 6px 12px calc(20px + env(safe-area-inset-bottom, 0px)); display: grid; gap: 12px; align-content: start; }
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
.hh-more { justify-self: center; border: 1.5px solid #bfd6dc; background: #fff; color: var(--primary, #0e7490); border-radius: 10px; padding: 8px 16px; font: inherit; font-weight: 800; cursor: pointer; }
</style>
