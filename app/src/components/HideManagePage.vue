<script setup>
/**
 * 品目整理の「非表示」（D-067・User 2026-12-05）。非表示はここだけで扱う。
 * - 候補: 数えている人・品目・在庫を見ている人が「要らないかも」と挙げた品目（だれが・いつ）。選んで「非表示にする」か「候補から外す」
 * - 非表示中: 隠した品目（最後に隠した順）。選んで「戻す」。取込で除外した行もここ
 * 上のタブか横に払って切り替える（D-066）。隠す・戻すは item.edit の人だけ（候補を外すのも同じ）。
 * 在庫が残っている品目を隠すときは一言確かめる（隠すと在庫の一覧・合計から外れる）。
 */
import { ref, reactive, computed, watch, nextTick, onUnmounted } from 'vue'
import { edgeTouchStart, edgeTouchEnd } from '../utils/edgeSwipe.js'
import { useEscapeKey } from '../composables/useEscapeKey.js'
import { useConfig } from '../composables/useConfig.js'
import { useStockView } from '../composables/useStockView.js'
import { can } from '../composables/useAuth.js'
import { askConfirm } from '../composables/askConfirm.js'
import { sortHiddenByRecent, hiddenAtLabel } from '../utils/hiddenItems.js'
import ModeTabs from './ModeTabs.vue'
import HiddenItemsList from './HiddenItemsList.vue'

const props = defineProps({
  locked: { type: Boolean, default: false },   // 完了の確定待ちなど、品目を変えられない間
})
const emit = defineEmits(['close'])
useEscapeKey(() => emit('close'), { key: () => `hidden:${tab.value}` })

const { config, hideItems, unhideItems, unmarkHideCandidates } = useConfig()
const { stockOf, unitOf } = useStockView()
const editable = computed(() => !props.locked && can('item.edit'))
const okMsg = ref('')
let _okT = null
function notify(m) { okMsg.value = m; clearTimeout(_okT); _okT = setTimeout(() => { okMsg.value = '' }, 2400) }

const hiddenSet = computed(() => new Set(config.hiddenItems ?? []))
const candidates = computed(() => {
  const c = config.hideCandidates ?? {}
  return (config.order ?? []).filter(n => c[n] && !hiddenSet.value.has(n))
    .sort((a, b) => String(c[b].at ?? '').localeCompare(String(c[a].at ?? '')))
    .map(name => ({ name, sub: [c[name].by, hiddenAtLabel(c[name].at)].filter(Boolean).join(' ・ ') }))
})
const hidden = computed(() => {
  const at = config.hiddenAt ?? {}
  return sortHiddenByRecent(config.hiddenItems ?? [], at).map(name => ({ name, sub: hiddenAtLabel(at[name]) }))
})
const stockLabel = n => { const v = stockOf(n); return v != null && v > 0 ? `今 ${v}${unitOf(n) || ''}` : '' }

const TABS = computed(() => [
  { k: 'cand', label: `候補 ${candidates.value.length}`, aria: `候補 ${candidates.value.length}件` },
  { k: 'hidden', label: `非表示中 ${hidden.value.length}`, aria: `非表示中 ${hidden.value.length}件` },
])
const tab = ref(candidates.value.length || !hidden.value.length ? 'cand' : 'hidden')

// 選んでいる品目（面ごと）
const picked = reactive({ cand: new Set(), hidden: new Set() })
const rowsOf = k => (k === 'cand' ? candidates.value : hidden.value)
function toggle(k, name) { const s = picked[k]; s.has(name) ? s.delete(name) : s.add(name); picked[k] = new Set(s) }
const allOn = k => rowsOf(k).length > 0 && rowsOf(k).every(r => picked[k].has(r.name))
function toggleAll(k) { picked[k] = allOn(k) ? new Set() : new Set(rowsOf(k).map(r => r.name)) }
// 一覧から消えた品目（他の端末で隠した・戻した）は選びから外す
watch([candidates, hidden], () => {
  for (const k of ['cand', 'hidden']) {
    const names = new Set(rowsOf(k).map(r => r.name))
    if ([...picked[k]].some(n => !names.has(n))) picked[k] = new Set([...picked[k]].filter(n => names.has(n)))
  }
})

async function hidePicked() {
  const names = [...picked.cand]
  if (!names.length || !editable.value) return
  const withStock = names.filter(n => stockLabel(n))
  if (withStock.length && !await askConfirm({
    title: '在庫が残っている品目があります',
    body: `${withStock.slice(0, 5).join('、')}${withStock.length > 5 ? ` ほか${withStock.length - 5}品目` : ''}\n隠すと、在庫の一覧と合計から外れます。`,
    ok: '非表示にする',
  })) return
  const n = hideItems(names)
  picked.cand = new Set()
  notify(`${n}品目を非表示にしました`)
}
function dropPicked() {
  const names = [...picked.cand]
  if (!names.length || !editable.value) return
  const n = unmarkHideCandidates(names)
  picked.cand = new Set()
  notify(`${n}品目を候補から外しました`)
}
function restorePicked() {
  const names = [...picked.hidden]
  if (!names.length || !editable.value) return
  const n = unhideItems(names)
  picked.hidden = new Set()
  notify(`${n}品目を表示に戻しました`)
}

// 横につながった2つの面（履歴・業務と同じ形）
const KEYS = ['cand', 'hidden']
const trackEl = ref(null)
const tabProgress = ref(null)
function _goPane(k, smooth = true) {
  const el = trackEl.value
  if (!el || !el.clientWidth) return
  const left = KEYS.indexOf(k) * el.clientWidth
  if (Math.abs(el.scrollLeft - left) < 2) return
  if (typeof el.scrollTo === 'function') el.scrollTo({ left, behavior: smooth ? 'smooth' : 'auto' })
  else el.scrollLeft = left
}
let _settleT = null
function onTrackScroll() {
  const el = trackEl.value
  if (!el || !el.clientWidth) return
  tabProgress.value = el.scrollLeft / el.clientWidth
  clearTimeout(_settleT)
  _settleT = setTimeout(() => {
    tabProgress.value = null
    const k = KEYS[Math.max(0, Math.min(1, Math.round(el.scrollLeft / el.clientWidth)))]
    if (k !== tab.value) tab.value = k
  }, 90)
}
watch(tab, k => nextTick(() => _goPane(k)))
nextTick(() => _goPane(tab.value, false))
onUnmounted(() => { clearTimeout(_settleT); clearTimeout(_okT) })
</script>

<template>
  <div class="hm pt-page" role="dialog" aria-label="非表示">
    <header class="hm-h">
      <button type="button" class="hm-back" @click="emit('close')">‹ 戻る</button>
      <b>非表示</b>
      <span class="hm-sp" aria-hidden="true"></span>
    </header>
    <ModeTabs v-model="tab" class="hm-tabs" :tabs="TABS" :progress="tabProgress" label="非表示の種類" />

    <div ref="trackEl" class="hm-body" tabindex="0" @touchstart.passive="edgeTouchStart" @touchend="edgeTouchEnd" @touchcancel="edgeTouchEnd" @scroll.passive="onTrackScroll">
      <section v-for="k in KEYS" :key="k" class="hm-pane" :data-k="k" :inert="tab !== k || undefined">
        <div class="hm-list">
          <p v-if="!rowsOf(k).length" class="hm-empty">{{ k === 'cand' ? '非表示の候補はありません' : '非表示の品目はありません' }}</p>
          <template v-else>
            <button v-if="editable" type="button" class="hm-all" @click="toggleAll(k)">{{ allOn(k) ? '選ぶのをやめる' : 'すべて選ぶ' }}</button>
            <label v-for="r in rowsOf(k)" :key="r.name" :class="['hm-row', { on: picked[k].has(r.name) }]">
              <input v-if="editable" type="checkbox" :checked="picked[k].has(r.name)" @change="toggle(k, r.name)" />
              <span class="hm-tx"><b>{{ r.name }}</b><small v-if="r.sub">{{ r.sub }}</small></span>
              <em v-if="stockLabel(r.name)" class="hm-stock">{{ stockLabel(r.name) }}</em>
            </label>
          </template>
          <HiddenItemsList v-if="k === 'hidden'" excluded-only :editable="editable" />
        </div>
        <footer v-if="editable && picked[k].size" class="hm-bar">
          <template v-if="k === 'cand'">
            <button type="button" class="hm-b sub" @click="dropPicked">候補から外す</button>
            <button type="button" class="hm-b" @click="hidePicked">非表示にする（{{ picked.cand.size }}）</button>
          </template>
          <button v-else type="button" class="hm-b" @click="restorePicked">表示に戻す（{{ picked.hidden.size }}）</button>
        </footer>
      </section>
    </div>
    <Transition name="toast"><div v-if="okMsg" class="toast" data-type="success" role="status">{{ okMsg }}</div></Transition>
  </div>
</template>

<style scoped>
.hm { position: fixed; inset: 0; z-index: 45; display: flex; flex-direction: column; background: var(--bg, #edf5f7); }
.hm-h { flex: none; display: flex; align-items: center; gap: 8px; padding: calc(12px + env(safe-area-inset-top, 0px)) 14px 10px; background: #fff; border-bottom: 1px solid #d6e6ea; }
.hm-back, .hm-sp { width: 64px; }
.hm-back { text-align: left; border: none; background: none; color: var(--primary, #0e7490); font: inherit; font-size: 14px; font-weight: 700; cursor: pointer; padding: 4px 2px; }
.hm-h b { flex: 1; text-align: center; font-size: 16px; font-weight: 800; color: #12303a; }
.hm-body { flex: 1; min-height: 0; display: flex; overflow-x: auto; overflow-y: hidden; scroll-snap-type: x mandatory; overscroll-behavior-x: contain; scrollbar-width: none; }
.hm-body:focus:not(:focus-visible) { outline: none; }
.hm-body::-webkit-scrollbar { display: none; }
.hm-pane { flex: 0 0 100%; width: 100%; min-height: 0; display: flex; flex-direction: column; scroll-snap-align: start; scroll-snap-stop: always; }
.hm-list { flex: 1; min-height: 0; overflow-y: auto; overscroll-behavior-y: contain; padding: 6px 12px 20px; display: grid; gap: 6px; align-content: start; }
.hm-empty { margin: 24px 0; text-align: center; font-size: 13px; color: #587076; }
.hm-all { justify-self: end; border: none; background: none; color: var(--primary, #0e7490); font: inherit; font-size: 13px; font-weight: 700; padding: 4px 2px; cursor: pointer; }
.hm-row { display: flex; align-items: center; gap: 10px; padding: 10px 12px; border-radius: 12px; background: #fff; border: 1.5px solid #d6e6ea; cursor: pointer; }
.hm-row.on { border-color: var(--primary, #0e7490); background: #e3f2f6; }
.hm-row input { flex: none; width: 20px; height: 20px; accent-color: var(--primary, #0e7490); }
.hm-tx { flex: 1; min-width: 0; display: grid; }
.hm-tx b { font-size: 15px; color: #12303a; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.hm-tx small { font-size: 12px; color: #4c6a72; }
.hm-stock { flex: none; font-style: normal; font-size: 12px; font-weight: 800; color: #b45309; }
.hm-bar { flex: none; display: flex; gap: 8px; padding: 10px 12px calc(10px + env(safe-area-inset-bottom, 0px)); background: #fff; border-top: 1px solid #d6e6ea; }
.hm-b { flex: 1; min-height: 48px; border: none; border-radius: 12px; background: var(--primary, #0e7490); color: #fff; font: inherit; font-size: 15px; font-weight: 800; cursor: pointer; }
.hm-b.sub { flex: 0 0 auto; padding: 0 14px; background: #eef4f6; color: #3d545d; }
</style>
