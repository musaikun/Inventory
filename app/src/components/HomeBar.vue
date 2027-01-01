<script setup lang="ts">
/**
 * ホームの一覧の上の「お知らせ・要確認」（UX-001・User 2026-12-31）。いつも並べ、無ければ平らにして押せなくする。
 * 押すと、業務の種類と同じ場所に中身が出る。お知らせは開いたら読んだことにする（数は読んでいないもの）
 */
import { computed, ref, watch } from 'vue'
import { useNotices } from '../composables/useNotices.js'
import type { HomeKind, HomePick, KindView } from '../composables/useHomeKinds.js'
import HomeNotices from './HomeNotices.vue'
import HomePanel from './HomePanel.vue'

type Key = 'news' | 'alerts'
const props = defineProps<{ extra: number, alerts: number, picked: HomePick }>()
const emit = defineEmits<{ pick: [k: Key | HomeKind] }>()
const { items, ready, error, save } = useNotices()
const unread = computed(() => items.value.filter(n => !n.read))
const bars = computed((): { k: Key, label: string, n: number, on: boolean }[] => [
  { k: 'news', label: 'お知らせ', n: unread.value.length + props.extra, on: items.value.length + props.extra > 0 },
  { k: 'alerts', label: '要確認', n: props.alerts, on: props.alerts > 0 },
])
const view = (k: Key, n: number): KindView => ({ show: props.picked === k, left: n, total: 0, load: 'ok', next: null, allDone: false })
const fresh = ref(new Set<string>())     // 今回開いて読んだもの（ほかを開くまで「新」を残す）
watch(() => props.picked, k => {
  if (k !== 'news') return
  fresh.value = new Set(unread.value.map(n => n.id))
  if (unread.value.length) void save({ op: 'read', ids: unread.value.map(n => n.id) })
})
defineExpose({ ready, save })
</script>

<template>
  <div class="hb-row" role="group" aria-label="お知らせと確認">
    <button v-for="b in bars" :key="b.k" type="button" :class="[b.k, { none: !b.n }]" :disabled="!b.on" :aria-pressed="picked === b.k" @click="emit('pick', b.k)">
      <span>{{ b.label }}</span><b>{{ b.n || (b.on ? '既読' : 'なし') }}</b>
    </button>
  </div>
  <HomePanel k="news" class="nw" title="お知らせ" :v="view('news', items.length + extra)">
    <HomeNotices v-if="picked === 'news'" :items="items" :app="extra > 0" :fresh="fresh" :error="error" @remove="id => save({ op: 'remove', id })"><slot name="news" /></HomeNotices>
  </HomePanel>
  <HomePanel k="alerts" class="al" title="要確認" :v="view('alerts', alerts)"><slot v-if="picked === 'alerts'" name="alerts" /></HomePanel>
</template>

<style scoped>
.hb-row { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; }
.hb-row button { display: flex; align-items: center; justify-content: space-between; min-width: 0; min-height: 44px; padding: 0 13px; border: 0; border-radius: 14px; background: var(--surface); color: var(--text); font: inherit; font-size: 14.5px; font-weight: 700; white-space: nowrap; cursor: pointer;
  box-shadow: 0 2px 0 #b9c8d6, 0 4px 10px rgba(18,48,58,.12); transition: transform .1s, box-shadow .1s, background-color .2s; }
.hb-row b { font-size: 20px; line-height: 1; font-variant-numeric: tabular-nums; }
.hb-row .none { color: #566b74; font-weight: 600; } .hb-row .none b { font-size: 14.5px; font-weight: 600; }
.hb-row .alerts:not(.none) b { color: #b42318; }
.hb-row button:active { transform: translateY(2px); box-shadow: none; }
.hb-row button:disabled { transform: none; background: none; box-shadow: inset 0 0 0 1.5px #d3dfe5; cursor: default; }
.hb-row [aria-pressed=true]:not(:disabled) { background: #24458c; box-shadow: 0 2px 0 #142c5e, 0 4px 10px rgba(18,48,58,.2); }
.hb-row [aria-pressed=true]:not(:disabled), .hb-row [aria-pressed=true]:not(:disabled) b { color: #fff; }
@media (prefers-reduced-motion: reduce) { .hb-row button { transition: none; } }
</style>
