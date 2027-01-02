<script setup lang="ts">
/**
 * カレンダーの1日（UX-001）。上は業務の画面と同じ見出し、中は「終日」と「時刻」の2つの一覧。今日は「いま」の線。
 * 行は DayRow。前の日・次の日・戻る・追加は、月と同じ場所の帯（JournalPage）に置く
 * 棚卸は区間（キャンバス⑤）: 行の横に帯（中断は斜線）、開始・中断・再開・終了の小さな行。中断が4回を超えたら1行にたたむ。
 * かぶった業務には「棚卸の最中／棚卸の中断中」
 * 見せるだけの部品。行の組み立ては services/dayTimeline.js、押したあとは親（JournalPage）
 */
import { useLayerWhile } from '../composables/useEscapeKey.js'
import LineIcon from './LineIcon.vue'
import WorkHead from './WorkHead.vue'
import DayRow from './DayRow.vue'
import { computed, ref, onMounted, onUnmounted } from 'vue'
import { fmtDuration } from '../services/journalRecords.js'
import { useVerticalSwipe } from '../composables/useSwipe.js'
import type { LoadState } from '../composables/useHomeLoad.js'
import type { TlRow, buildDayTimeline } from '../services/dayTimeline.js'

/** たたんだ棚卸の区間の「進み方」の1行（中身の行の代わりに出す） */
type FoldRow = { key: string, time: string, fold: string, open: boolean, band: string, title: string }
  & { [K in Exclude<keyof TlRow, 'key' | 'time' | 'band' | 'title'>]?: undefined }
type Row = (TlRow & { fold?: undefined, open?: undefined }) | FoldRow

const props = withDefaults(defineProps<{
  date: string
  today: string
  timeline: ReturnType<typeof buildDayTimeline>
  extra?: readonly { key: string, label: string, title: string, done: boolean }[]   // 自分のみ・全員完了（見るだけ）
  quick?: (x: TlRow) => boolean   // 丸を押したその場で済み・取り消しにできる行か（決まりは親）
  load?: LoadState   // 読み込み中・取得できないときは「無い」と言い切らない
  active?: boolean   // 日を見ているか（月と横につながっていて、隠れていても置いてある）
}>(), { extra: () => [], quick: () => true, load: 'ok', active: true })
const emit = defineEmits<{ close: [], step: [n: number], open: [x: TlRow], check: [x: TlRow] }>()
const WEEK = ['日', '月', '火', '水', '木', '金', '土']
const d = computed(() => new Date(props.date + 'T00:00:00'))
const isToday = computed(() => props.date === props.today)
const future = computed(() => props.date > props.today)
const tl = computed(() => props.timeline)
const empty = computed(() => !props.extra.length && !tl.value.allDay.length && !tl.value.timed.length)
const sub = computed(() => {
  if (isToday.value) return '今日'
  if (future.value || props.load !== 'ok') return ''
  if (!tl.value.count) return empty.value ? '記録なし' : ''
  return tl.value.done === tl.value.count ? '全部済み' : tl.value.done ? '一部やり残し' : 'やり残しあり'
})
const count = computed(() => [sub.value, tl.value.count ? `済み ${tl.value.done}/${tl.value.count}` : ''].filter(Boolean).join(' ・ '))
const nowHm = ref('')
let timer: ReturnType<typeof setInterval> | undefined
const _tick = () => { const n = new Date(); nowHm.value = `${String(n.getHours()).padStart(2, '0')}:${String(n.getMinutes()).padStart(2, '0')}` }
onMounted(() => { _tick(); timer = setInterval(_tick, 60000) })
onUnmounted(() => clearInterval(timer))
// 「いま」の線は、いまの時刻を過ぎた最後の行の下
// 棚卸の区間には、時間の長さに関係なく「進み方」の1行を開始の下に出す（短い棚卸でも見られるように・User決定 2026-11-02）。
// 中身は中断・再開と、人ごとの入力。中断が多い（4回を超える）か2人以上で数えた棚卸は、はじめは閉じておく
const FOLD_OVER = 4
const toggled = ref(new Set<string>())   // はじめの開き方から押して変えた区間
function toggleSpan(k: string) { const n = new Set(toggled.value); n.has(k) ? n.delete(k) : n.add(k); toggled.value = n }
type Timed = typeof tl.value.timed[number]
const _hasMore = (e: Timed | null | undefined) => !!e && ((e.pauseCount || 0) > 0 || (e.crewCount || 0) > 0)
const _isDetail = (ev: unknown) => ev === 'pause' || ev === 'resume' || ev === 'join'
/** たたんだ行の見出し（人数・中断の回数と時間） */
function _foldTitle(e: Timed): string {
  const n = e.pauseCount || 0
  return ['進み方', (e.crewCount ?? 0) > 1 ? `${e.crewCount}人` : '', n ? `中断 ${n}回（${fmtDuration(e.pauseMs ?? 0)}）` : '中断なし'].filter(Boolean).join(' ・ ')
}
const rows = computed(() => {
  const ends = new Map(tl.value.timed.filter(x => x.ev === 'end').map(x => [x.span, x]))
  const opened = (k: string) => {
    const e = ends.get(k)
    const startOpen = (e?.pauseCount || 0) <= FOLD_OVER && (e?.crewCount || 0) < 2
    return startOpen !== toggled.value.has(k)
  }
  const out: Row[] = []
  for (const x of tl.value.timed) {
    const e = x.span ? ends.get(x.span) : null
    const hasMore = _hasMore(e)
    if (hasMore && x.span && !opened(x.span) && _isDetail(x.ev)) continue
    out.push(x)
    if (x.ev === 'start' && e && x.span && hasMore) {
      out.push({ key: `${x.span}-fold`, time: x.time, fold: x.span, open: opened(x.span), band: 'solid', title: _foldTitle(e) })
    }
  }
  return out
})
const nowAfter = computed(() => (isToday.value ? rows.value.reduce((n, x, i) => (x.time <= nowHm.value ? i : n), -1) : -2))
// 戻るでカレンダーへ。隠れているとき（カレンダーを見ているとき）は何もしない
// その日の画面は1つの層（戻る＝カレンダーへ・再読み込みでその日を開き直す・D-070）
useLayerWhile(() => props.active, () => emit('close'), { key: () => `day:${props.date}` })
// 前後の日も上下に払って送る（カレンダーの月と同じ・D-066）。中がスクロールする日は、端まで来てから払ったときだけ
const bodyEl = ref<HTMLElement | null>(null)
let _atTop = true, _atBottom = true
const _vs = useVerticalSwipe({ onUp: () => { if (_atBottom) emit('step', 1) }, onDown: () => { if (_atTop) emit('step', -1) }, threshold: 60 })
const daySwipe = {
  onTouchStart(e: TouchEvent) {
    const b = bodyEl.value
    _atTop = !b || b.scrollTop <= 1
    _atBottom = !b || b.scrollTop + b.clientHeight >= b.scrollHeight - 2
    _vs.onTouchStart(e)
  },
  onTouchMove: _vs.onTouchMove, onTouchEnd: _vs.onTouchEnd, onTouchCancel: _vs.onTouchCancel,
}
</script>

<template>
  <section class="dt" :aria-label="`${d.getMonth() + 1}月${d.getDate()}日の中身`" @touchstart.passive="daySwipe.onTouchStart" @touchmove.passive="daySwipe.onTouchMove" @touchend.passive="daySwipe.onTouchEnd" @touchcancel.passive="daySwipe.onTouchCancel">
    <div class="dt-h"><WorkHead icon="calendar" kind="カレンダー" :title="`${d.getMonth() + 1}月${d.getDate()}日（${WEEK[d.getDay()]}）`" :count="count" /></div>
    <div ref="bodyEl" class="dt-body">
      <slot name="notice" />
      <section v-if="tl.allDay.length || extra.length" class="dt-all" aria-label="終日">
        <h3>終日</h3>
        <div v-for="x in tl.allDay" :key="x.key" :class="['dt-it', 'dt-ad', x.state, x.ref.type]"><DayRow :x="x" :tap="quick(x)" @open="emit('open', x)" @check="emit('check', x)" /></div>
        <div v-for="x in extra" :key="x.key" class="dt-it"><p :class="{ done: x.done }"><b>{{ x.title }}</b><small>{{ x.label }}{{ x.done ? ' ・ 済み' : '' }}</small></p></div>
      </section>
      <section v-if="rows.length" aria-label="時刻">
        <h3>時刻</h3>
        <!-- 今がどの行よりも前なら、線は最初の行の上に -->
        <div v-if="isToday && nowAfter === -1" class="dt-now first"><span>{{ nowHm.replace(/^0/, '') }}</span><em></em></div>
        <template v-for="(x, i) in rows" :key="x.key">
          <div :class="['dt-it', 'dt-row', { ev: x.ev || x.fold }]">
            <span class="dt-tm">{{ i > 0 && rows[i - 1]?.time === x.time ? '' : x.time.replace(/^0/, '') }}</span>
            <span :class="['dt-band', x.band]" aria-hidden="true"></span>
            <button v-if="x.fold !== undefined" type="button" class="dt-fold" :aria-expanded="x.open" @click="toggleSpan(x.fold)">{{ x.title }} <LineIcon :name="x.open ? 'up' : 'down'" /></button>
            <button v-else-if="x.ev" type="button" :class="['dt-ev', x.ev]" @click="emit('open', x)"><b>{{ x.title }}</b><small v-if="x.sub">{{ x.sub }}</small></button>
            <DayRow v-else :x="x" :tap="quick(x)" @open="emit('open', x)" @check="emit('check', x)" />
          </div>
          <div v-if="i === nowAfter" class="dt-now"><span>{{ nowHm.replace(/^0/, '') }}</span><em></em></div>
        </template>
      </section>
      <p v-if="empty && load !== 'failed'" class="dt-empty">{{ load === 'loading' ? '読み込み中…' : future ? 'この日の業務はまだありません' : 'この日の業務と記録はありません' }}</p>
    </div>
  </section>
</template>

<style scoped>
.dt { position: absolute; inset: 0; display: flex; flex-direction: column; background: var(--bg); overflow: hidden; }
.dt-h { flex: none; padding: calc(12px + env(safe-area-inset-top, 0px)) 18px 0; }
.dt-body { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior: contain; padding: 0 18px 24px; }
h3 { display: flex; align-items: flex-end; min-height: 36px; margin: 8px 0 0; padding-bottom: 5px; border-bottom: 1px solid #9db3bb; font-size: 15px; font-weight: 800; }
.dt-it { display: flex; align-items: center; gap: 6px; border-bottom: 1px solid #cfdde2; }
.dt-it p { display: grid; align-content: center; min-height: 52px; margin: 0; padding: 5px 0; box-sizing: border-box; overflow-wrap: anywhere; }
.dt-it p b { font-size: 15px; } .dt-it p small { font-size: 13px; color: #3f5a62; } .dt-it p.done b { color: #526570; text-decoration: line-through; }
.dt-tm { flex: none; width: 42px; font-size: 14px; font-weight: 700; font-variant-numeric: tabular-nums; }
/* 棚卸をしていた間の帯（中断は斜線） */
.dt-band { flex: none; align-self: stretch; width: 6px; margin-bottom: -1px; }
.dt-band.solid { background: #24458c; }
.dt-band.hatch { background: repeating-linear-gradient(135deg, #9db1d8 0 3px, #fff 3px 6px); }
.dt-band.start { background: linear-gradient(transparent 0 50%, #24458c 50%); } .dt-band.end { background: linear-gradient(#24458c 0 50%, transparent 50%); }
.dt-ev, .dt-fold { flex: 1; min-width: 0; min-height: 44px; padding: 4px 0; border: 0; background: none; color: var(--text); font: inherit; text-align: left; cursor: pointer; }
.dt-ev { display: grid; align-content: center; } .dt-ev b { font-size: 14px; } .dt-ev small { font-size: 13px; color: #3f5a62; }
.dt-fold { font-size: 14px; font-weight: 700; color: var(--icon); }
.dt-now { display: flex; align-items: center; gap: 6px; height: 0; position: relative; z-index: 1; }
.dt-now span { width: 42px; padding: 0 2px; border-radius: 6px; background: #c2256b; color: #fff; font-size: 12px; font-weight: 800; text-align: center; box-sizing: border-box; }
.dt-now em { flex: 1; height: 2px; background: #c2256b; }
.dt-now.first { margin-top: 10px; }
.dt-empty { margin: 0; padding: 20px 0; font-size: 14px; color: #3f5a62; }
</style>
