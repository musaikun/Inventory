<script setup lang="ts">
/**
 * 発注点のテンキー（品目・在庫の発注点のモード・User決定 2026-12-03）。
 * 在庫のテンキー（StockQtySheet）と同じ形。候補（使う量の3日分・1週分・1ケース）を押すと入る。
 * 「確定して次へ」で、開いている一覧の次の品目へ進み、シートは閉じない（連続入力）。「外す」で発注点を消す。
 */
import LineIcon from './LineIcon.vue'
import { ref, computed, watch } from 'vue'
import NumPad from './NumPad.vue'
import { useEscapeKey } from '../composables/useEscapeKey.js'

const props = withDefaults(defineProps<{
  item:     string
  unit?:    string
  stock?:   number | null
  current?: number | null     // 今の発注点（null は未設定）
  choices?: { label: string, value: number }[]
  daily?:   number | null     // 1日あたりの使う量（推定）
  next?:    string            // 次の品目（無ければ ''）
}>(), { unit: '', stock: null, current: null, choices: () => [], daily: null, next: '' })
const emit = defineEmits(['set', 'close'])   // set(value|null, { next: boolean })
useEscapeKey(() => emit('close'))

const buf = ref('')
let fresh = true
function reset() { buf.value = props.current != null ? String(props.current) : ''; fresh = true }
reset()
watch(() => props.item, reset)
const value = computed(() => { const n = Number(buf.value); return buf.value !== '' && Number.isFinite(n) && n >= 0 ? n : null })
function digit(d: string) { buf.value = (fresh || buf.value === '0' ? '' : buf.value) + d; fresh = false }
function dot() { if (!buf.value.includes('.')) { buf.value = (fresh ? '' : buf.value || '0') + '.'; fresh = false } }
function back() { fresh = false; buf.value = buf.value.slice(0, -1) }
function clear() { buf.value = ''; fresh = false }
function pick(v: number) { buf.value = String(v); fresh = true }
const fmt = (n: unknown) => (Math.round(Number(n) * 10) / 10).toLocaleString('ja-JP')
</script>

<template>
  <div class="modal-overlay rs-top" @click.self="emit('close')">
    <div class="modal-sheet rs" role="dialog" aria-modal="true" :aria-label="`${item}の発注点`">
      <div class="sheet-handle"></div>
      <div class="rs-h">
        <b>{{ item }} の発注点</b>
        <small v-if="stock != null">今 {{ fmt(stock) }}{{ unit }}</small>
      </div>
      <div :class="['rs-v', { on: value != null }]">
        <span class="rs-num">{{ buf || '—' }}</span><span class="rs-u">{{ unit }}</span>
        <span class="rs-note">{{ value != null ? `を下回ったら要補充` : '未設定' }}</span>
      </div>
      <div v-if="choices.length || daily" class="rs-sug">
        <button v-for="c in choices" :key="c.label" type="button" @click="pick(c.value)">{{ c.label }} {{ c.value }}</button>
        <small v-if="daily">1日 約{{ fmt(daily) }}{{ unit }}</small>
      </div>
      <NumPad @digit="digit" @dot="dot" @backspace="back" @clear="clear" />
      <div class="rs-act">
        <button type="button" class="rs-btn sec" @click="emit('close')">閉じる</button>
        <button v-if="current != null" type="button" class="rs-btn sec" @click="emit('set', null, { next: false })">外す</button>
        <button type="button" class="rs-btn pri" :disabled="value == null" @click="emit('set', value, { next: !!next })">{{ next ? '確定して次へ' : '確定' }} <LineIcon v-if="next" name="right" /></button>
      </div>
      <p v-if="next" class="rs-next">次は {{ next }}</p>
    </div>
  </div>
</template>

<style scoped>
/* 品目の情報（同じ z-index のシート）の「直す」から開いても上に出す */
.rs-top { z-index: 110; }
.rs { max-height: 92vh; overflow-y: auto; }
.rs-h { display: flex; align-items: baseline; gap: 8px; margin-bottom: 10px; }
.rs-h b { flex: 1; min-width: 0; font-size: 17px; font-weight: 900; color: #12303a; }
.rs-h small { flex: none; font-size: 12.5px; font-weight: 700; color: #4c6a72; }
.rs-v { display: flex; align-items: baseline; gap: 6px; border: 1.5px solid #d6e6ea; border-radius: 12px; padding: 10px 14px; margin-bottom: 10px; background: #f6fafb; }
.rs-v.on { border-color: #f59e0b; background: #fffbeb; }
.rs-num { font-size: 30px; font-weight: 900; color: #12303a; line-height: 1; font-variant-numeric: tabular-nums; }
.rs-v.on .rs-num { color: #b45309; }
.rs-u { font-size: 14px; font-weight: 700; color: #4c6a72; }
.rs-note { margin-left: auto; font-size: 12px; font-weight: 700; color: #78350f; }
.rs-sug { display: flex; flex-wrap: wrap; align-items: center; gap: 6px; margin-bottom: 10px; }
.rs-sug button { min-height: 34px; border: 1.5px solid #fcd34d; border-radius: 999px; background: #fff; padding: 0 12px; font: inherit; font-size: 13px; font-weight: 800; color: #92400e; cursor: pointer; }
.rs-sug small { font-size: 11.5px; font-weight: 700; color: #94a3b8; }
.rs-act { display: flex; gap: 8px; margin-top: 12px; }
.rs-btn { border: none; border-radius: 10px; padding: 13px 14px; font: inherit; font-size: 14px; font-weight: 800; cursor: pointer; }
.rs-btn.sec { flex: none; background: #edf5f7; color: #3d5a62; }
.rs-btn.pri { flex: 1; background: #f59e0b; color: #fff; }
.rs-btn:disabled { opacity: .5; }
.rs-next { margin: 8px 0 0; text-align: center; font-size: 12px; font-weight: 700; color: #94a3b8; }
</style>
