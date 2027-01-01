<script lang="ts">
// 開いている帯。「元に戻す」（UndoBar）を、いちばん上の帯のすぐ上に出すための高さを持つ
const docks: HTMLElement[] = []
const place = () => { const el = docks[docks.length - 1]; document.documentElement.style.setProperty('--undo-up', el ? `${el.offsetHeight}px` : '') }
</script>
<script setup lang="ts">
/**
 * 業務の詳細・業務管理の下の帯（UX-001・User 2027-01-01）。ホームの帯（HomeDock）と同じ見た目と動き。
 * ふだんは6つ。groups があれば、矢印か上スワイプで引き上げて残りを出す。ホームと違い、帯の外を触っても閉じない
 */
import { computed, onMounted, onUnmounted, ref } from 'vue'
import LineIcon from './LineIcon.vue'
import WorkTiles from './WorkTiles.vue'
import { useDockGlide } from '../composables/useDockGlide.js'
import type { DockGroup, DockTile } from '../composables/workDock.js'

const props = withDefaults(defineProps<{ tiles: readonly DockTile[], groups?: readonly DockGroup[] }>(), { groups: () => [] })
const emit = defineEmits<{ back: [] }>()
const root = ref<HTMLElement | null>(null), inner = ref<HTMLElement | null>(null)
const big = ref(false), more = ref(0)
const { axis, lift, on, click } = useDockGlide({
  bar: ref(null), range: () => more.value, big: () => big.value, off: () => !props.groups.length, setBig: v => { big.value = v }, glide: () => undefined,
})
const pull = computed(() => (axis.value === 'y' ? lift.value : big.value ? 1 : 0))
let seen: ResizeObserver | null = null
onMounted(() => {
  const el = root.value
  if (!el) return
  docks.push(el)
  const measure = () => { more.value = inner.value?.offsetHeight ?? 0; place() }
  measure()
  if (typeof ResizeObserver !== 'function') return
  seen = new ResizeObserver(measure)
  seen.observe(el)
  if (inner.value) seen.observe(inner.value)
})
onUnmounted(() => {
  seen?.disconnect()
  const i = docks.findIndex(x => x === root.value)
  docks.splice(i < 0 ? docks.length - 1 : i, 1)
  place()
})
</script>

<template>
  <div ref="root" :class="['wd', { drag: axis === 'y', up: pull > 0, flat: !groups.length }]" :style="{ '--p': pull }" v-on="on" @click.capture="click">
    <div class="wd-top">
      <button type="button" class="wd-back" @click="emit('back')"><LineIcon name="left" size="20" />戻る</button>
      <button v-if="groups.length" type="button" class="wd-grip" :aria-label="big ? 'ほかの操作をしまう' : 'ほかの操作を出す'" :aria-expanded="big" @click="big = !big"><span><LineIcon name="up" size="22" stroke="2.8" /></span></button>
      <slot />
    </div>
    <WorkTiles :tiles="tiles" label="操作" />
    <div v-if="groups.length" class="wd-ex" :style="{ height: `${Math.round(pull * more)}px` }" :inert="!pull">
      <div ref="inner">
        <template v-for="s in groups" :key="s.title">
          <h4>{{ s.title }}</h4>
          <WorkTiles :tiles="s.tiles" :label="s.title" />
        </template>
      </div>
    </div>
  </div>
</template>

<style scoped>
button { font: inherit; border: 0; cursor: pointer; }
.wd { flex: none; position: relative; z-index: 1; width: 100%; max-width: 720px; margin: 0 auto; box-sizing: border-box; padding: 0 12px calc(12px + env(safe-area-inset-bottom, 0px)); border-radius: 20px 20px 0 0; background: var(--bg); box-shadow: 0 -5px 14px rgba(18,48,58,.11); touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
.wd.flat { touch-action: auto; }
.wd-top { display: grid; grid-template-columns: 1fr 72px 1fr; align-items: center; min-height: 50px; }
.wd-back { justify-self: start; display: inline-flex; align-items: center; gap: 6px; min-height: 44px; padding: 0 12px 0 4px; background: none; color: var(--icon); font-size: 14.5px; font-weight: 700; }
.wd-grip { grid-column: 2; display: grid; place-items: center; height: 48px; padding: 0; background: none; }
.wd-grip span { display: grid; place-items: center; width: 56px; height: 34px; border-radius: 12px; background: var(--surface); color: var(--icon); box-shadow: 0 2px 0 #b9c8d6, 0 4px 10px rgba(18,48,58,.12); transition: transform .1s, box-shadow .1s; }
.wd-grip:active span { transform: translateY(2px); box-shadow: none; }
.wd-grip :deep(svg) { transform: rotate(calc(var(--p) * 180deg)); transition: transform var(--pt-dur, .26s) var(--pt-ease, ease); }
.wd-top > :slotted(button) { grid-column: 3; justify-self: end; display: inline-flex; align-items: center; gap: 6px; min-height: 40px; padding: 0 16px 0 12px; border: 0; border-radius: 12px; background: var(--accent); color: var(--on-accent); font: inherit; font-size: 14.5px; font-weight: 700; box-shadow: 0 2px 0 #1f3872; cursor: pointer; }
/* 引き上げた分。影が切れないよう、左右を少し外へ出す */
.wd-ex { margin: 0 -8px; padding: 0 8px; overflow: hidden; visibility: hidden; transition: height var(--pt-dur, .26s) var(--pt-ease, ease), visibility 0s var(--pt-dur, .26s); }
.up .wd-ex { visibility: visible; transition: height var(--pt-dur, .26s) var(--pt-ease, ease); }
.wd-ex > div { padding-bottom: 6px; }
.wd-ex h4 { margin: 0; padding: 10px 2px 5px; font-size: 13px; font-weight: 700; color: #3f5a62; }
.drag .wd-ex, .drag .wd-grip :deep(svg) { transition: none; }
/* 横向きのスマホなど低い画面では、帯の中を指で送れるようにする */
@media (max-height: 520px) { .wd { max-height: 74%; overflow-y: auto; touch-action: pan-y; } }
@media (prefers-reduced-motion: reduce) { .wd *, .wd-ex, .wd-grip :deep(svg) { transition: none !important; } }
</style>
