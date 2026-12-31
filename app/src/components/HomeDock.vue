<script setup lang="ts">
/**
 * ホームの下に固定した、業務の種類のボタン（UX-001・User 2026-12-31）。
 * 上の段: カレンダー・開閉の矢印（閉じていれば上向き・開いていれば下向き）・追加。その下: 大きいボタン（3×2）か、6つを1列にした細い帯。
 * 帯は、押す・左右になぞると種類が替わり、上へ引くか、矢印を押すと大きくなる（useDockGlide）。
 * 浮いて見えるものだけ押せる。中身の無い種類は平らで押せない。広い画面では一覧の上に大きいボタンのまま置く
 */
import { computed, onMounted, onUnmounted, ref, watch } from 'vue'
import LineIcon from './LineIcon.vue'
import { useDockGlide } from '../composables/useDockGlide.js'
import type { HomeKind, HomePick, KindTile } from '../composables/useHomeKinds.js'

const props = defineProps<{ tiles: readonly KindTile[], picked: HomePick, big: boolean, wide: boolean, canAdd: boolean }>()
const emit = defineEmits<{ pick: [k: HomeKind], size: [big: boolean], calendar: [], add: [] }>()
const root = ref<HTMLElement | null>(null), grid = ref<HTMLElement | null>(null), bar = ref<HTMLElement | null>(null)
const open = computed(() => props.big || props.wide)

// 帯のときは、大きいボタンとの高さの差だけ下へ隠す。文字の大きさで高さが変わるので測る
const diff = ref(78)
const { axis, lift, at, on, click } = useDockGlide({
  bar, range: () => diff.value, big: () => props.big, off: () => props.wide,
  setBig: v => emit('size', v), glide: i => { const t = props.tiles[i]; if (t && t.k !== props.picked) emit('pick', t.k) },
})
const pull = computed(() => (axis.value === 'y' ? lift.value : open.value ? 1 : 0))
const now = computed(() => props.tiles.find(t => t.k === props.picked))
let seen: ResizeObserver | null = null
/** 一覧の下の余白と、「元に戻す」を置く高さ（HomeTop.css） */
function measure() {
  const el = root.value, page = el?.parentElement
  if (!el || !page || !grid.value || !bar.value) return
  if (grid.value.offsetHeight) diff.value = grid.value.offsetHeight - bar.value.offsetHeight
  const set = (k: string, px: number) => page.style.setProperty(k, props.wide || !px ? '' : `${px}px`)
  set('--dock-all', el.offsetHeight)
  set('--dock-now', el.offsetHeight - (open.value ? 0 : diff.value))
}
onMounted(() => {
  measure()
  if (typeof ResizeObserver !== 'function') return
  seen = new ResizeObserver(measure)
  for (const el of [root.value, grid.value, bar.value]) if (el) seen.observe(el)
})
onUnmounted(() => seen?.disconnect())
watch(() => [props.big, props.wide], measure, { flush: 'post' })
</script>

<template>
  <div ref="root" :class="['dk', { drag: axis === 'y' }]" :style="{ '--p': pull, '--gap': `${diff}px` }" v-on="on" @click.capture="click">
    <div class="dk-top">
      <button type="button" class="ht-fab cal" aria-label="カレンダーを開く" @click="emit('calendar')"><LineIcon name="calendar" size="20" />カレンダー</button>
      <button type="button" class="dk-grip" :aria-label="big ? '種類のボタンを小さくする' : '種類のボタンを大きくする'" :aria-expanded="big" @click="emit('size', !big)"><span><LineIcon name="up" size="22" stroke="2.8" /></span></button>
      <button v-if="canAdd" type="button" class="ht-fab add" aria-label="業務を追加" @click="emit('add')"><LineIcon name="plus" size="20" stroke="2.6" />追加</button>
    </div>
    <div class="dk-in" role="group" aria-label="業務の種類">
      <div ref="grid" class="dk-big" :inert="!open">
        <button v-for="t in tiles" :key="t.k" type="button" :data-k="t.k" :class="{ none: t.none, late: t.late }" :disabled="!t.on" :aria-pressed="picked === t.k" @click="emit('pick', t.k)">
          <span>{{ t.title }}</span><b>{{ t.text }}</b><LineIcon :name="t.icon" size="20" />
        </button>
      </div>
      <div ref="bar" :class="['dk-bar', { hold: axis === 'x' }]" :inert="open">
        <button v-for="t in tiles" :key="t.k" type="button" :data-k="t.k" :class="{ none: t.none, late: t.late }" :disabled="!t.on" :aria-pressed="picked === t.k" @click="emit('pick', t.k)">
          <b>{{ t.short }}</b>{{ t.title }}
        </button>
      </div>
      <!-- 指で隠れるので、なぞっている間は指の上に出す -->
      <div v-if="axis === 'x' && now" class="dk-say" :style="{ '--x': `${at}px` }" aria-hidden="true">{{ now.title }}<b>{{ now.text }}</b></div>
    </div>
  </div>
</template>

<style scoped>
button { font: inherit; border: 0; cursor: pointer; }
.dk { position: absolute; left: 0; right: 0; bottom: 0; z-index: 3; box-sizing: border-box; padding: 0 12px calc(12px + env(safe-area-inset-bottom, 0px)); border-radius: 20px 20px 0 0; background: var(--bg); box-shadow: 0 -5px 14px rgba(18,48,58,.11);
  touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none;
  transform: translateY(calc((1 - var(--p)) * var(--gap))); transition: transform var(--pt-dur, .26s) var(--pt-ease, ease); }
.dk-top { display: grid; grid-template-columns: 1fr 72px 1fr; align-items: center; height: 48px; }
.ht-fab { display: inline-flex; align-items: center; gap: 6px; min-height: 44px; font-size: 14.5px; font-weight: 700; white-space: nowrap; }
.ht-fab.cal { justify-self: start; padding: 0 10px 0 4px; background: none; color: var(--icon); }
/* 見える高さは38px、押せる高さは44px */
.ht-fab.add { position: relative; z-index: 0; justify-self: end; padding: 0 16px 0 12px; background: none; color: var(--on-accent); transition: transform .1s; }
.ht-fab.add::before { content: ''; position: absolute; inset: 3px 0; z-index: -1; border-radius: 12px; background: var(--accent); box-shadow: 0 2px 0 #1f3872; transition: box-shadow .1s; }
.ht-fab.add:active { transform: translateY(2px); } .ht-fab.add:active::before { box-shadow: none; }
.ht-fab.cal:active { opacity: .6; }
.dk-grip { grid-column: 2; display: grid; place-items: center; height: 48px; padding: 0; background: none; }
.dk-grip span { display: grid; place-items: center; width: 56px; height: 34px; border-radius: 12px; background: var(--surface); color: var(--icon); box-shadow: 0 2px 0 #b9c8d6, 0 4px 10px rgba(18,48,58,.12); transition: transform .1s, box-shadow .1s; }
.dk-grip:active span { transform: translateY(2px); box-shadow: none; }
/* 帯と同じ速さで回る。引いている間は指についてくる */
.dk-grip :deep(svg) { transform: rotate(calc(var(--p) * 180deg)); transition: transform var(--pt-dur, .26s) var(--pt-ease, ease); }
.dk-top .add { grid-column: 3; }
.dk-in { position: relative; }
.dk-big { display: grid; grid-template-columns: repeat(3, minmax(0, 1fr)); gap: 8px; padding-top: 2px; opacity: calc(var(--p) * 1.6 - .6); transition: opacity .2s; }
.dk-big button { display: grid; grid-template-columns: 1fr auto; align-content: space-between; min-height: 62px; box-sizing: border-box; padding: 6px 10px 6px 11px; border-radius: 14px; background: var(--surface); color: var(--text); text-align: left;
  box-shadow: 0 2px 0 #b9c8d6, 0 4px 10px rgba(18,48,58,.12); transition: transform .1s, box-shadow .1s, background-color .2s; }
.dk-big span { grid-column: 1 / -1; font-size: 14.5px; font-weight: 700; line-height: 1.3; white-space: nowrap; }
.dk-big b { font-size: 25px; line-height: 1; font-variant-numeric: tabular-nums; }
.dk-big :deep(svg) { align-self: end; color: var(--icon); }
.dk-big .none { color: #566b74; } .dk-big .none span { font-weight: 600; } .dk-big .none b { align-self: end; font-size: 16px; font-weight: 600; line-height: 1.25; } .dk-big .none :deep(svg) { opacity: .55; }
.dk-big .late b, .dk-bar .late b { color: #b42318; }
.dk-big button:active { transform: translateY(2px); box-shadow: none; }
.dk-big button:disabled { transform: none; background: none; box-shadow: inset 0 0 0 1.5px #d3dfe5; cursor: default; }
.dk-big [aria-pressed=true], .dk-big [aria-pressed=true]:disabled { background: #24458c; box-shadow: 0 2px 0 #142c5e, 0 4px 10px rgba(18,48,58,.2); }
.dk-big [aria-pressed=true] :is(span, b), .dk-big [aria-pressed=true] :deep(svg) { color: #fff; opacity: 1; }
.dk-bar { position: absolute; top: 2px; left: 0; right: 0; display: flex; padding: 3px; border-radius: 14px; background: var(--surface); box-shadow: 0 2px 0 #b9c8d6, 0 4px 10px rgba(18,48,58,.12); opacity: calc(1 - var(--p) * 1.6); transition: opacity .2s; }
.dk-bar.hold { box-shadow: 0 0 0 2px #24458c, 0 4px 10px rgba(18,48,58,.12); }
.dk-bar button { flex: 1 1 auto; display: grid; justify-items: center; align-content: center; min-width: min(44px, 14.6%); min-height: 48px; padding: 0 1px; border-radius: 11px; background: none; color: var(--text); font-size: 12px; font-weight: 700; line-height: 1.35; white-space: nowrap; transition: background-color .12s, color .12s; }
.dk-bar b { font-size: 17px; line-height: 1.2; font-variant-numeric: tabular-nums; }
.dk-bar .none { color: #566b74; font-weight: 500; } .dk-bar .none b { font-weight: 600; }
.dk-bar button:disabled { cursor: default; }
.dk-bar button:not(:disabled):active { background: #dfe8f8; }
.dk-bar [aria-pressed=true], .dk-bar [aria-pressed=true]:active, .dk-bar [aria-pressed=true] b { background: #24458c; color: #fff; font-weight: 700; }
.dk-say { position: absolute; bottom: calc(100% - 2px); left: clamp(70px, var(--x), calc(100% - 70px)); transform: translateX(-50%); padding: 7px 15px; border-radius: 14px; background: #12303a; color: #fff; font-size: 19px; font-weight: 700; white-space: nowrap; pointer-events: none; }
.dk-say b { margin-left: 9px; font-size: 22px; font-variant-numeric: tabular-nums; }
.drag, .drag .dk-big, .drag .dk-bar, .drag .dk-grip :deep(svg) { transition: none; }
/* 広い画面: 固定せず、一覧の上に大きいボタンのまま */
@media (min-width: 1024px) {
  .dk { position: static; order: -1; padding: 0 14px 10px; background: none; box-shadow: none; transform: none; touch-action: auto; }
  .dk-grip, .dk-bar { display: none; }
}
@media (prefers-reduced-motion: reduce) { .dk, .dk *, .dk-grip :deep(svg) { transition: none; } }
</style>
