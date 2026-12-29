<script setup lang="ts">
/**
 * ホームの上の1行「お知らせ・要確認」（UX-001・モック docs/mocks/ux-01-home.html の .barpair）。
 * 期限超過は押さなくても見えるよう、欄にした（HomeTop・User 2026-12-28）。
 * 中身のあるものだけ横に並べ、押すとすぐ下に1つだけ開く。お知らせは開いたら読んだことにする（数は読んでいないもの）
 */
import LineIcon from './LineIcon.vue'
import { computed, nextTick, ref } from 'vue'
import { useNotices } from '../composables/useNotices.js'
import { foldIn, foldOut } from '../utils/fold'
import HomeNotices from './HomeNotices.vue'

type Key = 'news' | 'alerts'
const props = defineProps<{ extra: number, alerts: number }>()
const { items, ready, error, save } = useNotices()
const unread = computed(() => items.value.filter(n => !n.read))
const bars = computed(() => {
  const all: { k: Key, label: string, n: number, on: boolean }[] = [
    { k: 'news', label: 'お知らせ', n: unread.value.length + props.extra, on: items.value.length + props.extra > 0 },
    { k: 'alerts', label: '要確認', n: props.alerts, on: props.alerts > 0 },
  ]
  return all.filter(b => b.on)
})
const picked = ref<Key | ''>('')
const open = computed(() => (bars.value.some(b => b.k === picked.value) ? picked.value : ''))
const still = ref(false)                 // 目当ての行へ送るときは、高さを動かさずに開く
const fresh = ref(new Set<string>())     // 今回開いて読んだもの（閉じるまで「新」を残す）
function toggle(k: Key) {
  still.value = false
  picked.value = open.value === k ? '' : k
  if (picked.value !== 'news') return
  fresh.value = new Set(unread.value.map(n => n.id))
  if (unread.value.length) void save({ op: 'read', ids: unread.value.map(n => n.id) })
}
const enter = (el: Element, done: () => void) => (still.value ? done() : foldIn(el, done))
const leave = (el: Element, done: () => void) => (still.value ? done() : foldOut(el, done))
/** 要確認を開く（「!」から）。開き終えてから、行を探せる */
async function showAlerts() { still.value = true; picked.value = 'alerts'; await nextTick() }
defineExpose({ ready, save, showAlerts })
</script>

<template>
  <section v-if="bars.length" class="hb" aria-label="お知らせと確認">
    <div class="hb-row">
      <button v-for="b in bars" :key="b.k" type="button" :class="b.k" :aria-expanded="open === b.k" @click="toggle(b.k)">
        {{ b.label }}<i v-if="b.n">{{ b.n }}</i><span aria-hidden="true"><LineIcon :name="open === b.k ? 'up' : 'down'" /></span>
      </button>
    </div>
    <Transition :css="false" @enter="enter" @leave="leave">
      <div v-if="open" :key="open" :class="['hb-tray', open]">
        <div class="hb-in">
          <HomeNotices v-if="open === 'news'" :items="items" :app="extra > 0" :fresh="fresh" :error="error" @remove="id => save({ op: 'remove', id })"><slot name="news" /></HomeNotices>
          <slot v-else :name="open" />
        </div>
      </div>
    </Transition>
  </section>
</template>

<style scoped>
.hb { order: -5; min-width: 0; padding: 0 14px; border-radius: 18px; background: var(--surface); box-shadow: 0 1px 4px rgba(0,0,0,.05); }
.hb-row { display: grid; grid-auto-flow: column; grid-auto-columns: minmax(0, 1fr); gap: 6px; }
.hb-row button { display: flex; align-items: center; justify-content: center; gap: 4px; min-width: 0; min-height: 48px; padding: 0 4px; border: 0;
  background: none; color: #24424c; font: inherit; font-size: 13px; font-weight: 700; white-space: nowrap; cursor: pointer; }
.hb-row i { min-width: 19px; box-sizing: border-box; padding: 0 4px; border-radius: 12px; background: #e3eef1; color: #2a2b2a; font-style: normal; font-size: 12px; line-height: 19px; text-align: center; font-variant-numeric: tabular-nums; }
.hb-tray { display: flow-root; }
.hb-in { overflow: hidden; border-top: 1px solid #e6edf0; }
</style>
