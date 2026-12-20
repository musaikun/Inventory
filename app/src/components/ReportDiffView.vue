<script setup lang="ts">
// 前回差アラートの画面: 金額／数量・増加率・最小差を選び、急増・急減・新規・今回未入力を並べる。
// 条件は親が持つ（戻って開き直しても残す・トップのカードの件数にも使う）。
import LineIcon from './LineIcon.vue'
import { yen } from '../utils/reportFormat'
import type { DiffMode, DiffRows } from '../composables/useDiffAlert'

const props = defineProps<{
  diffRows: DiffRows
  canValue: boolean
  effectiveMode: DiffMode
}>()
const mode = defineModel<DiffMode>('mode', { required: true })
const threshold = defineModel<number>('threshold', { required: true })
const floorValue = defineModel<number>('floorValue', { required: true })
const floorQty = defineModel<number>('floorQty', { required: true })

function fmtVal(v: number): string {
  return props.effectiveMode === 'value' ? yen(v) : `${v}`
}
function fmtUnit(unit: string | undefined): string {
  return props.effectiveMode === 'qty' && unit ? unit : ''
}
</script>

<template>
  <div>
    <div class="dash-controls">
      <div class="dash-toggle">
        <button :class="{ on: effectiveMode === 'value' }" :disabled="!canValue" @click="mode = 'value'">金額</button>
        <button :class="{ on: effectiveMode === 'qty' }" @click="mode = 'qty'">数量</button>
      </div>
      <span v-if="!canValue" class="dash-toggle-note">金額データがないため数量で比較</span>
    </div>
    <div class="dash-slider-row">
      <label class="dash-slider-label">増加率しきい値<span class="dash-slider-val">{{ threshold }}%以上</span></label>
      <input type="range" min="150" max="500" step="10" v-model.number="threshold" class="dash-slider" />
    </div>
    <div class="dash-slider-row">
      <label class="dash-slider-label">
        最小差
        <span class="dash-slider-val" v-if="effectiveMode === 'value'">{{ yen(floorValue) }}以上</span>
        <span class="dash-slider-val" v-else>{{ floorQty }}以上</span>
      </label>
      <input v-if="effectiveMode === 'value'" type="range" min="0" max="10000" step="500" v-model.number="floorValue" class="dash-slider" />
      <input v-else type="range" min="0" max="30" step="1" v-model.number="floorQty" class="dash-slider" />
    </div>
    <div class="dash-slider-hint">小さな増減を隠して、本当に増えた／減った品目だけを表示します</div>

    <div class="dash-alert-group" v-if="diffRows.increases.length">
      <div class="dash-alert-head up"><LineIcon name="trend-up" /> 急増 {{ diffRows.increases.length }}件</div>
      <div v-for="r in diffRows.increases" :key="'inc' + r.item" class="dash-alert-row">
        <span class="dash-alert-item">{{ r.item }}</span>
        <span class="dash-alert-change up">
          {{ fmtVal(r.prevVal) }} → {{ fmtVal(r.curVal) }}{{ fmtUnit(r.unit) }}
          <span class="dash-alert-ratio">×{{ r.ratio.toFixed(1) }}</span>
        </span>
      </div>
    </div>

    <div class="dash-alert-group" v-if="diffRows.decreases.length">
      <div class="dash-alert-head down"><LineIcon name="trend-down" /> 急減 {{ diffRows.decreases.length }}件</div>
      <div v-for="r in diffRows.decreases" :key="'dec' + r.item" class="dash-alert-row">
        <span class="dash-alert-item">{{ r.item }}</span>
        <span class="dash-alert-change down">
          {{ fmtVal(r.prevVal) }} → {{ fmtVal(r.curVal) }}{{ fmtUnit(r.unit) }}
          <span class="dash-alert-ratio">×{{ r.ratio.toFixed(1) }}</span>
        </span>
      </div>
    </div>

    <div class="dash-alert-group" v-if="diffRows.appeared.length">
      <div class="dash-alert-head new"><LineIcon name="new" /> 新規・復活 {{ diffRows.appeared.length }}件</div>
      <div v-for="r in diffRows.appeared" :key="'app' + r.item" class="dash-alert-row">
        <span class="dash-alert-item">{{ r.item }}</span>
        <span class="dash-alert-change new">前回0 → {{ fmtVal(r.curVal) }}{{ fmtUnit(r.unit) }}</span>
      </div>
    </div>

    <div class="dash-alert-group" v-if="diffRows.gone.length">
      <div class="dash-alert-head gone"><LineIcon name="alert" /> 今回未入力 {{ diffRows.gone.length }}件</div>
      <div v-for="r in diffRows.gone" :key="'gone' + r.item" class="dash-alert-row">
        <span class="dash-alert-item">{{ r.item }}</span>
        <span class="dash-alert-change gone">前回 {{ fmtVal(r.prevVal) }}{{ fmtUnit(r.unit) }} → 未入力</span>
      </div>
    </div>

    <div
      class="dash-alert-empty"
      v-if="!diffRows.increases.length && !diffRows.decreases.length && !diffRows.appeared.length && !diffRows.gone.length"
    >
      しきい値を超える差はありません
    </div>
  </div>
</template>

<style scoped>
.dash-controls { margin-bottom: 12px; display: flex; align-items: center; gap: 10px; flex-wrap: wrap; }
.dash-toggle { display: inline-flex; background: #f3f4f6; border-radius: 8px; padding: 2px; }
.dash-toggle button { border: none; background: none; padding: 6px 18px; font-size: 13px; border-radius: 6px; cursor: pointer; color: #6b7280; }
.dash-toggle button.on { background: #fff; color: #111827; font-weight: 700; box-shadow: 0 1px 2px rgba(0,0,0,0.08); }
.dash-toggle button:disabled { opacity: 0.4; cursor: not-allowed; }
.dash-toggle-note { font-size: 11px; color: #6b7280; }
.dash-slider-row { margin-bottom: 10px; }
.dash-slider-label { display: flex; justify-content: space-between; font-size: 12px; color: #6b7280; margin-bottom: 4px; }
.dash-slider-val { font-weight: 700; color: #374151; }
.dash-slider { width: 100%; accent-color: var(--primary); }
.dash-slider-hint { font-size: 11px; color: #6b7280; margin: 4px 0 12px; }

.dash-alert-group { margin-top: 12px; }
.dash-alert-head { font-size: 13px; font-weight: 700; margin-bottom: 6px; }
.dash-alert-head.up { color: #dc2626; }
.dash-alert-head.down { color: var(--primary); }
.dash-alert-head.new { color: #059669; }
.dash-alert-head.gone { color: #d97706; }
.dash-alert-row { display: flex; justify-content: space-between; align-items: baseline; gap: 8px; padding: 6px 0; border-bottom: 1px solid #f6f7f9; }
.dash-alert-item { font-size: 13px; color: #374151; flex-shrink: 1; word-break: break-all; }
.dash-alert-change { font-size: 12px; white-space: nowrap; text-align: right; color: #6b7280; }
.dash-alert-change.up { color: #b91c1c; }
.dash-alert-change.down { color: var(--primary-deep); }
.dash-alert-change.new { color: #047857; }
.dash-alert-change.gone { color: #b45309; }
.dash-alert-ratio { font-weight: 700; margin-left: 4px; }
.dash-alert-empty { font-size: 13px; color: #6b7280; text-align: center; padding: 16px 0; }
</style>
