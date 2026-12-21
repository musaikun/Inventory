<script setup lang="ts">
/**
 * 発注点をまとめて入れる（品目・在庫の発注点のモード・User決定 2026-12-03）。
 * 分類（または今の絞り込みで見えている品目すべて）を選び、「同じ数」か「使う量の◯日分」を入れる。
 * 対象は まだ決めていない品目だけ（既定）か すべて。入れる前に、品目ごとに変わる数を並べて見せる。
 */
import { ref, computed } from 'vue'
import { useEscapeKey } from '../composables/useEscapeKey.js'
import { bulkReorderPlan } from '../services/reorderBulk.js'

const props = withDefaults(defineProps<{
  groups:   { key: string, label: string, items: string[] }[]   // 先頭が既定
  current?: Record<string, number | null | undefined>
  dailyOf?: (item: string) => number | null
  unitOf?:  (item: string) => string
}>(), { current: () => ({}), dailyOf: () => null, unitOf: () => '' })
const emit = defineEmits(['apply', 'close'])
useEscapeKey(() => emit('close'))

const groupKey = ref(props.groups[0]?.key ?? '')
const how = ref<'same' | 'days'>('same')
const value = ref('')
const days = ref(3)
const onlyUnset = ref(true)
const group = computed(() => props.groups.find(g => g.key === groupKey.value) ?? props.groups[0])
const plan = computed(() => bulkReorderPlan(group.value?.items ?? [], {
  current: props.current, how: how.value, value: value.value === '' ? null : Number(value.value),
  days: Number(days.value) || 0, dailyOf: props.dailyOf, onlyUnset: onlyUnset.value,
}))
const changes = computed(() => plan.value.filter(r => r.to != null))
const unsetCount = computed(() => (group.value?.items ?? []).filter(i => props.current[i] == null).length)
const WHY: Readonly<Record<string, string | undefined>> = { set: 'のまま', same: 'のまま', noUse: '使う量が分からない', noValue: '' }
function apply() { if (changes.value.length) emit('apply', changes.value.map(r => ({ item: r.item, value: r.to }))) }
</script>

<template>
  <div class="modal-overlay" @click.self="emit('close')">
    <div class="modal-sheet rb" role="dialog" aria-modal="true" aria-label="発注点をまとめて入れる">
      <div class="sheet-handle"></div>
      <b class="rb-t">発注点をまとめて入れる</b>
      <label class="rb-f">対象
        <select v-model="groupKey" class="rb-in" aria-label="対象の分類">
          <option v-for="g in groups" :key="g.key" :value="g.key">{{ g.label }}（{{ g.items.length }}品目）</option>
        </select>
      </label>
      <div class="rb-opt" role="radiogroup" aria-label="入れ方">
        <button type="button" role="radio" :aria-checked="how === 'same'" :class="{ on: how === 'same' }" @click="how = 'same'">同じ数にする</button>
        <button type="button" role="radio" :aria-checked="how === 'days'" :class="{ on: how === 'days' }" @click="how = 'days'">使う量の◯日分にする</button>
      </div>
      <label v-if="how === 'same'" class="rb-f">数<input v-model="value" type="number" min="0" inputmode="decimal" class="rb-in num" aria-label="発注点" /> にする</label>
      <label v-else class="rb-f">使う量の<input v-model="days" type="number" min="1" inputmode="numeric" class="rb-in num" aria-label="日数" />日分にする</label>
      <div class="rb-opt" role="radiogroup" aria-label="対象の品目">
        <button type="button" role="radio" :aria-checked="onlyUnset" :class="{ on: onlyUnset }" @click="onlyUnset = true">まだ決めていない{{ unsetCount }}品目だけ</button>
        <button type="button" role="radio" :aria-checked="!onlyUnset" :class="{ on: !onlyUnset }" @click="onlyUnset = false">すべて（決めた分も上書き）</button>
      </div>
      <div class="rb-pv" aria-label="変わる数">
        <div v-for="r in plan" :key="r.item" :class="{ keep: r.to == null }">
          <span>{{ r.item }}</span>
          <span v-if="r.to != null">{{ r.from ?? '—' }} → {{ r.to }}{{ unitOf(r.item) }}</span>
          <span v-else>{{ r.from ?? '—' }} {{ WHY[r.why ?? ''] }}</span>
        </div>
      </div>
      <div class="rb-act">
        <button type="button" class="rb-btn sec" @click="emit('close')">やめる</button>
        <button type="button" class="rb-btn pri" :disabled="!changes.length" @click="apply">{{ changes.length ? `${changes.length}品目に入れる` : '変わる品目がありません' }}</button>
      </div>
    </div>
  </div>
</template>

<style scoped>
.rb { max-height: 92vh; overflow-y: auto; display: grid; gap: 10px; }
.rb-t { font-size: 17px; font-weight: 900; color: #12303a; }
.rb-f { display: flex; align-items: center; gap: 8px; font-size: 13.5px; font-weight: 800; color: #4c6a72; }
.rb-in { flex: 1; min-width: 0; min-height: 40px; border: 1.5px solid #d6e6ea; border-radius: 10px; padding: 0 10px; font: inherit; font-size: 15px; background: #fff; color: #12303a; }
.rb-in.num { flex: none; width: 90px; text-align: right; border-color: #f59e0b; font-weight: 900; color: #b45309; }
.rb-opt { display: grid; grid-template-columns: 1fr 1fr; gap: 6px; }
.rb-opt button { min-height: 40px; border: 1.5px solid #d6e6ea; border-radius: 10px; background: #fff; font: inherit; font-size: 12.5px; font-weight: 800; color: #4c6a72; cursor: pointer; line-height: 1.3; padding: 4px 6px; }
.rb-opt button.on { border-color: #f59e0b; background: #fffbeb; color: #92400e; }
.rb-pv { border: 1px solid #e2ecef; border-radius: 12px; max-height: 34vh; overflow-y: auto; }
.rb-pv div { display: flex; justify-content: space-between; gap: 8px; padding: 7px 10px; border-bottom: 1px solid #eef3f5; font-size: 13px; font-weight: 700; }
.rb-pv div span:first-child { min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.rb-pv div span:last-child { flex: none; color: #b45309; font-weight: 900; }
.rb-pv div.keep span:last-child { color: #94a3b8; font-weight: 700; }
.rb-act { display: flex; gap: 8px; }
.rb-btn { border: none; border-radius: 10px; padding: 13px 14px; font: inherit; font-size: 14px; font-weight: 800; cursor: pointer; }
.rb-btn.sec { flex: none; background: #edf5f7; color: #3d5a62; }
.rb-btn.pri { flex: 1; background: #f59e0b; color: #fff; }
.rb-btn:disabled { opacity: .5; }
</style>
