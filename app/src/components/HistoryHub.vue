<script setup lang="ts">
/**
 * 履歴（メニューの「履歴」から重ねて開く・User決定 2026-11-29）。業務は「これから」、履歴は「これまで」。
 * 2026-12-02 User（モック https://claude.ai/artifact/BVynCT6tmqVzc3B5nyPdKG）: カレンダーをやめて新しい日からの一覧に。
 * 種類ごとの色のタグ（KindTag）。上のタブか横に払って切り替える（5つの面が横につながる・2026-12-05）:
 * - 棚卸・発注: 完了した棚卸と発注。破棄した棚卸・発注は24時間だけ出し「元に戻す」（戻して続きから・親の restoreAndResume）
 * - 入出庫: 日ごとの入庫・出庫（RecordRow。押すと品目と数）
 * - 済んだ業務: DoneHistory を埋め込み
 * - 削除した業務: 消してから30日のやること・イベント・進行中。消せる人（作った人・オーナー）は元に戻せる
 * 戻る・Escape で閉じる（モーダルの層）。開いたら入出庫・発注の記録を取り込み直す（App が受ける）
 */
import { animateScrollLeft } from '../utils/scrollAnim.js'
import { ref, reactive, computed, watch, nextTick, onMounted, onUnmounted } from 'vue'
import { edgeTouchStart, edgeTouchEnd } from '../utils/edgeSwipe.js'
import { useEscapeKey } from '../composables/useEscapeKey.js'
import { useMovements } from '../composables/useMovements.js'
import { useOrders } from '../composables/useOrders.js'
import { useHistory } from '../composables/useHistory.js'
import { getSessions } from '../composables/useAuth.js'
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
import ModeTabs from './ModeTabs.vue'
import { isRecord } from '../composables/configShape.js'
import type { Task } from '../composables/useTasks.js'
import type { Checklist } from '../composables/useChecklists.js'
import type { SessionRow } from '../utils/sessionDay.js'

type Rec = Record<string, unknown>
// 記録の日付・時刻は外から来た値なので、文字・数のときだけ読む
const _str = (v: unknown): string => (typeof v === 'string' ? v : '')
const _ms = (v: unknown): number => new Date(typeof v === 'string' || typeof v === 'number' ? v : NaN).getTime()

const props = withDefaults(defineProps<{
  discarded?: readonly SessionRow[]        // 破棄して24時間以内の棚卸・発注（親の launcher）
  discardRemain?: (d: SessionRow) => string     // 残り時間の文字（例「あと18時間」）
  initialTab?: string             // 再読み込みで開き直したときのタブ
}>(), { discarded: () => [], discardRemain: () => '', initialTab: '' })
const emit = defineEmits<{ close: [], 'pick-day': [date: string], 'view-session': [s: unknown], 'open-upgrade': [], refresh: [], restore: [d: SessionRow] }>()
useEscapeKey(() => emit('close'), { key: () => `history:${tab.value}` })
onMounted(() => { emit('refresh'); _loadSessions() })
// 5つでも見切れないよう短い名前（読み上げは元の名前）。横に払っても切り替わる（D-066: 横＝切り替え）
const TABS = [
  { k: 'stock', label: '棚卸', aria: '棚卸・発注' }, { k: 'moves', label: '入出庫' }, { k: 'done', label: '済んだ', aria: '済んだ業務' },
  { k: 'deleted', label: '削除', aria: '削除した業務' }, { k: 'changes', label: '変更' },
]
const tab = ref(TABS.some(t => t.k === props.initialTab) ? props.initialTab : 'stock')
const _idx = (k: string) => TABS.findIndex(t => t.k === k)
// 中身は開いたタブと両隣をすぐ作り、残りは開く動きが済んでから手の空いたときに1つずつ作っておく。
// 押した瞬間に作ると、その重さで切り替えの動きが引っかかり、中身もワンテンポ遅れて出るため（User 2026-12-07）。一度作ったら残す
const seen = reactive<Record<string, boolean>>({ stock: true, moves: true })
watch(tab, k => { const i = _idx(k); for (const t of TABS.slice(Math.max(0, i - 1), i + 2)) seen[t.k] = true }, { immediate: true })
const _idle = (fn: () => void) => (typeof requestIdleCallback === 'function' ? requestIdleCallback(fn, { timeout: 400 }) : setTimeout(fn, 30))
let _prepT: ReturnType<typeof setTimeout> | undefined, _alive = true
function _prepRest() {
  if (!_alive) return
  const k = TABS.map(t => t.k).find(x => !seen[x])
  if (!k) return
  seen[k] = true
  _idle(_prepRest)
}
onMounted(() => { _prepT = setTimeout(() => _idle(_prepRest), 320) })   // 開く動き（0.26 秒）の後
onUnmounted(() => { _alive = false; clearTimeout(_prepT) })
const trackEl = ref<HTMLElement | null>(null)
const tabProgress = ref<number | null>(null)
function _goPane(k: string, smooth = true) {
  const el = trackEl.value
  if (!el || !el.clientWidth) return
  const left = _idx(k) * el.clientWidth
  if (Math.abs(el.scrollLeft - left) < 2) return
  _stopPane(); _stopPane = animateScrollLeft(el, left, { smooth })   // ほかの画面を開く速さ（0.26 秒）にそろえる（User 2026-12-07）
}
let _stopPane = () => {}
let _settleT: ReturnType<typeof setTimeout> | undefined
function onTrackScroll() {
  const el = trackEl.value
  if (!el || !el.clientWidth) return
  tabProgress.value = el.scrollLeft / el.clientWidth
  clearTimeout(_settleT)
  _settleT = setTimeout(() => {
    tabProgress.value = null
    const t = TABS[Math.max(0, Math.min(TABS.length - 1, Math.round(el.scrollLeft / el.clientWidth)))]
    if (t && t.k !== tab.value) tab.value = t.k
  }, 90)
}
watch(tab, k => nextTick(() => _goPane(k)))
onUnmounted(() => { clearTimeout(_settleT); _stopPane() })

const WEEK = ['日', '月', '火', '水', '木', '金', '土']
const today = localDateKey()
const dayLabel = (d: string) => {
  const x = new Date(`${d}T00:00:00`)
  return `${d === today ? '今日 ・ ' : ''}${x.getMonth() + 1}/${x.getDate()}（${WEEK[x.getDay()]}）`
}
const PAGE = 30
const _byDay = <T,>(list: readonly T[], keyOf: (x: T) => string) => {
  const m = new Map<string, T[]>()
  for (const x of list) { const k = keyOf(x); if (!k) continue; const g = m.get(k); if (g) g.push(x); else m.set(k, [x]) }
  return [...m.keys()].sort().reverse().map(d => ({ date: d, items: m.get(d) ?? [] }))
}

// ── 棚卸・発注 ──
const sessions = ref<Rec[]>([])
const loadingS = ref(true)
async function _loadSessions() {
  try { const r = await getSessions(); sessions.value = Array.isArray(r) ? r.filter(isRecord) : [] } catch (_) { sessions.value = [] } finally { loadingS.value = false }
}
const { getSnapshotBySessionId } = useHistory()
const { getOrders } = useOrders()
const completedStock = computed(() => {
  const all = sessions.value.filter(s => s.status === 'completed' && (s.type ?? 'stock') !== 'order')
    .sort((a, b) => _ms(b.endedAt ?? b.startedAt) - _ms(a.endedAt ?? a.startedAt))
  const lim = historyLimit()
  return Number.isFinite(lim) ? all.slice(0, lim) : all
})
const hiddenByPlan = computed(() => sessions.value.filter(s => s.status === 'completed' && (s.type ?? 'stock') !== 'order').length - completedStock.value.length)
const stockOrderDays = computed(() => {
  const recs = [
    ...stockRecords(completedStock.value, getSnapshotBySessionId).map(r => ({ ...r, _day: stockDateKey(r.session, getSnapshotBySessionId(r.session?.id)) })),
    ..._byDay(getOrders(), o => _str(o.date)).flatMap(d => mergeOrders(d.items).map(r => ({ ...r, _day: d.date }))),
  ]
  return _byDay(recs, r => r._day).map(d => ({ ...d, items: sortRecords(d.items) }))
})
const shownStockDays = ref(PAGE)
const discardedRows = computed(() => props.discarded.filter(d => d?.id))
const goneTitle = (d: SessionRow) => (d.type === 'order' ? '発注' : '棚卸')
const goneSub = (d: SessionRow) => [d.itemCount != null ? `${d.itemCount}品目` : '', props.discardRemain(d) ? `${props.discardRemain(d)}で消えます` : ''].filter(Boolean).join(' ・ ')

// ── 入出庫 ──
const { getMovements } = useMovements()
const shownDays = ref(PAGE)
const moveDays = computed(() => _byDay(getMovements().filter(m => !m.deletedAt && m.date), m => _str(m.date))
  .map(d => ({ date: d.date, recs: sortRecords(mergeMovements(d.items)) })))
const shownMoveDays = computed(() => moveDays.value.slice(0, shownDays.value))

// ── 削除した業務 ──
const kindOfTask = (t: Task) => (isEvent(t) ? 'event' : t.progress ? 'progress' : t.date === '' ? 'someday' : 'task')
const deletedDays = computed(() => _byDay(deletedTasks.value, t => localDateKey(new Date(t.deletedAt ?? NaN))))
const hm = (iso: string | null | undefined) => { const d = new Date(iso ?? NaN); return `${d.getHours()}:${String(d.getMinutes()).padStart(2, '0')}` }
const md = (k: string | null | undefined) => (k ? `${Number(k.slice(5, 7))}/${Number(k.slice(8, 10))}` : '')
const restoredMsg = ref('')
function onRestoreTask(t: Task) {
  if (restoreTask(t.id)) { restoredMsg.value = `「${t.text}」を元に戻しました`; setTimeout(() => { restoredMsg.value = '' }, 2600) }
}

const progOpen = ref<Task | null>(null)
const recOpen = ref<{ focus: Checklist | null } | null>(null)
</script>

<template>
  <div class="hh pt-page" role="dialog" aria-label="履歴">
    <header class="hh-h">
      <button type="button" class="hh-back" @click="emit('close')">‹ 戻る</button>
      <b>履歴</b>
      <span class="hh-sp" aria-hidden="true"></span>
    </header>
    <ModeTabs v-model="tab" class="hh-seg" :tabs="TABS" :progress="tabProgress" label="履歴の種類" />

    <div ref="trackEl" class="hh-body" @touchstart.passive="edgeTouchStart" @touchend="edgeTouchEnd" @touchcancel="edgeTouchEnd" @scroll.passive="onTrackScroll">
      <div class="hh-pane" data-k="stock" :inert="tab !== 'stock' || undefined">
        <template v-if="seen.stock">
          <!-- 棚卸・発注 -->
          <div class="hh-list">
            <section v-if="discardedRows.length" class="hh-day" aria-label="破棄した棚卸・発注">
              <h3>破棄（24時間は元に戻せます）</h3>
              <div class="hh-recs">
                <div v-for="d in discardedRows" :key="String(d.id)" class="hh-gone" :data-id="d.id">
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
        </template>
      </div>
      <div class="hh-pane" data-k="moves" :inert="tab !== 'moves' || undefined">
        <template v-if="seen.moves">
          <!-- 入出庫 -->
          <div class="hh-list">
            <p v-if="!moveDays.length" class="hh-empty">入出庫の記録はまだありません</p>
            <section v-for="d in shownMoveDays" :key="d.date" class="hh-day" :aria-label="dayLabel(d.date)">
              <h3>{{ dayLabel(d.date) }}</h3>
              <div class="hh-recs"><RecordRow v-for="r in d.recs" :key="r.key" :rec="r" tagged /></div>
            </section>
            <button v-if="moveDays.length > shownDays" type="button" class="hh-more" @click="shownDays += PAGE">もっと見る</button>
          </div>
        </template>
      </div>
      <div class="hh-pane" data-k="done" :inert="tab !== 'done' || undefined">
        <template v-if="seen.done">
          <DoneHistory embedded @open-progress="t => (progOpen = t)" @routine="recOpen = { focus: null }" />
        </template>
      </div>
      <div class="hh-pane" data-k="deleted" :inert="tab !== 'deleted' || undefined">
        <template v-if="seen.deleted">
          <!-- 削除した業務 -->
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
          </div>
        </template>
      </div>
      <div class="hh-pane" data-k="changes" :inert="tab !== 'changes' || undefined">
        <template v-if="seen.changes">
          <!-- 変更（AUDIT-001）: 業務・品目と設定・チェック表・スタッフを、誰が・いつ・前→後で -->
          <div class="hh-list">
            <ChangeLog :folded="false" show-name />
          </div>
        </template>
      </div>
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
.hh-body { flex: 1; min-height: 0; display: flex; overflow-x: auto; overflow-y: hidden; scroll-snap-type: x mandatory; overscroll-behavior-x: contain; scrollbar-width: none; }
.hh-body::-webkit-scrollbar { display: none; }
.hh-pane { flex: 0 0 100%; width: 100%; min-height: 0; display: flex; flex-direction: column; overflow-y: auto; overscroll-behavior-y: contain; scroll-snap-align: start; scroll-snap-stop: always; }
.hh-pane > * { flex: 1 1 auto; min-height: 0; }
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
