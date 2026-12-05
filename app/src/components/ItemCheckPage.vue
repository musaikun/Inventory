<script setup>
import { useEscapeKey } from '../composables/useEscapeKey.js'
/**
 * 品目の点検。入数・単位・単価・分類が空の品目と、しばらく数えていない品目を出し、
 * その場で埋める／非表示にする。設定済み品目一覧は確認専用なので、直す操作はこのページに分けている。
 */
import { ref, computed } from 'vue'
import HelpTip from './HelpTip.vue'
import { deviceName } from '../composables/useDeviceId.js'
import { useConfig } from '../composables/useConfig.js'
import { useHistory } from '../composables/useHistory.js'
import { ITEM_CHECKS, itemCheckRows } from '../utils/itemCheck.js'

const emit = defineEmits(['close'])
// 戻る・Escape で閉じる（モーダルの層）
useEscapeKey(() => emit('close'))
const { config, patchItem, markHideCandidate } = useConfig()
const { getSnapshots } = useHistory()

const LABEL = Object.fromEntries(ITEM_CHECKS.map(c => [c.key, c.label]))
const allRows = computed(() => itemCheckRows(config, { snapshots: getSnapshots() }))
function lastLabel(d) {
  if (!d) return '一度も数えていません'
  const [, m, dd] = d.split('-').map(Number)
  return `最後に数えたのは ${m}/${dd}`
}
const counts = computed(() => {
  const c = Object.fromEntries(ITEM_CHECKS.map(k => [k.key, 0]))
  for (const r of allRows.value) for (const k of r.missing) c[k]++
  return c
})

const filter = ref('all')
const rows = computed(() => filter.value === 'all'
  ? allRows.value
  : allRows.value.filter(r => r.missing.includes(filter.value)))

const genres = computed(() => [...new Set(Object.values(config.categories ?? {}).filter(Boolean))])

// 開いている行と、その入力（保存するまで config へは書かない）
const openItem = ref('')
const draft = ref({})
function open(r) {
  if (openItem.value === r.item) { openItem.value = ''; return }
  openItem.value = r.item
  draft.value = {
    unit:     config.units?.[r.item] ?? '',
    lotSize:  config.lotSizes?.[r.item] ?? '',
    price:    config.prices?.[r.item] ?? '',
    category: config.categories?.[r.item] ?? '',
  }
}
const saved = ref('')
function flash(msg) {
  saved.value = msg
  setTimeout(() => { if (saved.value === msg) saved.value = '' }, 1600)
}
function save(item) {
  patchItem(item, { ...draft.value })
  openItem.value = ''
  flash(`「${item}」を保存しました`)
}
// 使っていない品目は非表示の候補に挙げる。隠すのは品目整理の「非表示」でまとめて（D-067）
function hide(item) {
  markHideCandidate(item, deviceName.value || '')
  openItem.value = ''
  flash(`「${item}」を非表示の候補にしました`)
}
</script>

<template>
  <div class="ic-page pt-page" role="dialog" aria-modal="true" aria-label="品目の点検">
    <header class="ic-header">
      <button class="ic-back" @click="emit('close')">‹ 戻る</button>
      <span class="ic-title">品目の点検 <HelpTip label="品目の点検とは">
        入数・単位・単価・分類が空の品目と、しばらく数えていない品目です。行を押すと、
        その場で埋めたり、非表示の候補にしたりできます。非表示の品目は数えていません。
      </HelpTip></span>
      <span class="ic-count">{{ allRows.length }}件</span>
    </header>
    <div class="ic-scroll">

      <div class="ic-chips">
        <button type="button" :class="['ic-chip', { on: filter === 'all' }]" @click="filter = 'all'">すべて {{ allRows.length }}</button>
        <button
          v-for="c in ITEM_CHECKS" :key="c.key" type="button"
          :class="['ic-chip', { on: filter === c.key }]" :disabled="!counts[c.key]"
          @click="filter = c.key"
        >{{ c.chip }} {{ counts[c.key] }}</button>
      </div>
      <p v-if="filter !== 'all'" class="ic-why">{{ ITEM_CHECKS.find(c => c.key === filter)?.why }}</p>

      <div v-if="allRows.length === 0" class="ic-empty">空欄のある品目はありません。</div>
      <div v-else-if="rows.length === 0" class="ic-empty">この条件の品目はありません。</div>

      <div v-if="saved" class="ic-toast" role="status">{{ saved }}</div>

      <div v-for="r in rows" :key="r.item" :class="['ic-row', { open: openItem === r.item }]">
        <button type="button" class="ic-row-head" :aria-expanded="openItem === r.item ? 'true' : 'false'" @click="open(r)">
          <span class="ic-name">{{ r.item }}</span>
          <span class="ic-tags">
            <span v-for="k in r.missing" :key="k" :class="['ic-tag', { stale: k === 'stale' }]">{{ LABEL[k] }}</span>
          </span>
          <span class="ic-arrow">{{ openItem === r.item ? '▲' : '▼' }}</span>
        </button>
        <div v-if="openItem === r.item" class="ic-form">
          <div v-if="r.missing.includes('stale')" class="ic-stale">
            <span class="ic-stale-text">{{ lastLabel(r.last) }}。使っていなければ非表示の候補にできます。</span>
            <button v-if="!config.hideCandidates?.[r.item]" type="button" class="ic-hide" @click="hide(r.item)">非表示の候補にする</button>
            <span v-else class="ic-hide">候補にしました</span>
          </div>
          <label class="ic-field">
            <span class="ic-label">単位</span>
            <input v-model="draft.unit" class="ic-input" type="text" placeholder="個・kg・本 など" />
          </label>
          <label class="ic-field">
            <span class="ic-label">入数</span>
            <input v-model="draft.lotSize" class="ic-input" type="text" inputmode="numeric" placeholder="例: 24本・1" />
          </label>
          <label class="ic-field">
            <span class="ic-label">単価</span>
            <input v-model="draft.price" class="ic-input" type="number" inputmode="decimal" min="0" placeholder="円" />
          </label>
          <label class="ic-field">
            <span class="ic-label">分類</span>
            <input v-model="draft.category" class="ic-input" type="text" list="ic-genres" placeholder="選ぶか入力" />
          </label>
          <button type="button" class="ic-save" @click="save(r.item)">保存</button>
        </div>
      </div>
      <datalist id="ic-genres">
        <option v-for="g in genres" :key="g" :value="g" />
      </datalist>
    </div>
  </div>
</template>

<style scoped>
.ic-page { position: fixed; inset: 0; z-index: 30; background: #f6fafb; overflow-y: auto; }
.ic-header {
  position: sticky; top: 0; z-index: 2;
  display: flex; align-items: center; gap: 10px;
  padding: 12px 14px; background: #fff; border-bottom: 1px solid #d6e6ea;
}
.ic-back { border: none; background: none; color: var(--primary, #0e7490); font-size: 14px; font-weight: 700; cursor: pointer; padding: 4px 2px; }
.ic-title { font-size: 16px; font-weight: 800; color: #12303a; }
.ic-count { margin-left: auto; font-size: 13px; font-weight: 800; color: #b45309; }
.ic-scroll { padding: 14px; max-width: 620px; margin: 0 auto; }
.ic-desc { font-size: 12px; color: #4c6a72; line-height: 1.6; margin: 0 0 10px; }
.ic-chips { display: flex; flex-wrap: wrap; gap: 6px; margin-bottom: 6px; }
.ic-chip {
  min-height: 36px; padding: 4px 12px; border: 1.5px solid #bfd6dc; border-radius: 16px;
  background: #fff; color: #3d5a62; font-size: 12.5px; font-weight: 700; cursor: pointer;
  -webkit-tap-highlight-color: transparent;
}
.ic-chip.on { border-color: #f59e0b; background: #fffbeb; color: #b45309; }
.ic-chip:disabled { opacity: 0.45; cursor: default; }
.ic-why { font-size: 11.5px; color: #92400e; margin: 2px 0 8px; }
.ic-empty { padding: 28px 8px; text-align: center; color: #7d969c; font-size: 13px; }
.ic-toast { position: sticky; top: 56px; z-index: 3; margin-bottom: 8px; padding: 8px 12px; border-radius: 10px; background: #12303a; color: #fff; font-size: 12.5px; font-weight: 700; }
.ic-row { background: #fff; border: 1px solid #d6e6ea; border-radius: 12px; margin-bottom: 8px; overflow: hidden; }
.ic-row.open { border-color: #fcd34d; }
.ic-row-head {
  width: 100%; display: flex; align-items: center; gap: 8px; min-height: 48px; padding: 8px 12px;
  border: none; background: none; text-align: left; cursor: pointer; font: inherit;
  -webkit-tap-highlight-color: transparent;
}
.ic-name { flex: 1; min-width: 0; font-size: 14px; font-weight: 700; color: #12303a; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ic-tags { display: flex; gap: 4px; flex-shrink: 0; }
.ic-tag { font-size: 10.5px; font-weight: 800; color: #b45309; background: #fef3c7; border-radius: 6px; padding: 1px 5px; }
.ic-tag.stale { color: #3d5a62; background: #d6e6ea; }
.ic-stale { grid-column: 1 / -1; display: flex; align-items: center; gap: 8px; padding: 8px 10px; border-radius: 10px; background: #edf5f7; }
.ic-stale-text { flex: 1; min-width: 0; font-size: 12px; color: #3d5a62; line-height: 1.5; }
.ic-hide {
  flex-shrink: 0; min-height: 40px; padding: 4px 10px; border: 1.5px solid #fecaca; border-radius: 9px;
  background: #fff; color: #dc2626; font-size: 12px; font-weight: 800; cursor: pointer;
}
.ic-arrow { font-size: 10px; color: #7d969c; flex-shrink: 0; }
.ic-form { display: grid; grid-template-columns: 1fr 1fr; gap: 8px; padding: 4px 12px 12px; }
.ic-field { display: flex; flex-direction: column; gap: 3px; min-width: 0; }
.ic-label { font-size: 11px; font-weight: 700; color: #4c6a72; }
.ic-input {
  min-height: 44px; border: 1.5px solid #bfd6dc; border-radius: 9px; padding: 6px 10px;
  font-size: 15px; color: #12303a; background: #fff; min-width: 0;
}
.ic-input:focus { outline: none; border-color: #0e7490; }
.ic-save {
  grid-column: 1 / -1; min-height: 44px; border: none; border-radius: 10px;
  background: var(--primary, #0e7490); color: #fff; font-size: 14px; font-weight: 800; cursor: pointer;
}
</style>
