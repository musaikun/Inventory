<script setup>
import { registerRestorer } from '../composables/nav.js'
import { useEscapeKey, useLayerWhile } from '../composables/useEscapeKey.js'
import { askConfirm } from '../composables/askConfirm.js'
import LineIcon from './LineIcon.vue'
import { ref, computed, watch, onUnmounted } from 'vue'
import { designateMonthEnds } from '../utils/businessDate.js'
import { detectAnomalies } from '../utils/analysisQuality.js'
import { orphanSnapshots } from '../services/historyOrphans.js'

const props = defineProps({
  snapshots: { type: Array, default: () => [] },
  // D1 の sessions（カレンダーが見ている一覧）。null = 取得できていない → 食い違いを判定しない
  sessions:  { type: Array, default: null },
  // embedded: ホームの「レポート」タブに置くとき。重ねて開かず、一覧では戻るを出さない
  embedded:  { type: Boolean, default: false },
})
const emit = defineEmits(['close', 'delete-orphan', 'view-snapshot', 'fix-prices'])

// カレンダーに無い棚卸（記録だけ残っている）。分析には入ってしまうので、ここで見せて消せるようにする
const orphans = computed(() => orphanSnapshots(props.snapshots, props.sessions))
function orphanItems(s) { return (s.items || []).filter(i => i.qty != null).length }
async function onDeleteOrphan(s) {
  if (!await askConfirm({ title: `${s.date} の棚卸の記録を削除しますか？`, body: 'カレンダーには無い記録です。この操作は取り消せません。', ok: '削除する', danger: true })) return
  emit('delete-orphan', s)
}

const WEEKDAYS = ['日', '月', '火', '水', '木', '金', '土']

const hasData = computed(() => props.snapshots.length > 0)

// 日付 → スナップショット
const byDate = computed(() => {
  const m = {}
  for (const s of props.snapshots) if (s?.date) m[s.date] = s
  return m
})

// 月末在庫の自動指定（営業日ベース・深夜またぎ考慮）。手動上書き・締め時刻は今は既定
const designation = computed(() => designateMonthEnds(props.snapshots))
const months = computed(() => Object.keys(designation.value).sort((a, b) => b.localeCompare(a)))

// ── どの月を分析するか（月末在庫を自動選択）────────────
const selectedMonth = ref(null)
watch(months, (arr) => {
  if (!selectedMonth.value || !arr.includes(selectedMonth.value)) {
    selectedMonth.value = arr[0] ?? null
  }
}, { immediate: true })

const curDesignation = computed(() => designation.value[selectedMonth.value] ?? null)
const current = computed(() => byDate.value[curDesignation.value?.date] ?? null)
// 1つ前の月（月末在庫）
const prevMonthKey = computed(() => {
  const i = months.value.indexOf(selectedMonth.value)
  return i >= 0 ? (months.value[i + 1] ?? null) : null
})
const prevSnap = computed(() => byDate.value[designation.value[prevMonthKey.value]?.date] ?? null)

function _hasPrices(snap) {
  return !!snap && snap.items.some(it => it.unitPrice != null)
}
const curHasPrices  = computed(() => _hasPrices(current.value))
const prevHasPrices = computed(() => _hasPrices(prevSnap.value))
const canValue = computed(() => curHasPrices.value && prevHasPrices.value)

function _yen(v) {
  if (v == null) return '—'
  return '¥' + Math.round(v).toLocaleString('ja-JP')
}
function _weekday(dateStr) {
  if (!dateStr) return ''
  const d = new Date(dateStr + 'T00:00:00')
  if (isNaN(d.getTime())) return ''
  return WEEKDAYS[d.getDay()]
}
function _fmtDate(dateStr) {
  if (!dateStr) return ''
  const d = new Date(dateStr + 'T00:00:00')
  if (isNaN(d.getTime())) return dateStr
  return `${d.getFullYear()}/${d.getMonth() + 1}/${d.getDate()}`
}
function _monthLabel(mk) {
  const d = designation.value[mk]
  const snap = byDate.value[d?.date]
  const y = mk.slice(0, 4), m = +mk.slice(5)
  const imported = snap?.source === 'import' || !!snap?.importBatchId
  const dt = d ? `（実測 ${_fmtDate(d.date).slice(5)} ${_weekday(d.date)}${imported ? '・取込' : ''}${d.manual ? '・手動' : ''}）` : ''
  const val = snap?.totalValue != null ? ' ' + _yen(snap.totalValue) : ''
  return `${y}年${m}月${dt}${val}`
}
function _fmtDuration(ms) {
  if (typeof ms !== 'number' || ms <= 0) return null
  const min = Math.round(ms / 60000)
  if (min < 1)  return '1分未満'
  if (min < 60) return `${min}分`
  const h = Math.floor(min / 60)
  const m = min % 60
  return m > 0 ? `${h}時間${m}分` : `${h}時間`
}

// ── 選択した棚卸のサマリー ──────────────────────────
const summary = computed(() => {
  const s = current.value
  if (!s) return null
  const entered = s.items.filter(it => it.qty !== null).length
  const totalValue = curHasPrices.value ? s.totalValue : null
  const prevTotal  = prevHasPrices.value ? (prevSnap.value?.totalValue ?? null) : null
  let diffValue = null, diffPct = null
  if (totalValue != null && prevTotal != null && prevTotal > 0) {
    diffValue = totalValue - prevTotal
    diffPct   = Math.round((totalValue / prevTotal - 1) * 100)
  }
  return {
    date:        s.date,
    weekday:     _weekday(s.date),
    hasPrices:   curHasPrices.value,
    totalValue,
    duration:    _fmtDuration(s.activeMs),
    headcount:   s.participants?.length ?? null,
    entered,
    diffValue,
    diffPct,
  }
})

// ── 異常検知 ────────────────────────────────────────
// 月次比較では納品は当然あるので、増加は異常としない（単位変更・桁違いのみ拾う）
const anomalies = computed(() =>
  current.value ? detectAnomalies(current.value, prevSnap.value, { deliveryExpected: true }) : []
)

// ── 在庫金額推移（月末在庫・古い→新しい、最大12ヶ月）──
const trend = computed(() => {
  const asc = [...months.value].reverse()
  const arr = asc
    .map(mk => ({ mk, value: byDate.value[designation.value[mk]?.date]?.totalValue ?? null }))
    .filter(x => x.value != null)
    .slice(-12)
  const max = Math.max(1, ...arr.map(x => x.value))
  return arr.map(x => ({
    date:  x.mk,
    label: `${+x.mk.slice(5)}月`,
    value: x.value,
    pct:   Math.round((x.value / max) * 100),
    sel:   x.mk === selectedMonth.value,
  }))
})

// ── ジャンル別在庫金額（選択した棚卸）────────────────
const genreBreakdown = computed(() => {
  const s = current.value
  if (!s || !curHasPrices.value) return []
  const map = new Map()
  for (const it of s.items) {
    if (it.subtotal == null) continue
    const g = it.category || '未分類'
    map.set(g, (map.get(g) || 0) + it.subtotal)
  }
  const rows = [...map.entries()].map(([genre, value]) => ({ genre, value }))
  rows.sort((a, b) => b.value - a.value)
  const total = rows.reduce((sum, r) => sum + r.value, 0)
  const max = Math.max(1, ...rows.map(r => r.value))
  return rows.map(r => ({
    ...r,
    pctOfTotal: total > 0 ? Math.round((r.value / total) * 100) : 0,
    barPct:     Math.round((r.value / max) * 100),
  }))
})

// ── 前回差アラート ────────────────────────────────
const alertMode = ref('value')      // 'value' | 'qty'
const effectiveMode = computed(() => canValue.value ? alertMode.value : 'qty')
const threshold = ref(200)          // 増加率 %（150〜500）
const floorValue = ref(1000)        // 金額の下限（円）
const floorQty   = ref(3)           // 数量の下限

const diffRows = computed(() => {
  const cur = current.value
  const pv  = prevSnap.value
  const empty = { increases: [], decreases: [], appeared: [], gone: [] }
  if (!cur || !pv) return empty

  const prevMap = new Map()
  for (const it of pv.items) prevMap.set(it.item, it)

  const isValue = effectiveMode.value === 'value'
  const floor = isValue ? floorValue.value : floorQty.value
  const th = threshold.value / 100

  const increases = [], decreases = [], appeared = [], gone = []

  for (const it of cur.items) {
    if (it.qty === null) continue
    const p = prevMap.get(it.item)
    const curVal = isValue ? (it.subtotal ?? 0) : it.qty
    const prevVal = p && p.qty !== null ? (isValue ? (p.subtotal ?? 0) : p.qty) : null

    if (prevVal === null || prevVal === 0) {
      if (curVal >= floor) {
        appeared.push({ item: it.item, curVal, unit: it.unit })
      }
      continue
    }
    const ratio = curVal / prevVal
    const absDiff = Math.abs(curVal - prevVal)
    if (absDiff < floor) continue
    const row = { item: it.item, curVal, prevVal, ratio, unit: it.unit }
    if (ratio >= th) increases.push(row)
    else if (ratio <= 1 / th) decreases.push(row)
  }

  const curMap = new Map()
  for (const it of cur.items) if (it.qty !== null) curMap.set(it.item, it)
  for (const it of pv.items) {
    if (it.qty === null) continue
    if (curMap.has(it.item)) continue
    const prevVal = isValue ? (it.subtotal ?? 0) : it.qty
    if (prevVal >= floor) gone.push({ item: it.item, prevVal, unit: it.unit })
  }

  increases.sort((a, b) => b.ratio - a.ratio)
  decreases.sort((a, b) => a.ratio - b.ratio)
  appeared.sort((a, b) => b.curVal - a.curVal)
  gone.sort((a, b) => b.prevVal - a.prevVal)
  return { increases, decreases, appeared, gone }
})

function _fmtVal(v) {
  return effectiveMode.value === 'value' ? _yen(v) : `${v}`
}
function _fmtUnit(unit) {
  return effectiveMode.value === 'qty' && unit ? unit : ''
}

// ── ABC分析（選択した棚卸・在庫金額）──────────────
const abc = computed(() => {
  const s = current.value
  if (!s || !curHasPrices.value) return null
  const rows = s.items
    .filter(it => it.subtotal != null && it.subtotal > 0)
    .map(it => ({ item: it.item, value: it.subtotal }))
    .sort((a, b) => b.value - a.value)
  const total = rows.reduce((sum, r) => sum + r.value, 0)
  if (total <= 0) return null

  let cum = 0
  const classified = rows.map(r => {
    cum += r.value
    const cumPct = (cum / total) * 100
    let cls = 'C'
    if (cumPct <= 70) cls = 'A'
    else if (cumPct <= 90) cls = 'B'
    return { ...r, cls }
  })

  const summarize = (cls) => {
    const items = classified.filter(r => r.cls === cls)
    const value = items.reduce((sum, r) => sum + r.value, 0)
    return {
      cls,
      count: items.length,
      value,
      pctOfCount: rows.length ? Math.round((items.length / rows.length) * 100) : 0,
      pctOfValue: Math.round((value / total) * 100),
      items: items.slice(0, 10),
    }
  }
  return { total, A: summarize('A'), B: summarize('B'), C: summarize('C') }
})

// ── 画面の切り替え ─────────────────────────────────
// トップは要約と項目カードだけ。全部を1画面に並べると、見たい分析まで長くスクロールすることになる。
// カードを押すとその分析だけの画面へ。戻る（端末の戻るも）でトップへ戻る。
const view = ref('hub')   // 'hub' | 'trend' | 'genre' | 'diff' | 'abc' | 'anomaly'
function openView(v) { view.value = v; window.scrollTo?.(0, 0) }
function back() { if (view.value !== 'hub') view.value = 'hub'; else emit('close') }
// 戻る・Escape: 分析の中の画面なら一覧へ、一覧なら閉じる（それぞれ層。開いた順に戻る・nav.js）
if (!props.embedded) useEscapeKey(() => emit('close'), { key: 'report' })
useLayerWhile(() => view.value !== 'hub', () => { view.value = 'hub' }, { key: () => `rview:${view.value}` })
onUnmounted(registerRestorer('rview', v => { if (v) view.value = v }))

const ANOMALY_TEXT = {
  unit_changed:        a => `単位が変わりました（${a.prevUnit || '—'} → ${a.curUnit || '—'}）`,
  unexpected_increase: a => `思わぬ増加（${a.prev} → ${a.cur}）`,
  extreme_ratio:       a => `桁違いの可能性（${a.prev} → ${a.cur}、×${a.ratio}）`,
}
function anomalyText(a) { return ANOMALY_TEXT[a.type]?.(a) ?? '要確認' }

// 項目カード。使えないものも隠さず、理由を添えて灰色で出す（何を揃えれば見られるか分かるように）
const cards = computed(() => {
  const d = diffRows.value
  const top = genreBreakdown.value[0]
  const last = trend.value[trend.value.length - 1]
  const first = trend.value[0]
  return [
    {
      key: 'trend', icon: 'trend-up', title: '在庫金額の推移',
      ok: trend.value.length >= 2,
      value: trend.value.length >= 2 ? `${trend.value.length}か月` : '',
      sub: trend.value.length >= 2
        ? `${first.label} ${_yen(first.value)} → ${last.label} ${_yen(last.value)}`
        : '金額のある月末在庫が2か月分必要です',
    },
    {
      key: 'genre', icon: 'folders', title: '分類別在庫金額',
      ok: genreBreakdown.value.length > 0,
      value: top ? `${top.genre} ${top.pctOfTotal}%` : '',
      sub: top ? `${genreBreakdown.value.length}分類・最多は${top.genre}` : '単価が未設定です',
    },
    {
      key: 'diff', icon: 'bell', title: '前回差アラート',
      ok: !!prevSnap.value,
      value: prevSnap.value ? `${d.increases.length + d.decreases.length + d.appeared.length + d.gone.length}件` : '',
      sub: prevSnap.value
        ? `急増${d.increases.length}・急減${d.decreases.length}・新規${d.appeared.length}・未入力${d.gone.length}`
        : '前の月の棚卸が必要です',
    },
    {
      key: 'abc', icon: 'letter', title: 'ABC分析',
      ok: !!abc.value,
      value: abc.value ? `A ${abc.value.A.count}品目` : '',
      sub: abc.value ? `A品目で在庫金額の${abc.value.A.pctOfValue}%` : '単価が未設定です',
    },
    ...(orphans.value.length ? [{
      key: 'orphan', icon: 'puzzle', title: 'カレンダーに無い棚卸', warn: true, ok: true,
      value: `${orphans.value.length}件`,
      sub: '記録だけ残っています。確認して削除できます',
    }] : []),
    ...(anomalies.value.length ? [{
      key: 'anomaly', icon: 'alert', title: '要確認', warn: true, ok: true,
      value: `${anomalies.value.length}件`,
      sub: '単位変更・桁違いの可能性',
    }] : []),
  ]
})
const VIEW_TITLE = { orphan: 'カレンダーに無い棚卸', trend: '在庫金額の推移', genre: '分類別在庫金額', diff: '前回差アラート', abc: 'ABC分析', anomaly: '要確認' }
</script>

<template>
  <div :class="embedded ? 'dash-embedded' : 'dash-overlay pt-page'">
    <div v-if="!embedded || view !== 'hub'" class="dash-header">
      <button class="dash-back" @click="back">‹ 戻る</button>
      <div class="dash-title"><LineIcon v-if="view === 'hub'" name="chart" /> {{ view === 'hub' ? 'レポート' : VIEW_TITLE[view] }}</div>
      <div class="dash-header-spacer"></div>
    </div>

    <div class="dash-body">
      <div v-if="!hasData" class="dash-empty">
        <div class="dash-empty-icon"><LineIcon name="chart" /></div>
        <div class="dash-empty-title">分析できるデータがありません</div>
        <div class="dash-empty-desc">棚卸を完了すると在庫金額・差異が表示されます</div>
      </div>

      <template v-else>
        <!-- 詳細画面では、どの月を見ているかだけを1行で出す -->
        <div v-if="view !== 'hub'" class="dash-context">
          {{ selectedMonth?.slice(0, 4) }}年{{ +(selectedMonth?.slice(5) || 0) }}月の月末在庫（{{ _fmtDate(summary.date) }}）
        </div>

        <template v-if="view === 'hub'">
        <!-- 分析する月（月末在庫を自動選択）-->
        <div class="dash-picker">
          <label class="dash-picker-label">分析する月（月末在庫を自動選択）</label>
          <select v-model="selectedMonth" class="dash-picker-select">
            <option v-for="mk in months" :key="mk" :value="mk">{{ _monthLabel(mk) }}</option>
          </select>
        </div>

        <!-- 金額データなしの黄色い注意は出さない（User 2026-10-01。下のカードに「金額データなし」が出る） -->

        <!-- サマリー -->
        <div class="dash-section">
          <div class="dash-summary-head">
            <span class="dash-summary-date">{{ _fmtDate(summary.date) }}</span>
            <span class="dash-weekday" :class="{ sat: summary.weekday === '土', sun: summary.weekday === '日' }">
              {{ summary.weekday }}曜日
            </span>
          </div>
          <div class="dash-designate">
            {{ selectedMonth?.slice(0, 4) }}年{{ +(selectedMonth?.slice(5) || 0) }}月の月末在庫 ＝
            {{ _fmtDate(summary.date) }}（{{ summary.weekday }}）を自動選択{{ curDesignation?.manual ? '（手動指定）' : '' }}
          </div>
          <template v-if="summary.hasPrices">
            <div class="dash-total">{{ _yen(summary.totalValue) }}</div>
            <div class="dash-total-label">在庫金額</div>
            <div
              v-if="summary.diffValue != null"
              class="dash-diff"
              :class="summary.diffValue >= 0 ? 'up' : 'down'"
            >
              前回比 {{ summary.diffValue >= 0 ? '+' : '−' }}{{ _yen(Math.abs(summary.diffValue)).slice(1) }}
              （{{ summary.diffPct >= 0 ? '+' : '' }}{{ summary.diffPct }}%）
            </div>
          </template>
          <template v-else>
            <div class="dash-total dash-total-muted">金額データなし</div>
            <div class="dash-total-label">単価が未設定です</div>
            <!-- 何をすれば数字が出るのかを、その場で（User 2026-11-13） -->
            <button type="button" class="dash-fix" @click="emit('fix-prices')">単価を入れる ›</button>
          </template>
          <div class="dash-meta">
            <div class="dash-meta-item" v-if="summary.duration">
              <span class="dash-meta-icon"><LineIcon name="timer" /></span>{{ summary.duration }}
            </div>
            <div class="dash-meta-item" v-if="summary.headcount">
              <span class="dash-meta-icon"><LineIcon name="users" /></span>{{ summary.headcount }}人
            </div>
            <div class="dash-meta-item">
              <span class="dash-meta-icon"><LineIcon name="box" /></span>{{ summary.entered }}品目
            </div>
          </div>
          <!-- この棚卸の詳細（品目一覧・参加者・変更履歴・レポート）へ -->
          <button v-if="current?.sessionId" type="button" class="dash-open" @click="emit('view-snapshot', current)">この棚卸の詳細を見る ›</button>
        </div>

        <!-- 分析の項目。押すとその分析だけの画面へ -->
        <div class="dash-cards">
          <button
            v-for="c in cards" :key="c.key" type="button"
            :class="['dash-card', { off: !c.ok, warn: c.warn }]" :disabled="!c.ok"
            @click="openView(c.key)"
          >
            <span class="dash-card-head"><span class="dash-card-icon"><LineIcon :name="c.icon" /></span>{{ c.title }}</span>
            <span v-if="c.value" class="dash-card-value">{{ c.value }}</span>
            <span class="dash-card-sub">{{ c.sub }}</span>
          </button>
        </div>
        </template>

        <!-- カレンダーに無い棚卸（sessions に行が無く、記録だけ残っているもの）-->
        <div class="dash-section" v-if="view === 'orphan'">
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
        <div class="dash-section" v-if="view === 'anomaly'">
          <div class="dash-abc-desc">前回の棚卸と比べて、単位が変わった・桁が違う可能性がある品目です。入力ミスでないか確かめてください。</div>
          <div v-for="a in anomalies" :key="a.item + a.type" class="dash-alert-row">
            <span class="dash-alert-item">{{ a.item }}</span>
            <span class="dash-alert-change gone">{{ anomalyText(a) }}</span>
          </div>
        </div>

        <!-- 在庫金額推移 -->
        <div class="dash-section" v-if="view === 'trend' && trend.length >= 2">
          <div class="dash-trend">
            <div v-for="t in trend" :key="t.date" class="dash-trend-col">
              <div class="dash-trend-bar-wrap">
                <div class="dash-trend-bar" :class="{ sel: t.sel }" :style="{ height: Math.max(4, t.pct) + '%' }"></div>
              </div>
              <div class="dash-trend-label" :class="{ sel: t.sel }">{{ t.label }}</div>
            </div>
          </div>
          <div class="dash-trend-note">直近{{ trend.length }}回・選択中はハイライト</div>
        </div>

        <!-- ジャンル別在庫金額 -->
        <div class="dash-section" v-if="view === 'genre' && genreBreakdown.length">
          <div v-for="g in genreBreakdown" :key="g.genre" class="dash-genre-row">
            <div class="dash-genre-head">
              <span class="dash-genre-name">{{ g.genre }}</span>
              <span class="dash-genre-val">{{ _yen(g.value) }} <span class="dash-genre-pct">{{ g.pctOfTotal }}%</span></span>
            </div>
            <div class="dash-genre-bar-wrap">
              <div class="dash-genre-bar" :style="{ width: g.barPct + '%' }"></div>
            </div>
          </div>
        </div>

        <!-- 前回差アラート -->
        <div class="dash-section" v-if="view === 'diff' && prevSnap">
          <div class="dash-controls">
            <div class="dash-toggle">
              <button :class="{ on: effectiveMode === 'value' }" :disabled="!canValue" @click="alertMode = 'value'">金額</button>
              <button :class="{ on: effectiveMode === 'qty' }" @click="alertMode = 'qty'">数量</button>
            </div>
            <span v-if="!canValue" class="dash-toggle-note">金額データがないため数量で比較</span>
          </div>
          <div class="dash-slider-row">
            <label class="dash-slider-label">増加率しきい値<span class="dash-slider-val">{{ threshold }}%以上</span></label>
            <input type="range" min="150" max="500" step="10" v-model.number="threshold" class="dash-slider" />
          </div>
          <div class="dash-slider-row">
            <label class="dash-slider-label">
              最小差
              <span class="dash-slider-val" v-if="effectiveMode === 'value'">{{ _yen(floorValue) }}以上</span>
              <span class="dash-slider-val" v-else>{{ floorQty }}以上</span>
            </label>
            <input v-if="effectiveMode === 'value'" type="range" min="0" max="10000" step="500" v-model.number="floorValue" class="dash-slider" />
            <input v-else type="range" min="0" max="30" step="1" v-model.number="floorQty" class="dash-slider" />
          </div>
          <div class="dash-slider-hint">小さな増減を隠して、本当に増えた／減った品目だけを表示します</div>

          <div class="dash-alert-group" v-if="diffRows.increases.length">
            <div class="dash-alert-head up"><LineIcon name="trend-up" /> 急増 {{ diffRows.increases.length }}件</div>
            <div v-for="r in diffRows.increases" :key="'inc' + r.item" class="dash-alert-row">
              <span class="dash-alert-item">{{ r.item }}</span>
              <span class="dash-alert-change up">
                {{ _fmtVal(r.prevVal) }} → {{ _fmtVal(r.curVal) }}{{ _fmtUnit(r.unit) }}
                <span class="dash-alert-ratio">×{{ r.ratio.toFixed(1) }}</span>
              </span>
            </div>
          </div>

          <div class="dash-alert-group" v-if="diffRows.decreases.length">
            <div class="dash-alert-head down"><LineIcon name="trend-down" /> 急減 {{ diffRows.decreases.length }}件</div>
            <div v-for="r in diffRows.decreases" :key="'dec' + r.item" class="dash-alert-row">
              <span class="dash-alert-item">{{ r.item }}</span>
              <span class="dash-alert-change down">
                {{ _fmtVal(r.prevVal) }} → {{ _fmtVal(r.curVal) }}{{ _fmtUnit(r.unit) }}
                <span class="dash-alert-ratio">×{{ r.ratio.toFixed(1) }}</span>
              </span>
            </div>
          </div>

          <div class="dash-alert-group" v-if="diffRows.appeared.length">
            <div class="dash-alert-head new"><LineIcon name="new" /> 新規・復活 {{ diffRows.appeared.length }}件</div>
            <div v-for="r in diffRows.appeared" :key="'app' + r.item" class="dash-alert-row">
              <span class="dash-alert-item">{{ r.item }}</span>
              <span class="dash-alert-change new">前回0 → {{ _fmtVal(r.curVal) }}{{ _fmtUnit(r.unit) }}</span>
            </div>
          </div>

          <div class="dash-alert-group" v-if="diffRows.gone.length">
            <div class="dash-alert-head gone"><LineIcon name="alert" /> 今回未入力 {{ diffRows.gone.length }}件</div>
            <div v-for="r in diffRows.gone" :key="'gone' + r.item" class="dash-alert-row">
              <span class="dash-alert-item">{{ r.item }}</span>
              <span class="dash-alert-change gone">前回 {{ _fmtVal(r.prevVal) }}{{ _fmtUnit(r.unit) }} → 未入力</span>
            </div>
          </div>

          <div
            class="dash-alert-empty"
            v-if="!diffRows.increases.length && !diffRows.decreases.length && !diffRows.appeared.length && !diffRows.gone.length"
          >
            しきい値を超える差はありません
          </div>
        </div>
        <div class="dash-section dash-note" v-else-if="view === 'diff'">
          この棚卸より前のデータがないため、差異アラートは表示できません
        </div>

        <!-- ABC分析 -->
        <div class="dash-section" v-if="view === 'abc' && abc">
          <div class="dash-abc-desc">
            在庫金額の大きい順に A（上位70%）／B（〜90%）／C（残り）に分類。
            <b>A品目は少数でも金額の大半を占める重点管理対象</b>です。
          </div>
          <div class="dash-abc-bars">
            <div class="dash-abc-bar a" :style="{ flex: abc.A.pctOfValue || 0.5 }" v-if="abc.A.count">A {{ abc.A.pctOfValue }}%</div>
            <div class="dash-abc-bar b" :style="{ flex: abc.B.pctOfValue || 0.5 }" v-if="abc.B.count">B {{ abc.B.pctOfValue }}%</div>
            <div class="dash-abc-bar c" :style="{ flex: abc.C.pctOfValue || 0.5 }" v-if="abc.C.count">C {{ abc.C.pctOfValue }}%</div>
          </div>
          <div class="dash-abc-legend">
            <div class="dash-abc-leg"><span class="dot a"></span>A: {{ abc.A.count }}品目（{{ abc.A.pctOfCount }}%）→ {{ _yen(abc.A.value) }}</div>
            <div class="dash-abc-leg"><span class="dot b"></span>B: {{ abc.B.count }}品目（{{ abc.B.pctOfCount }}%）→ {{ _yen(abc.B.value) }}</div>
            <div class="dash-abc-leg"><span class="dot c"></span>C: {{ abc.C.count }}品目（{{ abc.C.pctOfCount }}%）→ {{ _yen(abc.C.value) }}</div>
          </div>
          <div class="dash-abc-list" v-if="abc.A.items.length">
            <div class="dash-abc-list-title">A品目（重点管理・上位{{ abc.A.items.length }}件）</div>
            <div v-for="r in abc.A.items" :key="'abc' + r.item" class="dash-abc-item">
              <span class="dash-abc-rank a">A</span>
              <span class="dash-abc-name">{{ r.item }}</span>
              <span class="dash-abc-val">{{ _yen(r.value) }}</span>
            </div>
          </div>
        </div>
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
.dash-fix { justify-self: start; margin-top: 8px; min-height: 40px; padding: 0 14px; border-radius: 12px; border: 1px solid var(--border, #d6e6ea); background: var(--surface, #fff); color: var(--primary, #0e7490); font-size: 14px; font-weight: 800; cursor: pointer; }
.dash-open {
  display: block; width: 100%; margin-top: 12px; padding: 10px; border-radius: 10px;
  border: 1.5px solid #a5f3fc; background: #ecfeff; color: #155e75; font-weight: 800; font-size: 13.5px; cursor: pointer;
}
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
.dash-picker-label { display: block; font-size: 12px; color: #6b7280; margin-bottom: 4px; }
.dash-picker-select {
  width: 100%; padding: 10px 12px; font-size: 14px; border: 1px solid #d1d5db;
  border-radius: 10px; background: #fff; color: #111827; appearance: none;
}

.dash-warn {
  display: flex; gap: 10px; background: #fffbeb; border: 1px solid #fde68a;
  border-radius: 12px; padding: 12px 14px; margin-bottom: 14px;
}
.dash-warn-icon { font-size: 18px; flex-shrink: 0; }
.dash-warn-title { font-size: 13px; font-weight: 700; color: #92400e; }
.dash-warn-desc { font-size: 12px; color: #b45309; margin-top: 2px; line-height: 1.5; }

.dash-section {
  background: #fff;
  border-radius: 14px;
  padding: 16px;
  margin-bottom: 14px;
  box-shadow: 0 1px 2px rgba(0,0,0,0.04);
}
.dash-section-title { font-weight: 700; font-size: 14px; margin-bottom: 12px; color: #374151; }

.dash-summary-head { display: flex; align-items: center; gap: 8px; margin-bottom: 4px; flex-wrap: wrap; }
.dash-summary-date { font-size: 13px; color: #6b7280; }
.dash-designate { font-size: 11px; color: #9ca3af; margin-bottom: 8px; line-height: 1.5; }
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
.dash-card.off .dash-card-head { color: #9ca3af; }
.dash-card.off .dash-card-sub { color: #9ca3af; }
.dash-weekday {
  font-size: 12px; font-weight: 700; padding: 1px 8px; border-radius: 10px;
  background: #ecfeff; color: #4338ca;
}
.dash-weekday.sat { background: var(--primary-weak); color: var(--primary); }
.dash-weekday.sun { background: #fef2f2; color: #dc2626; }
.dash-total { font-size: 30px; font-weight: 800; color: #111827; letter-spacing: -0.5px; }
.dash-total-muted { font-size: 20px; color: #9ca3af; }
.dash-total-label { font-size: 12px; color: #9ca3af; margin-top: 2px; }
.dash-diff { font-size: 13px; font-weight: 700; margin-top: 8px; }
.dash-diff.up { color: #dc2626; }
.dash-diff.down { color: var(--primary); }
.dash-meta { display: flex; gap: 16px; margin-top: 12px; padding-top: 12px; border-top: 1px solid #f3f4f6; }
.dash-meta-item { font-size: 13px; color: #4b5563; }
.dash-meta-icon { margin-right: 4px; }

.dash-trend { display: flex; align-items: flex-end; gap: 6px; height: 120px; }
.dash-trend-col { flex: 1; display: flex; flex-direction: column; align-items: center; height: 100%; }
.dash-trend-bar-wrap { flex: 1; width: 100%; display: flex; align-items: flex-end; }
.dash-trend-bar { width: 100%; background: linear-gradient(180deg, var(--primary-mid), var(--primary-border)); border-radius: 4px 4px 0 0; min-height: 4px; }
.dash-trend-bar.sel { background: linear-gradient(180deg, #22d3ee, var(--primary)); }
.dash-trend-label { font-size: 10px; color: #9ca3af; margin-top: 4px; }
.dash-trend-label.sel { color: var(--primary); font-weight: 700; }
.dash-trend-note { text-align: right; font-size: 11px; color: #9ca3af; margin-top: 6px; }

.dash-genre-row { margin-bottom: 10px; }
.dash-genre-head { display: flex; justify-content: space-between; align-items: baseline; margin-bottom: 3px; }
.dash-genre-name { font-size: 13px; color: #374151; }
.dash-genre-val { font-size: 13px; font-weight: 700; color: #111827; }
.dash-genre-pct { font-size: 11px; color: #9ca3af; font-weight: 400; }
.dash-genre-bar-wrap { height: 8px; background: #f3f4f6; border-radius: 4px; overflow: hidden; }
.dash-genre-bar { height: 100%; background: linear-gradient(90deg, #34d399, #059669); border-radius: 4px; }

.dash-controls { margin-bottom: 12px; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.dash-toggle { display: inline-flex; background: #f3f4f6; border-radius: 8px; padding: 2px; }
.dash-toggle button { border: none; background: none; padding: 6px 18px; font-size: 13px; border-radius: 6px; cursor: pointer; color: #6b7280; }
.dash-toggle button.on { background: #fff; color: #111827; font-weight: 700; box-shadow: 0 1px 2px rgba(0,0,0,0.08); }
.dash-toggle button:disabled { opacity: 0.4; cursor: not-allowed; }
.dash-toggle-note { font-size: 11px; color: #9ca3af; }
.dash-slider-row { margin-bottom: 10px; }
.dash-slider-label { display: flex; justify-content: space-between; font-size: 12px; color: #6b7280; margin-bottom: 4px; }
.dash-slider-val { font-weight: 700; color: #374151; }
.dash-slider { width: 100%; accent-color: var(--primary); }
.dash-slider-hint { font-size: 11px; color: #9ca3af; margin: 4px 0 12px; }

.dash-alert-group { margin-top: 12px; }
.dash-alert-head { font-size: 13px; font-weight: 700; margin-bottom: 6px; }
.dash-alert-head.up { color: #dc2626; }
.dash-alert-head.down { color: var(--primary); }
.dash-alert-head.new { color: #059669; }
.dash-alert-head.gone { color: #d97706; }
.dash-alert-row { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; padding: 6px 0; border-bottom: 1px solid #f6f7f9; }
.dash-alert-item { font-size: 13px; color: #374151; flex-shrink: 1; word-break: break-all; }
.dash-alert-change { font-size: 12px; white-space: nowrap; text-align: right; color: #6b7280; }
.dash-alert-change.up { color: #b91c1c; }
.dash-alert-change.down { color: var(--primary-deep); }
.dash-alert-change.new { color: #047857; }
.dash-alert-change.gone { color: #b45309; }
.dash-alert-ratio { font-weight: 700; margin-left: 4px; }
.dash-alert-empty { font-size: 13px; color: #9ca3af; text-align: center; padding: 16px 0; }

.dash-note { font-size: 13px; color: #6b7280; text-align: center; }

.dash-abc-desc { font-size: 12px; color: #6b7280; line-height: 1.6; margin-bottom: 12px; }
.dash-abc-bars { display: flex; height: 28px; border-radius: 8px; overflow: hidden; margin-bottom: 12px; }
.dash-abc-bar { display: flex; align-items: center; justify-content: center; color: #fff; font-size: 12px; font-weight: 700; min-width: 0; }
.dash-abc-bar.a { background: #dc2626; }
.dash-abc-bar.b { background: #f59e0b; }
.dash-abc-bar.c { background: #9ca3af; }
.dash-abc-legend { display: flex; flex-direction: column; gap: 4px; margin-bottom: 12px; }
.dash-abc-leg { font-size: 12px; color: #4b5563; display: flex; align-items: center; }
.dash-abc-leg .dot { width: 10px; height: 10px; border-radius: 3px; margin-right: 6px; }
.dash-abc-leg .dot.a { background: #dc2626; }
.dash-abc-leg .dot.b { background: #f59e0b; }
.dash-abc-leg .dot.c { background: #9ca3af; }
.dash-abc-list-title { font-size: 12px; font-weight: 700; color: #6b7280; margin: 8px 0 6px; }
.dash-abc-item { display: flex; align-items: center; gap: 8px; padding: 5px 0; border-bottom: 1px solid #f6f7f9; }
.dash-abc-rank { font-size: 11px; font-weight: 800; color: #fff; border-radius: 4px; padding: 1px 6px; }
.dash-abc-rank.a { background: #dc2626; }
.dash-abc-name { flex: 1; font-size: 13px; color: #374151; word-break: break-all; }
.dash-abc-val { font-size: 13px; font-weight: 700; color: #111827; }

</style>
