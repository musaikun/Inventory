<script setup lang="ts">
/**
 * ホームの下に置く、業務の種類のボタン（UX-001・User 2027-01-01「閉じた帯だけにする」）。
 * 上の段: カレンダー・業務管理・追加（どれもホームから1回で開く）。その下: 5つを1列にした帯。押すか、左右になぞると種類が替わる（useDockGlide）。中身の無い種類は薄くて押せない。
 * 広い画面では、一覧の上に大きいボタンを1列で置く
 */
import { onMounted, onUnmounted, reactive, ref } from 'vue'
import LineIcon from './LineIcon.vue'
import { useDockGlide } from '../composables/useDockGlide.js'
import { undoDocks } from '../composables/undoBar.js'
import { DESKTOP_QUERY, useMediaQuery } from '../composables/useMediaQuery.js'
import type { HomeKind, KindTile } from '../composables/useHomeKinds.js'

const props = defineProps<{ tiles: readonly KindTile[], picked: HomeKind, canAdd: boolean }>()
const emit = defineEmits<{ pick: [k: HomeKind], calendar: [], works: [], add: [], shown: [px: number] }>()
const root = ref<HTMLElement | null>(null), bar = ref<HTMLElement | null>(null)
const wide = useMediaQuery(DESKTOP_QUERY)
const { axis, on, click } = useDockGlide({ glide: { bar, to: i => { const t = props.tiles[i]; if (t) emit('pick', t.k) } }, off: () => wide.value })

/** 「元に戻す」を帯のすぐ上に出すための高さ。文字の大きさで変わるので測る */
const own = reactive({ h: 0 })   // 開いた詳細の帯より下の層なので、先頭に入れる
const measure = () => { own.h = wide.value ? 0 : root.value?.offsetHeight ?? 0; emit('shown', own.h) }
let seen: ResizeObserver | null = null
onMounted(() => {
  undoDocks.unshift(own)
  measure()
  if (typeof ResizeObserver !== 'function' || !root.value) return
  seen = new ResizeObserver(measure)
  seen.observe(root.value)
})
onUnmounted(() => { seen?.disconnect(); const i = undoDocks.indexOf(own); if (i >= 0) undoDocks.splice(i, 1) })
</script>

<template>
  <div ref="root" class="dk" v-on="on" @click.capture="click">
    <div class="dk-top">
      <button type="button" class="ht-fab cal" aria-label="カレンダーを開く" @click="emit('calendar')"><LineIcon name="calendar" size="20" />カレンダー</button>
      <button type="button" class="ht-fab works" aria-label="業務管理を開く" @click="emit('works')"><LineIcon name="list-checks" size="20" />業務管理</button>
      <button v-if="canAdd" type="button" class="ht-fab add" aria-label="業務を追加" @click="emit('add')"><LineIcon name="plus" size="20" stroke="2.6" />追加</button>
    </div>
    <div ref="bar" :class="[wide ? 'dk-big' : 'dk-bar', { hold: axis === 'x' }]" role="group" aria-label="業務の種類">
      <button v-for="t in tiles" :key="t.k" type="button" :data-k="t.k" :class="{ none: t.none, late: t.late }" :disabled="!t.on" :aria-pressed="picked === t.k" @click="emit('pick', t.k)">
        <template v-if="wide"><span>{{ t.title }}</span><b>{{ t.text }}</b><LineIcon :name="t.icon" size="20" /></template>
        <template v-else><b>{{ t.short }}</b>{{ t.title }}</template>
        <em v-if="t.alert" role="img" aria-label="要確認あり">!</em>
      </button>
    </div>
  </div>
</template>

<style scoped>
button { font: inherit; border: 0; cursor: pointer; }
.dk { flex: none; position: relative; z-index: 3; box-sizing: border-box; padding: 0 12px calc(12px + env(safe-area-inset-bottom, 0px)); border-radius: 20px 20px 0 0; background: var(--bg); box-shadow: 0 -5px 14px rgba(18,48,58,.11);
  touch-action: none; user-select: none; -webkit-user-select: none; -webkit-touch-callout: none; }
.dk-top { display: flex; align-items: center; justify-content: space-between; height: 48px; }
.ht-fab { display: inline-flex; align-items: center; gap: 6px; min-height: 44px; font-size: 15px; font-weight: 700; white-space: nowrap; }
.ht-fab:is(.cal, .works) { padding: 0 4px; background: none; color: var(--icon); }
/* 見える高さは38px、押せる高さは44px */
.ht-fab.add { position: relative; z-index: 0; padding: 0 14px 0 10px; background: none; color: var(--on-accent); transition: transform .1s; }
.ht-fab.add::before { content: ''; position: absolute; inset: 3px 0; z-index: -1; border-radius: 12px; background: var(--accent); box-shadow: 0 2px 0 #1f3872; transition: box-shadow .1s; }
.ht-fab.add:active { transform: translateY(2px); } .ht-fab.add:active::before { box-shadow: none; }
.ht-fab:is(.cal, .works):active { opacity: .6; }
.dk-big { display: grid; grid-template-columns: repeat(5, minmax(0, 1fr)); gap: 8px; }
.dk-big button { position: relative; display: grid; grid-template-columns: 1fr auto; align-content: space-between; min-height: 62px; box-sizing: border-box; padding: 6px 10px 6px 11px; border-radius: 14px; background: var(--surface); color: var(--text); text-align: left;
  box-shadow: 0 2px 0 #b9c8d6, 0 4px 10px rgba(18,48,58,.12); transition: transform .1s, box-shadow .1s, background-color .2s; }
.dk-big span { grid-column: 1 / -1; font-size: 15px; font-weight: 700; line-height: 1.3; white-space: nowrap; }
.dk-big b { font-size: 25px; line-height: 1; font-variant-numeric: tabular-nums; }
.dk-big :deep(svg) { align-self: end; color: var(--icon); }
.dk-big .none { color: #566b74; } .dk-big .none span { font-weight: 600; } .dk-big .none b { align-self: end; font-size: 16px; font-weight: 600; line-height: 1.25; } .dk-big .none :deep(svg) { opacity: .55; }
.dk-big .late b, .dk-bar .late b { color: #b42318; }
.dk-big button:active { transform: translateY(2px); box-shadow: none; }
.dk-big button:disabled { transform: none; background: none; box-shadow: inset 0 0 0 1.5px #d3dfe5; cursor: default; }
.dk-big [aria-pressed=true], .dk-big [aria-pressed=true]:disabled { background: #24458c; box-shadow: 0 2px 0 #142c5e, 0 4px 10px rgba(18,48,58,.2); }
.dk-big [aria-pressed=true] :is(span, b), .dk-big [aria-pressed=true] :deep(svg) { color: #fff; opacity: 1; }
.dk-bar { display: flex; margin-top: 2px; padding: 3px; border-radius: 14px; background: var(--surface); box-shadow: 0 2px 0 #b9c8d6, 0 4px 10px rgba(18,48,58,.12); }
.dk-bar.hold { box-shadow: 0 0 0 2px #24458c, 0 4px 10px rgba(18,48,58,.12); }
.dk-bar button { position: relative; flex: 1 1 auto; display: grid; justify-items: center; align-content: center; min-width: min(44px, 14.6%); min-height: 48px; padding: 0 1px; border-radius: 11px; background: none; color: var(--text); font-size: 12px; font-weight: 700; line-height: 1.35; white-space: nowrap; transition: background-color .12s, color .12s; }
.dk-bar b { font-size: 17px; line-height: 1.2; font-variant-numeric: tabular-nums; }
.dk-bar .none { color: #566b74; font-weight: 500; } .dk-bar .none b { font-weight: 600; }
/* 中身の無い種類。押せるもの（済み・今の数）と見分けられるよう薄くする */
.dk-bar button:disabled:not([aria-pressed=true]) { color: #82939b; cursor: default; }
.dk-bar button:not(:disabled):active { background: #dfe8f8; }
.dk-bar [aria-pressed=true], .dk-bar [aria-pressed=true]:active, .dk-bar [aria-pressed=true] b { background: #24458c; color: #fff; font-weight: 700; }
.dk em { position: absolute; top: 7px; right: 8px; box-sizing: border-box; min-width: 19px; height: 19px; border-radius: 10px; background: #c2362f; color: #fff; font-style: normal; font-size: 12px; font-weight: 800; line-height: 19px; text-align: center; }
/* その種類の数のすぐ右に付ける（端に置くと、隣の種類の印に見える） */
.dk-bar em { top: 1px; right: auto; left: calc(50% + 11px); min-width: 16px; height: 16px; line-height: 16px; }
.dk [aria-pressed=true] em { box-shadow: 0 0 0 1.5px #fff; }
/* 広い画面: 固定せず、一覧の上に大きいボタンのまま */
@media (min-width: 1024px) {
  .dk { position: static; order: -1; padding: 0 14px 10px; background: none; box-shadow: none; touch-action: auto; }
}
</style>
