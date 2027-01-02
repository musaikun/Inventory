<script setup lang="ts">
/**
 * 業務の詳細・業務管理の下の帯（UX-001・User 2027-01-01）。ホームの帯（HomeDock）と同じ見た目。
 * 詳細（groups がある）は、開いたときから全部のボタンを出す。矢印か下へ引くとボタンを全部しまい、上の段（戻る・矢印）だけを残す。
 * 一覧・カレンダー（groups が無い）は開閉せず、真ん中に前・今日・次（nav）を置ける。
 * 帯の外を触っても閉じない。開閉は帯を滑らせるだけ（高さを変えると、1コマごとに画面全体を並べ直して重い）
 */
import { computed, onMounted, onUnmounted, reactive, ref, watchEffect } from 'vue'
import LineIcon from './LineIcon.vue'
import WorkTiles from './WorkTiles.vue'
import { useDockGlide } from '../composables/useDockGlide.js'
import { undoDocks } from '../composables/undoBar.js'
import type { DockGroup, DockTile } from '../composables/workDock.js'

const props = withDefaults(defineProps<{ tiles?: readonly DockTile[], groups?: readonly DockGroup[] }>(), { tiles: () => [], groups: () => [] })
const emit = defineEmits<{ back: [], cover: [px: number] }>()
const root = ref<HTMLElement | null>(null), rest = ref<HTMLElement | null>(null)
const big = ref(true), more = ref(0), used = ref(false)   // used: 一度でも開け閉めした（それまでは滑らせない）
const { axis, lift, on, click } = useDockGlide({
  pull: { range: () => more.value, big: () => big.value, setBig: set }, off: () => !props.groups.length,
})
function set(v: boolean) { used.value = true; big.value = v; emit('cover', v ? more.value : 0) }
const pull = computed(() => (axis.value === 'y' ? lift.value : big.value ? 1 : 0))
const turn = computed(() => ({ transform: `rotate(${pull.value * 180}deg)` }))
// いちばん上の帯のすぐ上に「元に戻す」を出す
const full = ref(0), dock = reactive({ h: 0 })
watchEffect(() => { dock.h = full.value - (big.value ? 0 : more.value) })
let seen: ResizeObserver | null = null
function measure() {
  full.value = root.value?.offsetHeight ?? 0
  const px = rest.value?.offsetHeight   // 書いている間は帯ごと隠れて 0。前の高さのままにする
  if (px && px !== more.value) { more.value = px; if (big.value) emit('cover', px) }
}
onMounted(() => {
  undoDocks.push(dock)
  measure()
  if (typeof ResizeObserver !== 'function') return
  seen = new ResizeObserver(measure)
  for (const el of [root.value, rest.value]) if (el) seen.observe(el)
})
onUnmounted(() => { seen?.disconnect(); undoDocks.splice(undoDocks.indexOf(dock), 1) })
</script>

<template>
  <div ref="root" :class="['wd', { drag: axis === 'y' || !used, up: pull > 0, flat: !groups.length }]" :style="groups.length ? { marginBottom: `${-more}px`, transform: `translateY(${-pull * more}px)` } : undefined" v-on="on" @click.capture="click">
    <div :class="['wd-top', { nav: $slots.nav }]">
      <button type="button" class="wd-back" @click="emit('back')"><LineIcon name="left" size="20" />戻る</button>
      <button v-if="groups.length" type="button" class="wd-grip" :aria-label="big ? '操作をしまう' : '操作を出す'" :aria-expanded="big" @click="set(!big)"><span><LineIcon name="up" size="22" stroke="2.8" :style="turn" /></span></button>
      <slot name="nav" />
      <slot />
    </div>
    <WorkTiles v-if="!groups.length && tiles.length" :tiles="tiles" label="操作" />
    <div v-else-if="groups.length" ref="rest" class="wd-ex" :style="{ opacity: pull }" :inert="!pull">
      <WorkTiles :tiles="tiles" label="操作" />
      <template v-for="s in groups" :key="s.title">
        <h4>{{ s.title }}</h4>
        <WorkTiles :tiles="s.tiles" :label="s.title" />
      </template>
    </div>
  </div>
</template>

<style scoped>
button { font: inherit; border: 0; cursor: pointer; }
.wd { flex: none; position: relative; z-index: 1; width: 100%; max-width: 720px; margin: 0 auto; box-sizing: border-box; padding: 0 12px calc(12px + env(safe-area-inset-bottom, 0px)); border-radius: 20px 20px 0 0; background: var(--bg); box-shadow: 0 -5px 14px rgba(18,48,58,.11); touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; will-change: transform; transition: transform var(--pt-dur, .26s) var(--pt-ease, ease); }
.wd.flat { touch-action: auto; will-change: auto; }
.wd-top { display: grid; grid-template-columns: 1fr 72px 1fr; align-items: center; min-height: 50px; }
.wd-top.nav { grid-template-columns: 1fr auto 1fr; }
.wd-back { justify-self: start; display: inline-flex; align-items: center; gap: 6px; min-height: 44px; padding: 0 12px 0 4px; background: none; color: var(--icon); font-size: 14.5px; font-weight: 700; }
.wd-grip { grid-column: 2; display: grid; place-items: center; height: 48px; padding: 0; background: none; }
.wd-grip span { display: grid; place-items: center; width: 56px; height: 34px; border-radius: 12px; background: var(--surface); color: var(--icon); box-shadow: 0 2px 0 #b9c8d6, 0 4px 10px rgba(18,48,58,.12); transition: transform .1s, box-shadow .1s; }
.wd-grip:active span { transform: translateY(2px); box-shadow: none; }
.wd-grip :deep(svg) { transition: transform var(--pt-dur, .26s) var(--pt-ease, ease); }
.wd-top > :slotted(button) { grid-column: 3; justify-self: end; display: inline-flex; align-items: center; gap: 6px; min-height: 40px; padding: 0 16px 0 12px; border: 0; border-radius: 12px; background: var(--accent); color: var(--on-accent); font: inherit; font-size: 14.5px; font-weight: 700; box-shadow: 0 2px 0 #1f3872; cursor: pointer; }
/* ボタン。しまっている間は帯の下（画面の外）にあり、端が見えないよう消しておく */
.wd-ex { padding-bottom: 6px; visibility: hidden; transition: opacity var(--pt-dur, .26s), visibility 0s var(--pt-dur, .26s); }
.up .wd-ex { visibility: visible; transition: opacity var(--pt-dur, .26s); }
.wd-ex h4 { margin: 0; padding: 10px 2px 5px; font-size: 13px; font-weight: 700; color: #3f5a62; }
.drag, .drag .wd-ex, .drag .wd-grip :deep(svg) { transition: none; }
/* 横向きのスマホなど低い画面では、ボタンの中を指で送る */
@media (max-height: 520px) { .wd-ex { max-height: max(76px, calc(100dvh - 190px)); overflow-y: auto; touch-action: pan-y; } }
@media (prefers-reduced-motion: reduce) { .wd, .wd-ex, .wd-grip :deep(svg) { transition: none !important; } }
</style>
