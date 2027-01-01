<script setup lang="ts">
/**
 * 押した日のマスが広がって、その日の中身をタイムラインで見せる（User決定 2026-10-26・モック キャンバス「日誌カレンダー」①）。
 * 上: 日付・曜日・ひとこと・済みのリング・前後の日。時刻のないものは「終日」、ほかは縦の線に時刻の順。今日は「いま」の線
 * 丸を押すと済む。その場で済みにできない行は、完了しそうに見えないよう丸の代わりに →（押すと中身・User 2026-12-25）。行を押すと中身（✓の画面・直す・進行中・棚卸の詳細）。右下の＋でこの日に追加
 * 棚卸は区間（キャンバス⑤）: 縦の線の横に帯（中断は斜線）、開始・中断・再開・終了の小さな行。中断が4回を超えたら1行にたたむ。
 * かぶった業務には「棚卸の最中／棚卸の中断中」の札
 * 見せるだけの部品。行の組み立ては services/dayTimeline.js、押したあとは親（JournalPage）
 */
import { useLayerWhile } from '../composables/useEscapeKey.js'
import LineIcon from './LineIcon.vue'
import { computed, ref, onMounted, onUnmounted } from 'vue'
import { fmtDuration } from '../services/journalRecords.js'
import { useVerticalSwipe } from '../composables/useSwipe.js'
import type { TlRow, buildDayTimeline } from '../services/dayTimeline.js'

/** たたんだ棚卸の区間の「進み方」の1行（中身の行の代わりに出す） */
type FoldRow = { key: string, time: string, fold: string, open: boolean, band: string, title: string }
  & { [K in Exclude<keyof TlRow, 'key' | 'time' | 'band' | 'title'>]?: undefined }
type Row = (TlRow & { fold?: undefined, open?: undefined }) | FoldRow

const props = withDefaults(defineProps<{
  date: string
  today: string
  origin?: object | null   // 以前は広がり始めるマス（拡大はやめた・2026-11-05）。親が渡すので受けるだけ
  timeline: ReturnType<typeof buildDayTimeline>
  hasExtra?: boolean
  canAdd?: boolean
  closed?: boolean
  quick?: (x: TlRow) => boolean   // 丸を押したその場で済み・取り消しにできる行か（決まりは親）
  active?: boolean   // 一覧が見えているか（カレンダーと横につながっていて、隠れていても置いてある）
}>(), { origin: null, canAdd: false, closed: false, quick: () => true, active: true })
const emit = defineEmits<{
  close: [], step: [n: number], add: [], open: [x: TlRow], check: [x: TlRow],
  'add-at': [p: { row: string, start: string }], move: [t: unknown, p: { start: string, end: string | null, row: string }], place: [x: TlRow, p: { row: string, start: string }]
}>()
// 見せ方は一覧だけ（予定ボードはやめた・User 2026-11-30）
const WEEK = ['日', '月', '火', '水', '木', '金', '土']
const d = computed(() => new Date(props.date + 'T00:00:00'))
const isToday = computed(() => props.date === props.today)
const future = computed(() => props.date > props.today)
const tl = computed(() => props.timeline)
const empty = computed(() => !props.hasExtra && !tl.value.allDay.length && !tl.value.timed.length)
const sub = computed(() => {
  if (isToday.value) return '今日'
  if (future.value) return '予定'
  if (!tl.value.count) return empty.value ? '記録なし' : ''
  return tl.value.done === tl.value.count ? '全部済み' : tl.value.done ? '一部やり残し' : 'やり残しあり'
})
const pct = computed(() => (tl.value.count ? Math.round(tl.value.done / tl.value.count * 100) : 0))
const ringColor = computed(() => (tl.value.done === tl.value.count ? '#22a55a' : future.value ? '#9fb3ba' : '#e89b0c'))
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
const DOT: Record<string, string> = { done: '', missed: '!', todo: '', live: '', plan: '', info: '' }
const canCheck = (x: Row) => x.fold === undefined && (x.ref.type === 'task' || x.ref.type === 'list') && x.state !== 'plan'
// → にする行: まだ済んでいなくて、丸ではその場で済みにできないもの（済み・途中は状態の印として丸のまま）
const toOpen = (x: Row) => x.fold === undefined && x.state !== 'done' && x.state !== 'live' && !(canCheck(x) && props.quick(x))
// 押せる丸・行は中身の行だけ（たたんだ行には出さない）
function onCheck(x: Row) { if (x.ref) emit('check', x) }
function onOpen(x: Row) { if (x.ref) emit('open', x) }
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
    <div class="dt-h">
      <button type="button" class="dt-b dt-back" aria-label="カレンダーへ戻る" @click="emit('close')"><LineIcon name="left" /></button>
      <div class="dt-t">
        <div><b>{{ d.getMonth() + 1 }}月{{ d.getDate() }}日</b><span>（{{ WEEK[d.getDay()] }}）</span></div>
        <small>{{ closed ? '休み' : sub }}</small>
      </div>
      <!-- 見出しのメモ（鉛筆）はやめた。前に書いたメモは終日の行から開いて直す・消す（User決定 2026-11-11） -->
      <span v-if="tl.count" class="dt-ring" :style="{ background: `conic-gradient(${ringColor} 0 ${pct}%, #e3ecef 0)` }"><i>{{ tl.done }}/{{ tl.count }}</i></span>
      <!-- 前後の日はカレンダーの月と同じく上下（D-066）。上へ払う＝次の日 -->
      <button type="button" class="dt-b sm" aria-label="前の日" @click="emit('step', -1)"><LineIcon name="up" /></button>
      <button type="button" class="dt-b sm" aria-label="次の日" @click="emit('step', 1)"><LineIcon name="down" /></button>
    </div>
    <slot name="notice" />

    <div ref="bodyEl" class="dt-body">
      <slot name="extra" />
      <div v-if="tl.allDay.length" class="dt-all">
        <span class="dt-lab">終日</span>
        <template v-for="x in tl.allDay" :key="x.key">
        <!-- イベントは細い線で: [名前]──────（User 2026-11-11） -->
        <button v-if="x.event" type="button" class="dt-evt" @click="onOpen(x)"><span>{{ x.title }}</span><i aria-hidden="true"></i><small v-if="x.note">{{ x.note }}</small></button>
        <div v-else :class="['dt-ad', x.state, x.ref.type]">
          <span v-if="toOpen(x)" :class="['dt-to', x.state]" aria-hidden="true" @click="onOpen(x)"><LineIcon name="arrow" /></span>
          <button v-else type="button" class="dt-dot" :class="x.state" :disabled="!canCheck(x)" :aria-label="`${x.title}${x.state === 'done' ? ' 済み' : ''}`" @click="onCheck(x)"><LineIcon v-if="x.state === 'done'" name="check" :stroke="3" />{{ DOT[x.state ?? ''] }}</button>
          <button type="button" class="dt-ct" @click="onOpen(x)">
            <b>{{ x.title }}</b><small v-if="x.sub">{{ x.sub }}</small><small v-if="x.note" class="dt-note"><LineIcon name="note" tone /> {{ x.note }}</small>
          </button>
          <span :class="['dt-k', x.kind]">{{ x.kind }}</span>
        </div>
        </template>
      </div>

      <!-- 今がどの行よりも前なら、線は最初の行の上に -->
      <div v-if="isToday && nowAfter === -1 && rows.length" class="dt-now first"><span>{{ nowHm.replace(/^0/, '') }}</span><i></i><em></em></div>
      <template v-for="(x, i) in rows" :key="x.key">
        <div :class="['dt-row', { ev: x.ev || x.fold }]" :style="{ animationDelay: `${0.1 + i * 0.03}s` }">
          <span class="dt-tm">{{ i > 0 && rows[i - 1]?.time === x.time ? '' : x.time.replace(/^0/, '') }}</span>
          <span :class="['dt-band', x.band]" aria-hidden="true"></span>
          <div class="dt-rail">
            <span v-if="x.ev || x.fold || x.event" :class="['dt-evdot', x.ev, { evt: x.event }]"></span>
            <span v-else-if="toOpen(x)" :class="['dt-to', x.state]" aria-hidden="true" @click="onOpen(x)"><LineIcon name="arrow" /></span>
            <button v-else type="button" class="dt-dot" :class="x.state" :disabled="!canCheck(x)" :aria-label="`${x.title}${x.state === 'done' ? ' 済み' : ''}`" @click="onCheck(x)"><LineIcon v-if="x.state === 'done'" name="check" :stroke="3" />{{ DOT[x.state ?? ''] }}</button>
          </div>
          <button v-if="x.fold" type="button" class="dt-fold" :aria-expanded="x.open" @click="toggleSpan(x.fold)">{{ x.title }} <LineIcon :name="x.open ? 'up' : 'down'" /></button>
          <button v-else-if="x.event" type="button" class="dt-evt" @click="onOpen(x)"><span>{{ x.title }}</span><i aria-hidden="true"></i><small>{{ x.sub }}</small></button>
          <button v-else-if="x.ev" type="button" :class="['dt-ev', x.ev]" @click="onOpen(x)"><b>{{ x.title }}</b><small v-if="x.sub">{{ x.sub }}</small></button>
          <button v-else type="button" :class="['dt-card', x.state]" @click="onOpen(x)">
            <span class="dt-l1"><span :class="['dt-k', x.kind]">{{ x.kind }}</span><b>{{ x.title }}</b></span>
            <small v-if="x.sub">{{ x.sub }}</small>
            <small v-if="x.note" class="dt-note"><LineIcon name="note" tone /> {{ x.note }}</small>
            <span v-if="x.during" class="dt-during">{{ x.during }}</span>
          </button>
        </div>
        <div v-if="i === nowAfter" class="dt-now"><span>{{ nowHm.replace(/^0/, '') }}</span><i></i><em></em></div>
      </template>

      <p v-if="empty" class="dt-empty">この日はなし</p>
    </div>

    <button v-if="canAdd" type="button" class="app-fab dt-fab" aria-label="この日に追加" @click="emit('add')"><LineIcon name="plus" size="28" stroke="2.4" /></button>
  </section>
</template>

<style scoped>
.dt { position: absolute; inset: 0; z-index: 8; display: flex; flex-direction: column; background: #f4f7f8; box-shadow: 0 10px 30px rgba(16,38,46,.18); overflow: hidden; }  /* 日を開いても拡大しない（User決定 2026-11-05）。月の上にそのまま出す */
@keyframes dtIn { from { opacity: 0; transform: translateY(6px); } to { opacity: 1; transform: none; } }
@media (prefers-reduced-motion: reduce) { .dt, .dt-row { animation: none !important; } }
.dt-h { display: flex; align-items: center; gap: 8px; padding: 12px 12px 10px; background: var(--surface); border-bottom: 1px solid #e3ecef; }
.dt-b { flex: none; width: 40px; height: 40px; border: none; border-radius: 12px; background: #eef4f6; color: var(--text); cursor: pointer; display: grid; place-items: center; font: inherit; font-size: 18px; font-weight: 800; }
.dt-b.sm { width: 36px; }
.dt-back { font-size: 24px; color: var(--primary, #2f3130); background: none; width: 32px; }
.dt-t { flex: 1; min-width: 0; display: grid; gap: 1px; overflow: hidden; }
.dt-t div { display: flex; align-items: baseline; gap: 6px; }
.dt-t b { font-size: 21px; font-weight: 900; line-height: 1.1; white-space: nowrap; }
.dt-t span { font-size: 12.5px; font-weight: 800; color: var(--text-muted); white-space: nowrap; }
.dt-t small { font-size: 11.5px; font-weight: 700; color: var(--text-muted); }
.dt-ring { flex: none; width: 44px; height: 44px; border-radius: 50%; display: grid; place-items: center; }
.dt-ring i { width: 34px; height: 34px; border-radius: 50%; background: var(--surface); display: grid; place-items: center; font-style: normal; font-size: 10.5px; font-weight: 900; }
.dt-body { flex: 1; overflow-y: auto; padding: 10px 12px 96px; }
.dt-all { display: grid; gap: 6px; padding-bottom: 10px; margin-bottom: 6px; border-bottom: 1px dashed #d5e2e6; }
.dt-lab { font-size: 10.5px; font-weight: 900; letter-spacing: .08em; color: var(--text-muted); }
.dt-ad { display: flex; align-items: center; gap: 8px; padding: 6px 8px; border-radius: 12px; background: var(--surface); box-shadow: 0 1px 3px rgba(16,38,46,.08); }
.dt-ad.missed { background: #fff1f1; box-shadow: inset 0 0 0 1.5px #f3b6b6; }
.dt-ad.note { background: #f5f3ff; }
.dt-ad.progress { background: #fffaf0; box-shadow: inset 0 0 0 1.5px #f0c27a; }
.dt-ct { flex: 1; min-width: 0; border: none; background: none; font: inherit; text-align: left; cursor: pointer; padding: 2px 0; display: grid; gap: 1px; color: var(--text); }
.dt-ct b, .dt-card b { font-size: 13.5px; font-weight: 700; line-height: 1.4; overflow-wrap: anywhere; }
.dt-ct small, .dt-card small { font-size: 11px; font-weight: 700; color: var(--text-muted); }
.dt-row { display: flex; gap: 4px; align-items: flex-start; animation: dtIn .3s both ease-out; }
.dt-tm { width: 36px; flex: none; padding-top: 11px; font-size: 12px; font-weight: 800; color: var(--text-muted); text-align: right; font-variant-numeric: tabular-nums; }
.dt-rail { width: 26px; flex: none; position: relative; display: flex; justify-content: center; align-self: stretch; }
.dt-rail::before { content: ''; position: absolute; top: 0; bottom: 0; width: 2px; background: #dde8ec; }
.dt-dot { position: relative; z-index: 1; flex: none; width: 24px; height: 24px; margin-top: 7px; box-sizing: border-box; border-radius: 50%; border: 2px solid #9fb3ba; background: #fff; color: #fff; display: grid; place-items: center; font: inherit; font-size: 11px; font-weight: 900; cursor: pointer; padding: 0; }
.dt-ad .dt-dot { margin-top: 0; }
.dt-dot:disabled { cursor: default; }
.dt-dot.done { background: #22a55a; border-color: #22a55a; }
.dt-dot.missed { color: #dc3b3b; border-color: #dc3b3b; }
.dt-dot.live { background: var(--accent-ink); border-color: #dedfde; }
.dt-to { position: relative; z-index: 1; flex: none; width: 24px; height: 24px; margin-top: 7px; display: grid; place-items: center; background: #f4f7f8; font-size: 17px; font-weight: 700; color: #303130; cursor: pointer; }
.dt-ad .dt-to { margin-top: 0; background: none; }
.dt-to.missed { color: #b91c1c; }
.dt-card { flex: 1; min-width: 0; border: none; font: inherit; text-align: left; cursor: pointer; display: grid; gap: 3px; padding: 8px 10px; border-radius: 12px; margin-bottom: 8px; background: var(--surface); color: var(--text); box-shadow: 0 1px 3px rgba(16,38,46,.08); }
.dt-card.done { opacity: .72; }
.dt-card.missed { background: #fff1f1; box-shadow: inset 0 0 0 1.5px #f3b6b6; }
.dt-card.live { background: #f3f4f3; box-shadow: inset 0 0 0 1.5px #c4c5c4; }
.dt-card.plan { background: transparent; box-shadow: inset 0 0 0 1.5px #c9d6db; }
.dt-l1 { display: flex; align-items: center; gap: 6px; }
.dt-k { flex: none; font-size: 9.5px; font-weight: 900; padding: 2px 6px; border-radius: 6px; background: #e6f0f3; color: #2e2f2e; }
.dt-evt { width: 100%; display: flex; align-items: center; gap: 8px; min-height: 30px; padding: 2px 2px; border: none; background: none; font: inherit; cursor: pointer; text-align: left; color: #c2410c; }
.dt-evt span { flex: none; max-width: 70%; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; font-size: 12.5px; font-weight: 900; padding: 1px 8px; border: 1.5px solid currentColor; border-radius: 6px; background: #fff7ed; }
.dt-evt i { flex: 1; min-width: 16px; height: 0; border-top: 1.5px solid currentColor; opacity: .7; }
.dt-evt small { flex: none; font-size: 11px; font-weight: 800; color: #9a3412; }
.dt-evdot.evt { background: #c2410c; border-color: #c2410c; }
.dt-k.繰り返し { background: #ece9fd; color: #4c35b5; }
.dt-k.棚卸 { background: #f2f3f2; color: #2f302f; }
.dt-k.発注 { background: #fdeedd; color: #9a4a07; }
.dt-k.入庫, .dt-k.出庫 { background: #e8f5ec; color: #1f6b3a; }
.dt-k.進行中 { background: #fff1d6; color: #8a4b00; }
.dt-k.メモ { background: #efe9fd; color: #5b33b6; }
.dt-note { white-space: pre-wrap; color: #5b4a1e !important; background: #fffbeb; border-radius: 6px; padding: 2px 6px; display: -webkit-box; -webkit-line-clamp: 3; -webkit-box-orient: vertical; overflow: hidden; }
.dt-band { width: 8px; flex: none; align-self: stretch; }
.dt-band.start { border-radius: 3px 3px 0 0; } .dt-band.end { border-radius: 0 0 3px 3px; }
.dt-band.solid { background: #8d8e8d; }
.dt-band.hatch { background: repeating-linear-gradient(135deg, #dfe0df 0 3px, #fff 3px 6px); box-shadow: inset 0 0 0 1px #cecfce; }
.dt-band.start { background: linear-gradient(transparent 0 14px, #8d8e8d 14px); }
.dt-band.end { background: linear-gradient(#8d8e8d 0 14px, transparent 14px); }
.dt-row.ev .dt-tm { padding-top: 5px; }
.dt-evdot { position: relative; z-index: 1; margin-top: 8px; width: 12px; height: 12px; box-sizing: border-box; border-radius: 50%; background: #8d8e8d; border: 2px solid #8d8e8d; }
.dt-evdot.pause { background: #fff; }
.dt-evdot.join { width: 10px; height: 10px; margin-left: 1px; background: #fff; border-color: #7aa7b3; }
.dt-ev { flex: 1; min-width: 0; border: none; background: none; font: inherit; text-align: left; cursor: pointer; display: grid; gap: 1px; padding: 4px 0 8px; color: #2f302f; }
.dt-ev b { font-size: 12px; font-weight: 900; }
.dt-ev small { font-size: 10.5px; font-weight: 700; color: #3b3c3b; }
.dt-ev.pause { color: #3b3c3b; }
.dt-fold { flex: 1; margin: 2px 0 8px; border: 1px dashed #cecfce; border-radius: 10px; background: #f2fafc; font: inherit; text-align: left; padding: 6px 10px; cursor: pointer; font-size: 12px; font-weight: 800; color: #2f302f; }
.dt-during { justify-self: start; font-size: 10px; font-weight: 900; color: #2f302f; background: #f2f3f2; border-radius: 6px; padding: 1px 6px; }
.dt-now { display: flex; align-items: center; gap: 6px; margin: 0 0 8px; }
.dt-now span { width: 38px; text-align: right; font-size: 11px; font-weight: 900; color: #e0457b; }
.dt-now i { width: 10px; height: 10px; border-radius: 50%; background: #e0457b; margin-left: 8px; flex: none; }
.dt-now em { flex: 1; height: 2px; background: #e0457b; }
.dt-empty { margin: 40px 0 0; text-align: center; font-size: 15px; font-weight: 800; color: var(--text-muted); }
/* 狭い画面（320px）: 見出しにメモ・輪・前後のボタンが重ならないよう、詰めて小さく */
@media (max-width: 360px) {
  .dt-h { gap: 5px; padding: 10px 8px 8px; }
  .dt-b { width: 36px; height: 36px; }
  .dt-b.sm { width: 30px; }
  .dt-ring { width: 38px; height: 38px; }
  .dt-ring i { width: 30px; height: 30px; font-size: 9.5px; }
  .dt-t div { gap: 1px; }
  .dt-t b { font-size: 15px; letter-spacing: -.02em; }
  .dt-t span { font-size: 10.5px; }
}
</style>
