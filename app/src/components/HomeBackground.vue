<script setup lang="ts">
/**
 * ホームの背景（HomeTop から分けた）。アプリの輪が2本、別々の速さで傾きを変える。月ごとの色とモチーフ（User決定 2026-11-28）。
 * 南半球・季節の無い地域は天気の位置（緯度）で決める。
 * 動きを止めるとき: 上に画面が重なっている・アプリが裏にある・1分さわらない（電池のため・User決定 2026-11-28）
 */
import { ref, computed, onMounted, onUnmounted } from 'vue'
import { useWeather } from '../composables/useWeather.js'
import { ringColors, seasonMotifs, DEFAULT_RING } from '../services/seasonBg.js'
import { seasonBgOn } from '../composables/useSeasonBg.js'
import { localDateKey } from '../utils/localDate.js'
import { isRecord } from '../composables/configShape'

const props = defineProps<{
  /** 業務・在庫などがホームの上に重なっているとき（背景の動きを止める） */
  covered: boolean
}>()

const { state: weatherState } = useWeather()
const today = localDateKey()
const _lat = computed(() => {
  const loc: unknown = weatherState.loc
  return isRecord(loc) && typeof loc.lat === 'number' ? loc.lat : null
})
const bgRing = computed(() => (seasonBgOn.value ? ringColors(today, _lat.value) : DEFAULT_RING))
const _reduceMotion = typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches
const motifs = computed(() => (seasonBgOn.value && !_reduceMotion ? seasonMotifs(today, _lat.value) : []))

const IDLE_MS = 60_000
const idle = ref(false)
const hidden = ref(typeof document !== 'undefined' && document.visibilityState === 'hidden')
const bgPaused = computed(() => props.covered || idle.value || hidden.value)
let _idleT: ReturnType<typeof setTimeout> | undefined
function _wake() { idle.value = false; clearTimeout(_idleT); _idleT = setTimeout(() => { idle.value = true }, IDLE_MS) }
function _onVis() { hidden.value = document.visibilityState === 'hidden'; if (!hidden.value) _wake() }
const _WAKE_EVENTS = ['pointerdown', 'keydown', 'wheel', 'touchstart']
onMounted(() => {
  _wake()
  for (const ev of _WAKE_EVENTS) document.addEventListener(ev, _wake, { passive: true })
  document.addEventListener('visibilitychange', _onVis)
})
onUnmounted(() => {
  clearTimeout(_idleT)
  for (const ev of _WAKE_EVENTS) document.removeEventListener(ev, _wake)
  document.removeEventListener('visibilitychange', _onVis)
})
const gid = `ht-${Math.random().toString(36).slice(2, 8)}`
</script>

<template>
  <!-- ホーム全体の背景: アプリの輪が2本、別々の速さ（23秒・31秒）でほんの少し傾きを変える。
       全部を一緒に動かすとチープに見えたので、動くのは2本の輪の傾きだけ（User決定 2026-11-28・モック https://claude.ai/artifact/CddkWTeBkdbVjFoVm1y6td の「2 重なる輪」を全体に）。
       動かすのは HTML 要素の transform だけ（GPU で動く）。業務・在庫などが上に重なっている間・裏にあるとき・1分さわらないときは止める（bgPaused） -->
  <div :class="['ht-bg', { paused: bgPaused }]" aria-hidden="true">
    <svg width="0" height="0" class="ht-defs"><defs>
      <!-- 背景の輪の色は月ごと -->
      <linearGradient :id="`${gid}-bg`" x1="0" y1="0" x2="1" y2="0"><stop offset="0" :stop-color="bgRing[0]" /><stop offset=".55" :stop-color="bgRing[1]" /><stop offset="1" :stop-color="bgRing[2]" /></linearGradient>
    </defs></svg>
    <div class="ht-artw">
      <div class="ht-stage">
        <div class="ht-lay l1">
          <svg viewBox="0 0 380 291"><ellipse class="ht-rl soft" cx="190" cy="152" rx="152" ry="73.5" transform="rotate(-18 190 152)" :stroke="`url(#${gid}-bg)`" /><ellipse class="ht-rl" cx="190" cy="152" rx="152" ry="73.5" transform="rotate(-18 190 152)" :stroke="`url(#${gid}-bg)`" /></svg>
        </div>
        <div class="ht-lay l2">
          <svg viewBox="0 0 380 291"><ellipse class="ht-rl" cx="190" cy="152" rx="152" ry="73.5" transform="rotate(-18 190 152)" :stroke="`url(#${gid}-bg)`" /></svg>
        </div>
      </div>
    </div>
    <!-- 月のモチーフ（雪・梅・桜・雨・花火・紅葉など）。1つずつ別の速さ・向きで動く（services/seasonBg.js） -->
    <div v-if="motifs.length" class="ht-mot">
      <i v-for="(p, i) in motifs" :key="i" :class="['ht-p', p.cls]" :style="p.style">
        <!-- eslint-disable-next-line vue/no-v-html -- p.svg はアプリに持つ図形の定数だけ（services/seasonBg.ts の SHAPES） -->
        <svg v-if="p.svg" :width="p.w" :height="p.h" :viewBox="p.vb" :style="{ stroke: p.col }" v-html="p.svg"></svg>
      </i>
    </div>
  </div>
</template>

<style scoped>
.ht-bg { position: absolute; inset: 0; z-index: 0; overflow: hidden; pointer-events: none; opacity: .7; }   /* 文字は白い枠の上だけなので、背景は見えるように（User 2026-12-28） */
.ht-defs { position: absolute; }
.ht-artw { position: absolute; inset: 0; }
.ht-stage { position: absolute; left: 50%; top: 56%; width: max(150%, 560px); aspect-ratio: 380 / 291; transform: translate(-50%, -50%); }
.ht-lay { position: absolute; inset: 0; transform-origin: 50% 52%; will-change: transform; }
.ht-lay svg { display: block; width: 100%; height: 100%; overflow: visible; }
.ht-rl { fill: none; stroke-width: 1.6; opacity: .5; vector-effect: non-scaling-stroke; }
.ht-rl.soft { stroke-width: 10; opacity: .09; }   /* にじみ（ぼかしは使わず太い線を薄く） */
.ht-lay.l1 { animation: ht-tilt-a 23s ease-in-out infinite alternate; }
.ht-lay.l2 { animation: ht-tilt-b 31s ease-in-out infinite alternate; }
.ht-lay.l2 .ht-rl { opacity: .3; }
@keyframes ht-tilt-a { from { transform: rotate(-3deg); } to { transform: rotate(4deg); } }
@keyframes ht-tilt-b { from { transform: rotate(14deg) scale(.86); } to { transform: rotate(6deg) scale(.9); } }
.ht-bg.paused .ht-lay { animation-play-state: paused; }
@media (prefers-reduced-motion: reduce) { .ht-lay { animation: none; } }
/* 月のモチーフ。動きの名前はクラス（k-fall など）、速さ・遅れ・揺れ幅は style（services/seasonBg.js） */
.ht-mot { position: absolute; inset: 0; overflow: hidden; }
.ht-p { position: absolute; top: 0; left: 0; will-change: transform, opacity; animation-iteration-count: infinite; }
.ht-p svg { display: block; overflow: visible; }
.ht-bg.paused .ht-p { animation-play-state: paused; }
.k-fall { animation-name: ht-fall; animation-timing-function: linear; }
.k-rise { animation-name: ht-rise; animation-timing-function: ease-out; }
.k-rain { animation-name: ht-rain; animation-timing-function: linear; }
.k-twinkle { animation-name: ht-twinkle; animation-timing-function: ease-in-out; }
.k-burst { animation-name: ht-burst; animation-timing-function: cubic-bezier(.2, .7, .3, 1); }
.k-sway { opacity: .7; transform-origin: 50% 100%; animation-name: ht-sway; animation-timing-function: ease-in-out; animation-direction: alternate; }
.k-glow { animation-name: ht-glow; animation-timing-function: ease-in-out; animation-direction: alternate; }
.k-drift { left: 0; opacity: var(--op); animation-name: ht-drift; animation-timing-function: linear; }
.k-halo { width: 260px; height: 260px; margin: -130px 0 0 -130px; border-radius: 50%;
  background: radial-gradient(closest-side, rgba(251,146,60,.32), rgba(251,191,36,.12) 55%, transparent);
  animation-name: ht-halo; animation-timing-function: ease-in-out; animation-direction: alternate; animation-duration: 12s !important; }
@keyframes ht-fall { 0% { transform: translate(0, -6vh) rotate(0deg); opacity: 0; } 8% { opacity: var(--op); }
  50% { transform: translate(var(--sw), 50vh) rotate(var(--r1)); } 92% { opacity: var(--op); } 100% { transform: translate(var(--sw2), 106vh) rotate(var(--r2)); opacity: 0; } }
@keyframes ht-rise { 0% { transform: translate(0, 100vh) scale(.6); opacity: 0; } 15% { opacity: var(--op); } 100% { transform: translate(var(--sw), 25vh) scale(1.15); opacity: 0; } }
@keyframes ht-rain { 0% { transform: translate(30px, -6vh); opacity: 0; } 10% { opacity: var(--op); } 90% { opacity: var(--op); } 100% { transform: translate(-40px, 106vh); opacity: 0; } }
@keyframes ht-twinkle { 0%, 100% { transform: scale(.5); opacity: 0; } 50% { transform: scale(1.05); opacity: var(--op); } }
@keyframes ht-burst { 0% { transform: scale(.15); opacity: 0; } 4% { opacity: var(--op); } 18% { transform: scale(1); opacity: calc(var(--op) * .7); } 26%, 100% { transform: scale(1.08); opacity: 0; } }
@keyframes ht-sway { from { transform: rotate(-5deg); } to { transform: rotate(7deg); } }
@keyframes ht-glow { from { opacity: .45; } to { opacity: .95; } }
@keyframes ht-drift { from { transform: translateX(-40vw); } to { transform: translateX(110vw); } }
@keyframes ht-halo { from { transform: scale(.9); opacity: .55; } to { transform: scale(1.06); opacity: 1; } }
@media (prefers-reduced-motion: reduce) { .ht-mot { display: none; } }
</style>
