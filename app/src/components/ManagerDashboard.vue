<script setup lang="ts">
import { registerRestorer } from '../composables/nav.js'
import { useEscapeKey, useLayerWhile } from '../composables/useEscapeKey.js'
import { askConfirm } from '../composables/askConfirm.js'
import LineIcon from './LineIcon.vue'
import ReportSummary from './ReportSummary.vue'
import ReportTrendView from './ReportTrendView.vue'
import ReportGenreView from './ReportGenreView.vue'
import ReportDiffView from './ReportDiffView.vue'
import ReportAbcView from './ReportAbcView.vue'
import { ref, computed, onUnmounted } from 'vue'
import { orphanSnapshots } from '../services/historyOrphans.js'
import { useReportData, type ReportSnap } from '../composables/useReportData'
import { useDiffAlert } from '../composables/useDiffAlert'
import { reportCards } from '../utils/reportCards'
import { yen as _yen, weekdayOf as _weekday, fmtDate as _fmtDate } from '../utils/reportFormat'

const props = withDefaults(defineProps<{
  snapshots?: ReportSnap[]
  // D1 の sessions（カレンダーが見ている一覧）。null = 取得できていない → 食い違いを判定しない
  sessions?: unknown[] | null
  // embedded: ホームの「レポート」タブに置くとき。重ねて開かず、一覧では戻るを出さない
  embedded?: boolean
}>(), { snapshots: () => [], sessions: null, embedded: false })
const emit = defineEmits<{
  close: []
  'delete-orphan': [snap: ReportSnap]
  'view-snapshot': [snap: ReportSnap | null]
  'fix-prices': []
}>()

// カレンダーに無い棚卸（記録だけ残っている）。分析には入ってしまうので、ここで見せて消せるようにする
// orphanSnapshots は渡した記録をそのまま（新しい順で）返す。型の付いた元の記録に戻して持つ
const orphans = computed((): ReportSnap[] => {
  const found: unknown = orphanSnapshots(props.snapshots, props.sessions)
  if (!Array.isArray(found)) return []
  return found.flatMap((f: unknown) => props.snapshots.filter(s => s === f))
})
function orphanItems(s: ReportSnap) { return (s.items || []).filter(i => i.qty != null).length }
async function onDeleteOrphan(s: ReportSnap) {
  if (!await askConfirm({ title: `${s.date} の棚卸の記録を削除しますか？`, body: 'カレンダーには無い記録です。この操作は取り消せません。', ok: '削除する', danger: true })) return
  emit('delete-orphan', s)
}

const {
  hasData, months, selectedMonth, curDesignation, current, prevSnap, canValue,
  monthLabel: _monthLabel, summary, anomalies, trend, genreBreakdown, abc,
} = useReportData(() => props.snapshots)
const { alertMode, effectiveMode, threshold, floorValue, floorQty, diffRows } = useDiffAlert(current, prevSnap, canValue)

// ── 画面の切り替え ─────────────────────────────────
// トップは要約と項目カードだけ。全部を1画面に並べると、見たい分析まで長くスクロールすることになる。
// カードを押すとその分析だけの画面へ。戻る（端末の戻るも）でトップへ戻る。
const view = ref('hub')   // 'hub' | 'trend' | 'genre' | 'diff' | 'abc' | 'anomaly' | 'orphan'
function openView(v: string) { view.value = v; window.scrollTo?.(0, 0) }
function back() { if (view.value !== 'hub') view.value = 'hub'; else emit('close') }
// 戻る・Escape: 分析の中の画面なら一覧へ、一覧なら閉じる（それぞれ層。開いた順に戻る・nav.js）
if (!props.embedded) useEscapeKey(() => emit('close'), { key: 'report' })
useLayerWhile(() => view.value !== 'hub', () => { view.value = 'hub' }, { key: () => `rview:${view.value}` })
onUnmounted(registerRestorer('rview', (v: unknown) => { if (typeof v === 'string' && v) view.value = v }))

type Anomaly = Record<string, unknown>
const ANOMALY_TEXT: Record<string, (a: Anomaly) => string> = {
  unit_changed:        a => `単位が変わりました（${String(a.prevUnit || '—')} → ${String(a.curUnit || '—')}）`,
  unexpected_increase: a => `思わぬ増加（${String(a.prev)} → ${String(a.cur)}）`,
  extreme_ratio:       a => `桁違いの可能性（${String(a.prev)} → ${String(a.cur)}、×${String(a.ratio)}）`,
}
function anomalyText(a: Anomaly) { return (typeof a.type === 'string' ? ANOMALY_TEXT[a.type]?.(a) : undefined) ?? '要確認' }

// 項目カード。使えないものも隠さず、理由を添えて灰色で出す（何を揃えれば見られるか分かるように）
const cards = computed(() => reportCards({
  trend: trend.value, genres: genreBreakdown.value, diff: diffRows.value, hasPrev: !!prevSnap.value,
  abc: abc.value, orphanCount: orphans.value.length, anomalyCount: anomalies.value.length,
}))
const VIEW_TITLE: Record<string, string> = { orphan: 'カレンダーに無い棚卸', trend: '在庫金額の推移', genre: '分類別在庫金額', diff: '前回差アラート', abc: 'ABC分析', anomaly: '要確認' }
</script>

<template>
  <div :class="embedded ? 'dash-embedded' : 'dash-overlay pt-page'">
    <div v-if="!embedded || view !== 'hub'" class="dash-header">
      <button class="dash-back" @click="back"><LineIcon name="left" /> 戻る</button>
      <div class="dash-title"><LineIcon v-if="view === 'hub'" name="chart" tone /> {{ view === 'hub' ? 'レポート' : VIEW_TITLE[view] }}</div>
      <div class="dash-header-spacer"></div>
    </div>

    <div class="dash-body">
      <div v-if="!hasData" class="dash-empty">
        <div class="dash-empty-icon"><LineIcon name="chart" tone /></div>
        <div class="dash-empty-title">分析できるデータがありません</div>
        <div class="dash-empty-desc">棚卸を完了すると在庫金額・差異が表示されます</div>
      </div>

      <template v-else>
        <!-- 詳細画面では、どの月を見ているかだけを1行で出す -->
        <div v-if="view !== 'hub'" class="dash-context">
          {{ selectedMonth?.slice(0, 4) }}年{{ +(selectedMonth?.slice(5) || 0) }}月の月末在庫（{{ _fmtDate(summary?.date) }}）
        </div>

        <template v-if="view === 'hub'">
        <!-- 分析する月（月末在庫を自動選択）-->
        <div class="dash-picker">
          <label class="dash-picker-label" for="dash-month">分析する月（月末在庫を自動選択）</label>
          <select id="dash-month" v-model="selectedMonth" class="dash-picker-select">
            <option v-for="mk in months" :key="mk" :value="mk">{{ _monthLabel(mk) }}</option>
          </select>
        </div>

        <!-- 金額データなしの黄色い注意は出さない（User 2026-10-01。下のカードに「金額データなし」が出る） -->

        <!-- サマリー -->
        <ReportSummary
          v-if="summary" class="dash-section"
          :summary="summary" :month="selectedMonth" :manual="!!curDesignation?.manual" :can-open="!!current?.sessionId"
          @fix-prices="emit('fix-prices')" @open="emit('view-snapshot', current)"
        />

        <!-- 分析の項目。押すとその分析だけの画面へ -->
        <div class="dash-cards">
          <button
            v-for="c in cards" :key="c.key" type="button"
            :class="['dash-card', { off: !c.ok, warn: c.warn }]" :disabled="!c.ok"
            @click="openView(c.key)"
          >
            <span class="dash-card-head"><span class="dash-card-icon"><LineIcon :name="c.icon" tone /></span>{{ c.title }}</span>
            <span v-if="c.value" class="dash-card-value">{{ c.value }}</span>
            <span class="dash-card-sub">{{ c.sub }}</span>
          </button>
        </div>
        </template>

        <!-- カレンダーに無い棚卸（sessions に行が無く、記録だけ残っているもの）-->
        <div v-if="view === 'orphan'" class="dash-section">
          <div class="dash-abc-desc">
            履歴カレンダーには無いのに、棚卸の記録だけが残っているものです。以前の削除で記録が消えきらなかったか、
            別の端末で削除した棚卸の記録です。在庫分析の計算に入ってしまうので、心当たりが無ければ削除してください。
          </div>
          <div v-if="!orphans.length" class="dash-alert-empty">ありません</div>
          <div v-for="s in orphans" :key="s.sessionId" class="dash-alert-row">
            <span class="dash-alert-item">{{ _fmtDate(s.date) }}（{{ _weekday(s.date) }}）{{ s.source === 'import' ? '・取込' : '' }}</span>
            <span class="dash-alert-change">{{ orphanItems(s) }}品目{{ s.totalValue != null ? ' ' + _yen(s.totalValue) : '' }}</span>
            <button type="button" class="dash-orphan-del" @click="onDeleteOrphan(s)">削除</button>
          </div>
        </div>

        <!-- 要確認（異常値）-->
        <div v-if="view === 'anomaly'" class="dash-section">
          <div class="dash-abc-desc">前回の棚卸と比べて、単位が変わった・桁が違う可能性がある品目です。入力ミスでないか確かめてください。</div>
          <div v-for="a in anomalies" :key="String(a.item) + String(a.type)" class="dash-alert-row">
            <span class="dash-alert-item">{{ a.item }}</span>
            <span class="dash-alert-change gone">{{ anomalyText(a) }}</span>
          </div>
        </div>

        <!-- 在庫金額推移 -->
        <ReportTrendView v-if="view === 'trend' && trend.length >= 2" class="dash-section" :trend="trend" />

        <!-- ジャンル別在庫金額 -->
        <ReportGenreView v-if="view === 'genre' && genreBreakdown.length" class="dash-section" :rows="genreBreakdown" />

        <!-- 前回差アラート -->
        <ReportDiffView
          v-if="view === 'diff' && prevSnap" v-model:mode="alertMode"
          v-model:threshold="threshold" v-model:floor-value="floorValue" v-model:floor-qty="floorQty" class="dash-section"
          :diff-rows="diffRows" :can-value="canValue" :effective-mode="effectiveMode"
        />
        <div v-else-if="view === 'diff'" class="dash-section dash-note">
          この棚卸より前のデータがないため、差異アラートは表示できません
        </div>

        <!-- ABC分析 -->
        <ReportAbcView v-if="view === 'abc' && abc" class="dash-section" :abc="abc" />
      </template>
    </div>
  </div>
</template>

<style scoped>
.dash-overlay {
  position: fixed;
  inset: 0;
  z-index: 2000;
  background: #f5f6f8;
  display: flex;
  flex-direction: column;
}
.dash-embedded { display: flex; flex-direction: column; background: #f5f6f8; }
.dash-embedded .dash-body { overflow: visible; padding: 8px 0; }   /* カードは横いっぱいに（User 2026-10-01） */
.dash-header {
  display: flex;
  align-items: center;
  padding: 12px 16px;
  background: #fff;
  border-bottom: 1px solid #e5e7eb;
  flex-shrink: 0;
}
.dash-back {
  background: none;
  border: none;
  color: var(--primary);
  font-size: 16px;
  cursor: pointer;
  padding: 4px 8px;
}
.dash-title { font-weight: 700; font-size: 16px; flex: 1; text-align: center; }
.dash-header-spacer { width: 56px; }
.dash-body { flex: 1; overflow-y: auto; padding: 16px; -webkit-overflow-scrolling: touch; }

.dash-empty { text-align: center; padding: 64px 24px; color: #6b7280; }
.dash-empty-icon { font-size: 48px; margin-bottom: 12px; }
.dash-empty-title { font-weight: 700; margin-bottom: 6px; color: #374151; }
.dash-empty-desc { font-size: 13px; }

.dash-picker { margin-bottom: 14px; }
.dash-picker-label { display: block; font-size: 12px; color: #4b5563; margin-bottom: 4px; }
.dash-picker-select {
  width: 100%; padding: 10px 12px; font-size: 14px; border: 1px solid #d1d5db;
  border-radius: 10px; background: #fff; color: #111827; appearance: none;
}

.dash-section {
  background: #fff;
  border-radius: 14px;
  padding: 16px;
  margin-bottom: 14px;
  box-shadow: 0 1px 2px rgba(0,0,0,0.04);
}
.dash-orphan-del { flex-shrink: 0; margin-left: 8px; min-height: 36px; padding: 4px 10px; border: 1.5px solid #fecaca; border-radius: 8px; background: #fff; color: #dc2626; font-size: 12px; font-weight: 800; cursor: pointer; }
.dash-context { font-size: 12px; font-weight: 700; color: #4c6a72; margin-bottom: 10px; }
.dash-cards { display: grid; grid-template-columns: 1fr 1fr; gap: 10px; }
.dash-card {
  display: flex; flex-direction: column; align-items: flex-start; gap: 4px; min-height: 104px;
  padding: 12px; border: 1px solid #e5e7eb; border-radius: 14px; background: #fff; text-align: left;
  font: inherit; cursor: pointer; box-shadow: 0 1px 2px rgba(0,0,0,0.04); -webkit-tap-highlight-color: transparent;
}
.dash-card:active:not(:disabled) { background: #f6fafb; }
.dash-card-head { display: flex; align-items: center; gap: 5px; font-size: 12.5px; font-weight: 800; color: #374151; }
.dash-card-icon { font-size: 14px; }
.dash-card-value { font-size: 19px; font-weight: 800; color: #12303a; line-height: 1.2; }
.dash-card-sub { font-size: 11px; color: #6b7280; line-height: 1.45; }
.dash-card.warn { border-color: #fde68a; background: #fffbeb; }
.dash-card.warn .dash-card-value { color: #b45309; }
.dash-card.off { cursor: default; background: #f9fafb; }
.dash-card.off .dash-card-head { color: #6b7280; }
.dash-card.off .dash-card-sub { color: #6b7280; }
.dash-alert-row { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; padding: 6px 0; border-bottom: 1px solid #f6f7f9; }
.dash-alert-item { font-size: 13px; color: #374151; flex-shrink: 1; word-break: break-all; }
.dash-alert-change { font-size: 12px; white-space: nowrap; text-align: right; color: #6b7280; }
.dash-alert-change.gone { color: #b45309; }
.dash-alert-empty { font-size: 13px; color: #6b7280; text-align: center; padding: 16px 0; }

.dash-note { font-size: 13px; color: #6b7280; text-align: center; }

.dash-abc-desc { font-size: 12px; color: #6b7280; line-height: 1.6; margin-bottom: 12px; }
</style>
